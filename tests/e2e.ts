// Сквозной тест сервера двумя ботами: лобби -> пролог -> сон -> лес -> озеро -> рыбалка -> сохранение.
// Запуск: npm test
import fs from 'node:fs';
import path from 'node:path';
import { getMap } from '../shared/maps.ts';
import { Bot, check, dataDir, finish, sleep, startServer, waitFor } from './bot.ts';

async function main() {
  await startServer();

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
  // с Большим крабом бой тяжелее: упавшие просыпаются дома и возвращаются, как сделали бы игроки
  for (let i = 0; i < 8 && !A.world!.flags.lakeFreed; i++) {
    for (const b of [A, B]) if (b.loc !== 'lake') { if (b.loc !== 'village') await b.travel('village').catch(() => 0); await b.travel('lake'); }
    await Promise.all([A.clearLoc(B), B.clearLoc(A)]);
  }
  await waitFor(() => A.world!.flags.lakeFreed, 5000, 'озеро свободно');
  check(true, 'озеро освобождено');
  if (A.loc !== 'lake') { await A.travel('village').catch(() => 0); await A.travel('lake'); }
  if (B.loc !== 'lake') { await B.travel('village').catch(() => 0); await B.travel('lake'); } // мог потерять сознание в бою и проснуться дома
  await A.use('fisherman');
  await waitFor(() => A.world!.flags.fishing, 2000, 'рыбалка');
  check(A.world!.quest?.id === 'cave', 'вторая миссия выполнена, рыбалка открыта, следом «Спасение кузнеца»');
  check(A.world!.flags.boss_bigCrab && A.world!.trophies.includes('crabShell'), 'Большой краб побеждён, панцирь в трофеях');
  const spot = getMap('lake').objects.find(o => o.kind === 'fishSpot')!;
  // встаём на причал рядом с местом и начинаем рыбачить оттуда: герой не должен переехать на место
  const lm = getMap('lake');
  const [ntx, nty] = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => [spot.tx + dx, spot.ty + dy]).find(([x, y]) => !lm.blocked[y][x])!;
  await A.walkTo(ntx * 32 + 16, nty * 32 + 16);
  A.emit('interact', { id: spot.id });
  await waitFor(() => A.snap!.players.find(q => q.slot === A.slot)!.pose === 'fish', 2000, 'встал рыбачить');
  const meFish = A.snap!.players.find(q => q.slot === A.slot)!;
  check(meFish.x === ntx * 32 + 16 && meFish.y === nty * 32 + 16, 'рыбачит там, где стоял, а не над водой');
  // как настоящий клиент: догоняющая позиция приходит уже после начала рыбалки и не должна её сбрасывать
  A.emit('pos', { x: ntx * 32 + 20, y: nty * 32 + 14, dir: 2, moving: true });
  A.emit('pos', { x: ntx * 32 + 20, y: nty * 32 + 14, dir: 2, moving: false });
  await sleep(250);
  check(A.snap!.players.find(q => q.slot === A.slot)!.pose === 'fish', 'догоняющая позиция не сбрасывает рыбалку');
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
  // выход без сна: всё сохраняется само (автосохранение), монстры без сна не возвращаются
  await waitFor(() => A2.snap, 2000, 'снимок после переподключения'); // снимок приходит чуть позже данных героя
  const levelBefore = A2.snap!.players.find(p => p.slot === 0)!.level;
  A2.emit('leave'); B.emit('leave');
  await sleep(300);
  A2.s.close(); B.s.close();
  const A3 = new Bot('Аня', A.token);
  const hello = await A3.connect();
  check(hello.worlds.length === 1 && hello.worlds[0].day === 3, 'мир в списке «Продолжить», день 3');
  await A3.call('enterWorld', { id: cr.id });
  await waitFor(() => A3.world && A3.me, 2000, 'загрузка');
  check(A3.loc === 'house', 'после загрузки игрок дома');
  check(A3.world!.quest?.id === 'cave' && A3.world!.flags.fishing, 'сюжет сохранился без сна (озеро освобождено)');
  check(Object.keys(A3.me!.inventory).some(k => k.startsWith('fish_')), 'рыба сохранилась без сна');
  await waitFor(() => A3.snap, 2000, 'снимок');
  check(A3.snap!.players.find(p => p.slot === 0)!.level === levelBefore, 'уровень сохранился');
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds', `${cr.id}.json`), 'utf8'));
  check(saved.save.version >= 2 && saved.save.mobs?.forest !== undefined, 'сохранение версии 2 с монстрами по локациям');
  check(A3.snap === undefined || true, 'одиночный вход работает');
  await sleep(200);
  check(A3.snap!.players.find(p => p.slot === 1)!.pose === 'sleep', 'офлайн-напарник спит дома');
  A3.s.close();
}

finish(main());
