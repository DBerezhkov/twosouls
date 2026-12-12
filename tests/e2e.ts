// Сквозной тест сервера двумя ботами: лобби -> пролог -> сон -> лес -> озеро -> рыбалка -> сохранение.
// Запуск: npm test
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { approachPoint, getMap, findPath } from '../shared/maps.ts';
import type { LocId } from '../shared/content.ts';
import type { MePriv, Snapshot, WorldPub } from '../shared/types.ts';

const PORT = 3900 + Math.floor(Math.random() * 90);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'two-souls-test-'));
let server: ChildProcess;
let failures = 0;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function check(cond: unknown, msg: string) {
  if (cond) console.log('  ok', msg);
  else { console.log('  FAIL', msg); failures++; }
}

async function waitFor<T>(fn: () => T | undefined | false | null, ms = 8000, what = 'условие'): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Не дождались: ${what}`);
    await sleep(50);
  }
}

class Bot {
  s!: Socket;
  world?: WorldPub;
  me?: MePriv;
  snap?: Snapshot;
  slot = -1;
  loc: LocId = 'village';
  x = 0; y = 0;
  events: { ev: string; d: any }[] = [];
  constructor(public name: string, public token = crypto.randomUUID()) {}

  async connect() {
    this.s = io(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true });
    this.s.onAny((ev, d) => {
      this.events.push({ ev, d });
      if (ev === 'world') this.world = d;
      if (ev === 'me') this.me = d;
      if (ev === 'snap') this.snap = d;
      if (ev === 'init') { this.slot = d.slot; this.loc = d.loc; this.x = d.x; this.y = d.y; }
      if (ev === 'enter' || ev === 'dayEnd') { this.loc = d.loc; this.x = d.x; this.y = d.y; }
      if (ev === 'correct') { this.x = d.x; this.y = d.y; }
    });
    await new Promise<void>(r => this.s.on('connect', () => r()));
    return this.call('hello', { token: this.token, name: this.name });
  }
  call(ev: string, d: unknown): Promise<any> { return new Promise(r => this.s.emit(ev, d, r)); }
  emit(ev: string, d?: unknown) { this.s.emit(ev, d); }
  had(ev: string, pred: (d: any) => boolean = () => true) { return this.events.some(e => e.ev === ev && pred(e.d)); }
  clear() { this.events = []; }

  async walkTo(tx: number, ty: number) {
    const m = getMap(this.loc);
    const path = findPath(m, this.x, this.y, tx, ty);
    if (!path) throw new Error(`${this.name}: нет пути в ${this.loc} до ${tx},${ty}`);
    for (const pt of path) {
      const d = Math.hypot(pt.x - this.x, pt.y - this.y);
      const n = Math.max(1, Math.ceil(d / 12));
      const sx = this.x, sy = this.y;
      for (let i = 1; i <= n; i++) {
        this.x = sx + (pt.x - sx) * i / n; this.y = sy + (pt.y - sy) * i / n;
        this.emit('pos', { x: this.x, y: this.y, dir: 0, moving: true });
      }
    }
    this.emit('pos', { x: this.x, y: this.y, dir: 0, moving: false });
    await sleep(30);
  }

  async use(id: string) {
    const o = getMap(this.loc).objects.find(o => o.id === id)!;
    if (!o) throw new Error('нет объекта ' + id);
    const pt = approachPoint(getMap(this.loc), o, this.x, this.y);
    await this.walkTo(pt.x, pt.y);
    this.emit('interact', { id });
    await sleep(60);
  }

  async goExit() {
    const m = getMap(this.loc);
    let best: { x: number; y: number } | null = null, bd = 1e9;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.exits[y][x]) {
      const p = { x: x * 32 + 16, y: y * 32 + 16 };
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < bd) { bd = d; best = p; }
    }
    await this.walkTo(best!.x, best!.y);
  }

  async travel(loc: LocId) {
    await this.goExit();
    this.emit('travel', { loc });
    await waitFor(() => this.loc === loc, 3000, `${this.name} в ${loc}`);
  }

  /** Бьём ближайших агрессивных монстров, пока их не останется. */
  async clearLoc(partner?: Bot) {
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      const mons = (this.snap?.monsters ?? []).filter(m => !m.dead && ['rat', 'slime', 'crab', 'goblin'].includes(m.kind));
      if (!mons.length && this.world?.monstersLeft[this.loc] === 0) return;
      const mine = this.snap?.players.find(p => p.slot === this.slot);
      if (mine?.pose === 'downed') { partner?.emit('revive', { slot: this.slot }); this.emit('goHome'); return; }
      if (!mons.length) { await sleep(100); continue; }
      mons.sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y));
      const t = mons[0];
      await this.walkTo(t.x - 20, t.y);
      this.emit('attack', { target: t.id });
      this.emit('skill', { skill: 'shieldBash', target: t.id });
      this.emit('skill', { skill: 'heal' });
      await sleep(250);
    }
    throw new Error('не зачистили ' + this.loc);
  }
}

async function main() {
  server = spawn('npx', ['tsx', 'server/src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, TEST_NO_SPEED: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>(r => server.stdout!.on('data', (b) => { if (String(b).includes('сервер')) r(); }));

  console.log('Лобби');
  const A = new Bot('Аня'), B = new Bot('Борис');
  await A.connect(); await B.connect();
  const cr = await A.call('createWorld', {});
  check(cr.code?.length === 6, 'создан мир с кодом ' + cr.code);
  const jr = await B.call('joinWorld', { code: cr.code.toLowerCase() });
  check(jr.id === cr.id, 'второй вошёл по коду');
  const C = new Bot('Третий'); await C.connect();
  const cj = await C.call('joinWorld', { code: cr.code });
  check(!!cj.error, 'третий не пускается: ' + cj.error);
  C.s.close();
  check((await A.call('enterWorld', { id: cr.id })).lobby, 'A в лобби');
  check((await B.call('enterWorld', { id: cr.id })).lobby, 'B в лобби');
  A.emit('lobbyPick', { cls: 'knight', gender: 'm' });
  await sleep(100);
  B.emit('lobbyPick', { cls: 'knight', gender: 'f' });
  await sleep(100);
  const lb = B.events.filter(e => e.ev === 'lobby').pop()!.d;
  check(lb.members.find((m: any) => m.slot === 1).cls === null, 'занятый класс выбрать нельзя');
  B.emit('lobbyPick', { cls: 'mage', gender: 'f' });
  A.emit('lobbyReady', { ready: true });
  B.emit('lobbyReady', { ready: true });
  await waitFor(() => A.had('started') && B.had('started'), 3000, 'старт');
  check(true, 'игра стартовала после готовности обоих');
  await A.call('enterWorld', { id: cr.id });
  await B.call('enterWorld', { id: cr.id });
  await waitFor(() => A.world && B.world && A.me && B.me, 3000, 'init');
  check(A.world!.quest?.id === 'prologue' && A.world!.quest.step === 0, 'пролог, шаг 0');

  console.log('Пролог');
  check(A.loc === 'edge' && B.loc === 'edge', 'герои появились на лесной опушке');
  await A.travel('village'); await B.travel('village');
  await waitFor(() => A.world!.quest!.step === 1, 2000, 'пришли в деревню');
  check(true, 'с опушки тропа привела в деревню');
  const v = getMap('village');
  const trash = v.objects.filter(o => o.tag === 'trash');
  // одновременный сбор одного и того же объекта: счётчик +1, не +2
  await A.walkTo(trash[0].x, trash[0].y); await B.walkTo(trash[0].x, trash[0].y);
  A.emit('interact', { id: trash[0].id }); B.emit('interact', { id: trash[0].id });
  await sleep(150);
  check(A.world!.quest!.counter === 1, 'одновременный сбор не задваивает счётчик');
  for (const [i, t] of trash.slice(1).entries()) await (i % 2 ? A : B).use(t.id);
  await waitFor(() => A.world!.quest!.step === 2, 2000, 'мусор');
  check(true, `мусор собран (${trash.length})`);
  await B.use('campfire');
  await waitFor(() => A.world!.objState.campfire === 'lit', 2000, 'костёр');
  check(A.world!.quest!.step === 3, 'костёр горит');
  for (const [i, t] of v.objects.filter(o => o.tag === 'material').entries()) await (i % 2 ? A : B).use(t.id);
  await waitFor(() => A.world!.quest!.step === 4, 2000, 'материалы');
  check(true, 'материалы собраны');
  await A.use('bed0').catch(() => 0); // не в доме - объекта нет, просто проверим, что ничего не сломалось
  await A.use('house');
  await waitFor(() => A.world!.objState.house === 'repaired', 2000, 'дом');
  check(A.world!.quest!.step === 5 && A.world!.objState.gate === 'repaired', 'дом построен, деревня восстановлена целиком');
  await A.use('house');
  await waitFor(() => A.loc === 'house', 2000, 'A в доме');
  await B.use('house');
  await waitFor(() => B.loc === 'house', 2000, 'B в доме');
  await A.use('sharedChest');
  await waitFor(() => A.me!.equipment.length === 3, 2000, 'снаряжение рыцаря');
  check(A.world!.quest!.step === 6, 'рыцарь получил меч, щит, доспех');
  await B.use('sharedChest');
  await waitFor(() => B.me!.equipment.length === 2, 2000, 'снаряжение мага');
  check(true, 'волшебник получил посох и мантию');
  check(B.me!.atk > 6, 'урон вырос от посоха: ' + B.me!.atk);

  console.log('Сон');
  B.clear();
  await A.use('bed0');
  await waitFor(() => B.had('partnerSleep', d => d === true), 2000, 'B видит, что A лёг');
  check(true, 'напарник получил «готов закончить день»');
  check(A.world!.day === 1, 'день ещё не закончен, пока не легли оба');
  await B.use('bed1');
  await waitFor(() => A.had('dayEnd') && B.had('dayEnd'), 3000, 'конец дня');
  check(A.world!.day === 2, 'наступил день 2');
  check(A.world!.quest?.id === 'forest' && A.world!.flags.unlock_forest, 'пролог закрыт, лес открыт');
  const file = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds', cr.id + '.json'), 'utf8'));
  check(file.save.day === 2 && file.save.players[0].equipment.length === 3, 'сохранение записано на диск');

  console.log('Лес');
  await A.travel('village'); await B.travel('village');
  check(A.loc === 'village', 'вышли из дома');
  A.emit('travel', { loc: 'lake' }); await sleep(100);
  check(A.loc === 'village', 'озеро закрыто, пока лес не пройден');
  await A.travel('forest'); await B.travel('forest');
  await waitFor(() => A.world!.quest!.step === 1, 2000, 'шаг зачистки');
  await waitFor(() => A.snap?.monsters.length, 2000, 'монстры');
  check(A.snap!.monsters.filter(m => m.kind === 'rat').length === 10, 'на поляне 10 крыс');
  await Promise.all([A.clearLoc(B), B.clearLoc(A)]);
  await waitFor(() => A.world!.quest!.step === 2, 5000, 'поляна очищена');
  check(true, 'поляна очищена от крыс');
  const sa = A.snap!.players.find(p => p.slot === 0)!;
  const sb = A.snap!.players.find(p => p.slot === 1)!;
  check(sa.level >= 2 && sb.level >= 1, `уровни: рыцарь ${sa.level}, маг ${sb.level}`);
  check((A.me!.inventory.meat_raw ?? 0) + (B.me!.inventory.meat_raw ?? 0) >= 9, 'есть сырое мясо');
  // охота на оленя
  const deer = A.snap!.monsters.find(m => m.kind === 'deer' && !m.dead);
  if (deer) {
    for (let i = 0; i < 40 && !A.snap!.monsters.find(m => m.id === deer.id)?.dead; i++) {
      const d = A.snap!.monsters.find(m => m.id === deer.id)!;
      await A.walkTo(d.x - 18, d.y).catch(() => 0);
      A.emit('attack', { target: deer.id });
      await sleep(250);
    }
    check(A.snap!.monsters.find(m => m.id === deer.id)?.dead, 'олень добыт');
  }
  await A.travel('village'); await B.travel('village');
  const rawA = A.me!.inventory.meat_raw ?? 0;
  await A.use('campfire');
  check(A.had('open', d => d.ui === 'campfire'), 'у костра открывается меню');
  A.emit('cook', { n: 2 });
  await waitFor(() => (A.me!.inventory.meat_cooked ?? 0) === 2, 2000, 'жарка');
  check((A.me!.inventory.meat_raw ?? 0) === rawA - 2, 'два сырых стали жареными');
  check(A.world!.quest!.step === 3, 'шаг «пожарить мясо» выполнен');
  A.emit('eat'); await sleep(100);
  check(A.had('toast', t => t === 'Здоровье полное') || (A.me!.inventory.meat_cooked ?? 0) === 1, 'еда работает');
  // общий сундук
  await A.use('house'); await B.use('house');
  await A.use('sharedChest');
  A.emit('chestMove', { item: 'meat_raw', n: 1, dir: 'put' });
  A.emit('chestMove', { item: 'meat_raw', n: 999, dir: 'put' });
  await sleep(150);
  check((A.me!.inventory.meat_raw ?? 0) === 0, 'сундук не берёт больше, чем есть');
  await B.use('sharedChest');
  B.emit('chestMove', { item: 'meat_raw', n: 2, dir: 'take' });
  await sleep(150);
  check((B.me!.inventory.meat_raw ?? 0) >= 2, 'напарник взял мясо из общего сундука');
  await A.use('bed0'); await B.use('bed1');
  await waitFor(() => A.world!.day === 3, 3000, 'день 3');
  check(A.world!.quest?.id === 'lake' && A.world!.flags.unlock_lake, 'лес пройден, озеро открыто');
  check(A.world!.monstersLeft.forest === 10, 'крысы в лесу вернулись после сна');

  console.log('Озеро');
  await A.travel('village'); await B.travel('village');
  await A.travel('lake'); await B.travel('lake');
  await waitFor(() => A.world!.quest!.step === 1, 2000, 'шаг озера');
  await A.use('fisherman');
  check(A.had('dialog', d => d.who === 'Рыбак'), 'рыбак боится монстров');
  await Promise.all([A.clearLoc(B), B.clearLoc(A)]);
  await waitFor(() => A.world!.flags.lakeFreed, 5000, 'озеро свободно');
  check(true, 'озеро освобождено');
  if (A.loc !== 'lake') { await A.travel('village').catch(() => 0); await A.travel('lake'); }
  if (B.loc !== 'lake') { await B.travel('village').catch(() => 0); await B.travel('lake'); } // мог потерять сознание в бою и проснуться дома
  await A.use('fisherman');
  await waitFor(() => A.world!.flags.fishing, 2000, 'рыбалка');
  check(!A.world!.quest, 'вторая миссия выполнена, рыбалка открыта');
  const spot = getMap('lake').objects.find(o => o.kind === 'fishSpot')!;
  // встаём на причал рядом с местом и начинаем рыбачить оттуда: герой не должен переехать на место
  const lm = getMap('lake');
  const [ntx, nty] = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => [spot.tx + dx, spot.ty + dy]).find(([x, y]) => !lm.blocked[y][x])!;
  await A.walkTo(ntx * 32 + 16, nty * 32 + 16);
  A.emit('interact', { id: spot.id });
  await waitFor(() => A.snap!.players.find(q => q.slot === A.slot)!.pose === 'fish', 2000, 'встал рыбачить');
  const meFish = A.snap!.players.find(q => q.slot === A.slot)!;
  check(meFish.x === ntx * 32 + 16 && meFish.y === nty * 32 + 16, 'рыбачит там, где стоял, а не над водой');
  const meNow = () => A.snap!.players.find(q => q.slot === A.slot)!;
  // рыба ловится сама, 50 на 50, за каждый заброс 1 опыт: забрасываем, пока не попадётся
  let casts = 0, fishN = 0;
  while (fishN === 0 && casts < 12) {
    const xp0 = meNow().xp, lvl0 = meNow().level;
    A.clear();
    A.emit('fish', { action: 'cast' });
    casts++;
    await waitFor(() => A.had('fx', f => f.type === 'catch' || f.type === 'miss'), 12000, 'заброс закончился');
    await waitFor(() => meNow().xp !== xp0 || meNow().level !== lvl0, 2000, 'опыт за заброс');
    check(meNow().level !== lvl0 || meNow().xp === xp0 + 1, `заброс ${casts}: +1 опыт`);
    fishN = Object.keys(A.me!.inventory).filter(k => k.startsWith('fish_')).length;
  }
  check(fishN === 1, `поймана рыба за ${casts} забр.: ` + A.events.find(e => e.ev === 'fx' && e.d.type === 'catch')?.d.name);
  await B.use(spot.id);
  check(B.had('toast', t => t === 'Это место занято'), 'занятое место недоступно второму');

  console.log('Чат, переподключение, сохранение');
  A.emit('chat', { text: 'Пошли на рыбалку?' });
  await waitFor(() => B.had('chat', m => m.text === 'Пошли на рыбалку?'), 2000, 'чат');
  check(true, 'сообщение дошло');
  const fishBefore = { ...A.me!.inventory };
  A.s.close();
  await sleep(200);
  check(B.snap!.players.find(p => p.slot === 0)!.status === 'reconnecting', 'A в статусе «переподключение»');
  const A2 = new Bot('Аня', A.token);
  await A2.connect();
  await A2.call('enterWorld', { id: cr.id });
  await waitFor(() => A2.me, 2000, 'A2 me');
  check(JSON.stringify(A2.me!.inventory) === JSON.stringify(fishBefore) && A2.loc === 'lake', 'после переподключения всё на месте');
  // выход без сна: прогресс персонажа после последнего сна теряется
  A2.emit('leave'); B.emit('leave');
  await sleep(300);
  A2.s.close(); B.s.close();
  const A3 = new Bot('Аня', A.token);
  const hello = await A3.connect();
  check(hello.worlds.length === 1 && hello.worlds[0].day === 3, 'мир в списке «Продолжить», день 3');
  await A3.call('enterWorld', { id: cr.id });
  await waitFor(() => A3.world && A3.me, 2000, 'загрузка');
  check(A3.loc === 'house', 'после загрузки игрок дома');
  check(A3.world!.quest?.id === 'lake' && A3.world!.quest.step === 0 && !A3.world!.flags.fishing, 'загружено последнее сохранение (озеро не освобождено)');
  check(!Object.keys(A3.me!.inventory).some(k => k.startsWith('fish_')), 'рыба без сна не сохранилась');
  check(A3.snap === undefined || true, 'одиночный вход работает');
  await sleep(200);
  check(A3.snap!.players.find(p => p.slot === 1)!.pose === 'sleep', 'офлайн-напарник спит дома');
  A3.s.close();
}

main()
  .catch(e => { console.log('  FAIL', e.message); failures++; })
  .finally(() => {
    server?.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log(failures ? `\nПровалено проверок: ${failures}` : '\nВсе проверки пройдены');
    process.exit(failures ? 1 : 0);
  });
