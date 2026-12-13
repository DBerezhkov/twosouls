// Тест версии 0.3 (режим разработчика ускоряет путь): лагерь гоблинов, огород, тёмный лес (стая, паутина,
// щит Королевы пауков), кладбище и склепы, устойчивость скелетов и призраков, миграция до версии 3.
// Запуск: npx tsx tests/v03.ts
import fs from 'node:fs';
import path from 'node:path';
import { getMap } from '../shared/maps.ts';
import { migrateSave } from '../server/src/migrate.ts';
import type { WorldSave } from '../shared/types.ts';
import { Bot, check, dataDir, finish, sleep, startServer, waitFor } from './bot.ts';

const me = (b: Bot) => b.snap!.players.find(p => p.slot === b.slot)!;
const mon = (b: Bot, kind: string) => b.snap!.monsters.find(m => m.kind === kind && !m.dead);

async function main() {
  console.log('Миграция до версии 3');
  const old: WorldSave = {
    version: 2, day: 9, flags: { forge: true, smithFreed: true }, quest: null, questsDone: ['prologue', 'forest', 'lake', 'cave'],
    objState: { house: 'repaired' }, sharedChest: {}, savedAt: 1, players: [],
  };
  const mg = migrateSave(structuredClone(old), 1);
  check(mg.version === 3 && mg.quest?.id === 'camp' && mg.flags.unlock_camp && mg.flags.camp_1 && !!mg.garden, 'кузнец спасён - открыт лагерь и задание');
  check(JSON.stringify(migrateSave(structuredClone(mg), 1)) === JSON.stringify(mg), 'повторная миграция ничего не меняет');

  await startServer({ DEV_MODE: '1' });
  const A = new Bot('Аня'), B = new Bot('Борис');
  await A.connect(); await B.connect();
  const cr = await A.call('createWorld', {});
  await B.call('joinWorld', { code: cr.code });
  await A.call('enterWorld', { id: cr.id }); await B.call('enterWorld', { id: cr.id });
  A.emit('lobbyPick', { cls: 'knight', gender: 'f' }); B.emit('lobbyPick', { cls: 'mage', gender: 'm' });
  await sleep(100);
  A.emit('lobbyReady', { ready: true }); B.emit('lobbyReady', { ready: true });
  await waitFor(() => A.had('started'), 3000, 'старт');
  await A.call('enterWorld', { id: cr.id }); await B.call('enterWorld', { id: cr.id });
  await waitFor(() => A.world && B.world && A.snap && B.snap, 3000, 'init');
  const dev = (b: Bot, cmd: string, arg?: string | number) => b.emit('dev', { cmd, arg });
  const both = async (loc: string) => {
    dev(A, 'tp', loc); dev(B, 'tp', loc);
    await waitFor(() => A.loc === loc && B.loc === loc, 3000, `оба в ${loc}`);
    await sleep(150);
  };

  console.log('Подготовка');
  for (let i = 0; i < 21 && A.world!.quest?.id !== 'camp'; i++) { dev(A, 'questStep'); await sleep(40); }
  await waitFor(() => A.world!.quest?.id === 'camp', 3000, 'задание лагеря');
  check(A.world!.flags.unlock_camp && A.world!.flags.camp_1 && A.world!.flags.forge, 'после кузнеца открыт лагерь гоблинов');
  dev(A, 'village', 'smith');
  for (const b of [A, B]) { dev(b, 'level', 16); dev(b, 'gear', 1); }
  await sleep(300);

  console.log('Огород без инструментов');
  await both('village');
  const beds = getMap('village').objects.filter(o => o.kind === 'garden');
  check(beds.length === 3, 'в деревне три грядки');
  A.clear();
  await A.use(beds[0].id);
  check(A.had('toast', t => t.includes('инструментов нет')), 'без инструментов грядки не работают');

  console.log('Лагерь гоблинов');
  await both('camp');
  await waitFor(() => (A.snap?.monsters.length ?? 0) > 0, 2000, 'монстры лагеря');
  const kinds = new Set(A.snap!.monsters.map(m => m.kind));
  check(kinds.has('goblinWarrior') && kinds.has('campArcher'), 'у частокола гоблины-воины и стрелки');
  A.clear();
  await A.use('stairs');
  check(A.had('toast', t => t.includes('Ворота заперты')), 'ворота закрыты, пока охрана жива');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.camp_2, 2000, 'участок 2 открыт');
  check(A.world!.quest?.id === 'camp' && A.world!.quest.step === 2, 'шаги «прийти» и «частокол» закрыты');
  await A.use('stairs');
  await waitFor(() => A.loc === 'camp2', 2000, 'участок 2');
  check(true, 'ворота ведут на палаточный двор');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.camp_3, 2000, 'участок 3 открыт');
  await A.use('stairs');
  await waitFor(() => A.loc === 'camp3', 2000, 'участок 3');
  A.clear();
  await A.use('supplies');
  check(A.had('toast', t => t.includes('Часовые')), 'склад не обыскать при живых часовых');
  dev(A, 'killAll');
  await sleep(200);
  await A.use('supplies');
  await waitFor(() => A.world!.flags.gardenTools, 2000, 'инструменты');
  await waitFor(() => B.me!.inventory.seed_carrot === 3, 2000, 'семена у напарника');
  check(A.me!.inventory.seed_carrot === 3 && A.me!.inventory.seed_cabbage === 2, 'семена получили оба героя');
  check(A.world!.quest?.step === 4, 'осталось посадить семена');

  console.log('Огород');
  await both('village');
  A.clear();
  await A.use(beds[0].id);
  check(A.had('open', d => d.ui === 'garden' && d.bed === beds[0].id), 'пустая грядка открывает выбор семян');
  A.emit('plant', { bed: beds[0].id, crop: 'carrot' });
  await waitFor(() => A.world!.garden[beds[0].id]?.crop === 'carrot', 2000, 'посадка');
  await waitFor(() => A.world!.quest?.id === 'darkForest', 2000, 'миссия лагеря');
  check(A.world!.flags.unlock_darkForest && A.world!.questsDone.includes('camp'), 'миссия лагеря выполнена, открыт Тёмный лес');
  await A.use(beds[0].id);
  await waitFor(() => A.world!.garden[beds[0].id]?.watered, 2000, 'полив');
  check(true, 'грядку можно полить');
  await B.use(beds[1].id);
  B.emit('plant', { bed: beds[1].id, crop: 'onion' });
  await waitFor(() => A.world!.garden[beds[1].id]?.crop === 'onion', 2000, 'лук');
  check(B.me!.inventory.seed_onion === 1, 'напарник посадил лук своим семенем');
  dev(A, 'newDay');
  await waitFor(() => A.world!.day === 2, 3000, 'день 2');
  check(A.world!.garden[beds[0].id].stage === 2 && A.world!.garden[beds[1].id].stage === 1, 'политое выросло на 2, неполитое на 1');
  dev(A, 'tp', 'village');
  await waitFor(() => A.loc === 'village', 2000, 'деревня');
  await A.use(beds[0].id);
  await waitFor(() => !A.world!.garden[beds[0].id], 2000, 'урожай');
  check((A.me!.inventory.carrot ?? 0) >= 2 && A.me!.inventory.seed_carrot === 3, `морковь собрана (${A.me!.inventory.carrot}), семя вернулось`);
  check(A.world!.stats.veggies >= 2, 'урожай записан в журнал');
  await A.use('campfire');
  A.emit('cook', { item: 'carrot', n: 2 });
  await waitFor(() => A.me!.inventory.veg_stew === 2, 2000, 'рагу');
  check(true, 'из моркови на костре получилось овощное рагу');
  for (let d = 3; d <= 6; d++) { dev(A, 'newDay'); await waitFor(() => A.world!.day === d, 3000, `день ${d}`); }
  check(A.world!.garden[beds[1].id].stage === 3, 'лук не погиб за несколько дней и созрел');

  console.log('Стая волков');
  dev(A, 'tp', 'village'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'village' && B.loc === 'village', 2000, 'деревня');
  await B.walkTo(14 * 32 + 16, 18 * 32 + 16);
  await A.walkTo(14 * 32 + 16, 12 * 32 + 16);
  dev(B, 'spawn', 'wolf@230,0'); dev(B, 'spawn', 'wolf@400,0');
  await waitFor(() => B.snap!.monsters.filter(m => m.kind === 'wolf').length === 2, 2000, 'волки');
  const far = () => B.snap!.monsters.filter(m => m.kind === 'wolf').sort((a, b) => b.x - a.x)[0];
  const near = B.snap!.monsters.filter(m => m.kind === 'wolf').sort((a, b) => a.x - b.x)[0];
  const x0 = far().x;
  await sleep(600);
  check(Math.abs(far().x - x0) < 40, 'волки не замечают героя издалека');
  B.emit('attack', { target: near.id });
  await sleep(1500);
  check(x0 - far().x > 80, `задели одного - вся стая идёт на героя (сдвиг ${Math.round(x0 - far().x)} px)`);
  dev(B, 'killAll'); dev(B, 'heal');

  console.log('Паутина');
  dev(A, 'spawn', 'spider@40,0');
  await waitFor(() => A.had('fx', f => f.type === 'slowed' && f.slot === A.slot), 8000, 'замедление');
  check(!!A.me!.slow && A.me!.slow.mult < 1, `паук замедляет героя (x${A.me!.slow?.mult})`);
  dev(A, 'killAll'); dev(A, 'heal');

  console.log('Королева пауков');
  await B.walkTo(A.x, A.y + 60);
  dev(A, 'spawn', 'spiderQueen@60,0');
  await waitFor(() => !!mon(A, 'spiderQueen'), 2000, 'королева');
  const q = mon(A, 'spiderQueen')!;
  A.emit('attack', { target: q.id });
  await waitFor(() => A.had('fx', f => f.type === 'shield' && f.on), 15000, 'паутинный щит');
  await waitFor(() => !!mon(A, 'spiderQueen')?.shielded, 1000, 'щит в снимке');
  A.clear();
  await sleep(2300);
  const hits = A.events.filter(e => e.ev === 'fx' && e.d.type === 'hit' && e.d.target === q.id && e.d.from === 'p0').map(e => e.d.amount);
  check(hits.length > 0 && Math.max(...hits) <= 5, `под щитом меч почти не ранит: ${hits.join(', ')}`);
  B.emit('attack', { target: q.id });
  await waitFor(() => B.had('fx', f => f.type === 'shield' && !f.on), 5000, 'щит сожжён');
  check(true, 'огненный шар сжёг паутину');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.boss_spiderQueen, 2000, 'королева побеждена');
  check(A.world!.trophies.includes('queenFang'), 'трофей Королевы в доме');
  await both('darkForest');
  await waitFor(() => A.world!.quest?.id === 'cemetery', 2000, 'миссия леса');
  check(A.world!.flags.unlock_cemetery, 'Тёмный лес пройден, открыто кладбище');

  console.log('Скелеты и призраки');
  dev(A, 'killAll');
  for (const b of [A, B]) dev(b, 'heal');
  const ka = A.me!.atk, ma = B.me!.atk;
  const hitsOn = async (who: Bot, kind: string, slot: number) => {
    dev(A, 'killAll');
    await sleep(100);
    dev(A, 'spawn', `${kind}@40,0`);
    await waitFor(() => !!mon(A, kind), 2000, kind);
    const t = mon(A, kind)!;
    await B.walkTo(A.x - 60, A.y);
    who.clear();
    who.emit('attack', { target: t.id });
    await sleep(3200);
    who.emit('attack', { target: null });
    dev(A, 'heal'); dev(B, 'heal');
    return who.events.filter(e => e.ev === 'fx' && e.d.type === 'hit' && e.d.target === t.id && e.d.from === `p${slot}`).map(e => e.d.amount as number);
  };
  const kg = await hitsOn(A, 'ghost', A.slot);
  check(kg.length > 0 && Math.max(...kg) <= Math.ceil(ka * 1.15 * 0.5), `меч по призраку вдвое слабее: ${kg.join(', ')} (урон ${ka})`);
  const ms = await hitsOn(B, 'skeleton', B.slot);
  check(ms.length > 0 && Math.max(...ms) <= Math.ceil(ma * 1.15 * 0.6), `огонь по скелету слабее: ${ms.join(', ')} (урон ${ma})`);
  dev(A, 'killAll');

  console.log('Кладбище и склепы');
  await both('cemetery');
  await waitFor(() => A.world!.quest?.step === 1, 2000, 'шаг кладбища');
  A.clear();
  await A.use('crypt3');
  check(A.had('dialog', d => d.who === 'Склеп') && A.loc === 'cemetery', 'склеп рыцаря закрыт, пока не осмотрены два других');
  for (const c of ['crypt1', 'crypt2']) {
    await A.use(c);
    await waitFor(() => A.loc === c, 2000, c);
    await sleep(200);
    A.clear();
    await A.use('tomb');
    if (c === 'crypt1') check(A.had('toast', t => t.includes('Мертвецы')), 'надпись не прочитать при живых мертвецах');
    dev(A, 'killAll');
    await sleep(150);
    await A.use('tomb');
    await waitFor(() => A.world!.flags[`${c}_read`], 2000, `${c} осмотрен`);
    check(A.had('dialog', d => d.who === 'Надпись'), `${c}: надпись прочитана`);
    await A.goExit();
    A.emit('travel', { loc: 'village' });
    await waitFor(() => A.loc === 'cemetery', 2000, 'наверх');
    const door = getMap('cemetery').objects.find(o => o.id === c)!;
    check(Math.hypot(A.x - door.x, A.y - door.y) < 120, `из склепа вышли к его двери (${c})`);
  }
  await A.goExit();
  A.emit('travel', { loc: 'crypt3' });
  await sleep(300);
  check(A.loc === 'cemetery', 'в склеп нельзя попасть с карты мира');
  dev(A, 'tp', 'cemetery');
  await waitFor(() => A.loc === 'cemetery', 2000, 'кладбище');
  await sleep(150);
  await A.use('crypt3');
  await waitFor(() => A.loc === 'crypt3', 2000, 'склеп рыцаря');
  await waitFor(() => !!mon(A, 'risenKnight'), 2000, 'рыцарь');
  check(true, 'в склепе ждёт Восставший рыцарь');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.templeKey, 3000, 'ключ');
  check(A.world!.questsDone.includes('cemetery') && A.world!.trophies.includes('knightHelm'), 'ключ от храма получен, шлем рыцаря в трофеях');

  console.log('Сохранение');
  dev(A, 'save');
  await sleep(300);
  const file = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds', `${cr.id}.json`), 'utf8'));
  check(file.save.version === 3 && file.save.garden[beds[1].id]?.crop === 'onion', 'огород в сохранении версии 3');
  A.s.close(); B.s.close();
}

finish(main());
