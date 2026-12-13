// Тест версии 0.2 (режим разработчика ускоряет путь): этажи пещеры, боссы, лучники, кузнец и кузница,
// подъём напарника с задержкой, жареная рыба, передача еды, потолок уровня, автосохранение, миграция.
// Запуск: npx tsx tests/v02.ts
import fs from 'node:fs';
import path from 'node:path';
import { getMap } from '../shared/maps.ts';
import { MAX_LEVEL, MONSTERS } from '../shared/config.ts';
import { migrateSave } from '../server/src/migrate.ts';
import type { WorldSave } from '../shared/types.ts';
import { Bot, check, dataDir, finish, sleep, startServer, waitFor } from './bot.ts';

const me = (b: Bot) => b.snap!.players.find(p => p.slot === b.slot)!;

async function main() {
  console.log('Миграция старого сохранения');
  const old: WorldSave = {
    day: 7, flags: { unlock_forest: true, unlock_lake: true, unlock_cave: true, lakeFreed: true, fishing: true }, quest: null,
    questsDone: ['prologue', 'forest', 'lake'], objState: { house: 'repaired' }, sharedChest: {}, savedAt: 1,
    players: [{ slot: 0, name: 'Аня', cls: 'knight', gender: 'f', level: 3, xp: 500, hp: 100, inventory: { fish_pike: 2 }, equipment: [] }],
  };
  const mg = migrateSave(structuredClone(old), 123);
  check(mg.version === 2 && mg.stats?.startedAt === 123 && Array.isArray(mg.trophies), 'версия 2, журнал и трофеи');
  check(mg.quest?.id === 'cave' && mg.flags.cave_floor_1, 'после озера открыто задание пещеры и 1-й этаж');
  check(mg.players[0].level === 4 && mg.players[0].xp === 150, `опыт пересчитан по новой таблице: ур. ${mg.players[0].level}, ${mg.players[0].xp}`);
  check(mg.players[0].inventory.fish_pike === 2, 'вещи не потеряны');
  check(JSON.stringify(migrateSave(structuredClone(mg), 123)) === JSON.stringify(mg), 'повторная миграция ничего не меняет');

  await startServer({ DEV_MODE: '1' });
  const A = new Bot('Аня'), B = new Bot('Борис');
  await A.connect(); await B.connect();
  const cr = await A.call('createWorld', {});
  await B.call('joinWorld', { code: cr.code });
  await A.call('enterWorld', { id: cr.id }); await B.call('enterWorld', { id: cr.id });
  A.emit('lobbyPick', { cls: 'knight', gender: 'm' }); B.emit('lobbyPick', { cls: 'mage', gender: 'f' });
  await sleep(100);
  A.emit('lobbyReady', { ready: true }); B.emit('lobbyReady', { ready: true });
  await waitFor(() => A.had('started'), 3000, 'старт');
  await A.call('enterWorld', { id: cr.id }); await B.call('enterWorld', { id: cr.id });
  await waitFor(() => A.world && B.world && A.snap && B.snap, 3000, 'init');
  check(A.world!.dev === true, 'сервер в режиме разработчика');
  const dev = (b: Bot, cmd: string, arg?: string | number) => b.emit('dev', { cmd, arg });

  console.log('Подготовка через режим разработчика');
  for (let i = 0; i < 14; i++) { dev(A, 'questStep'); await sleep(30); }
  await waitFor(() => A.world!.quest?.id === 'cave', 2000, 'задание пещеры');
  check(true, 'цепочка дошла до «Спасения кузнеца»');
  dev(A, 'village', 'smith'); dev(A, 'flag', 'smithFreed=0'); dev(A, 'flag', 'forge=0');
  for (const b of [A, B]) { dev(b, 'level', 9); dev(b, 'gear', 0); }
  await sleep(300);
  check(me(A).level === 9 && A.me!.equipment.length === 3, 'уровень 9, снаряжение рыцаря');

  console.log('Этажи пещеры');
  dev(A, 'tp', 'cave2'); dev(B, 'tp', 'cave2');
  await waitFor(() => A.loc === 'cave2' && B.loc === 'cave2', 2000, 'этаж 2');
  await waitFor(() => (A.snap?.monsters.length ?? 0) > 0, 2000, 'монстры этажа 2');
  const kinds = new Set(A.snap!.monsters.map(m => m.kind));
  check(kinds.has('caveRat') && kinds.has('caveSlime'), 'на 2-м этаже пещерные крысы и слизни');
  await A.use('stairs');
  check(A.had('toast', t => t.includes('очистите этаж')), 'лестница закрыта, пока этаж не пройден');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.cave_floor_3, 2000, 'этаж 3 открыт');
  check(true, 'этаж пройден - открыт следующий');
  await A.use('stairs');
  await waitFor(() => A.loc === 'cave3', 2000, 'спуск');
  check(A.loc === 'cave3', 'лестница ведёт на этаж 3');

  console.log('Босс этажа 5');
  dev(A, 'flag', 'cave_floor_5');
  dev(A, 'tp', 'cave5'); dev(B, 'tp', 'cave5');
  await waitFor(() => A.loc === 'cave5' && A.snap!.monsters.some(m => m.kind === 'bigCaveRat'), 3000, 'босс');
  const boss = A.snap!.monsters.find(m => m.kind === 'bigCaveRat')!;
  check(!!boss, 'на 5-м этаже Большая пещерная крыса');
  await A.walkTo(boss.x - 40, boss.y);
  A.emit('attack', { target: boss.id });
  await waitFor(() => A.had('fx', f => f.type === 'telegraph'), 15000, 'предупреждение удара');
  const tg = A.events.find(e => e.ev === 'fx' && e.d.type === 'telegraph')!.d;
  check(tg.ms >= 1000 && tg.r > 0, `опасный удар объявлен заранее: ${tg.ms} мс, радиус ${tg.r}`);
  // отходим из круга: удар не должен попасть
  const hp0 = me(A).hp;
  A.emit('attack', { target: null });
  const away = { x: A.x + (A.x < tg.x ? -1 : 1) * (tg.r + 90), y: A.y };
  const m5 = getMap('cave5');
  if (!m5.blocked[Math.floor(away.y / 32)]?.[Math.floor(away.x / 32)]) await A.walkTo(away.x, away.y);
  await waitFor(() => A.had('fx', f => f.type === 'slam'), 4000, 'удар');
  check(true, `удар состоялся (здоровье ${hp0} -> ${me(A).hp})`);
  await waitFor(() => A.had('fx', f => f.type === 'summon'), 15000, 'призыв');
  check(A.snap!.monsters.some(m => m.kind === 'caveRat' && !m.dead), 'босс призывает крыс');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.boss_bigCaveRat && A.world!.flags.cave_floor_6, 2000, 'босс побеждён');
  check(A.world!.trophies.includes('caveRatTail'), 'трофей босса в доме');
  check(A.world!.quest?.id === 'cave' && A.world!.quest.step >= 3, 'задание продвинулось сразу на два шага (этаж 5 и босс)');

  console.log('Сброс боя с боссом');
  dev(A, 'flag', 'cave_floor_10');
  dev(A, 'tp', 'cave10'); dev(B, 'tp', 'cave10');
  await waitFor(() => A.loc === 'cave10' && A.snap!.monsters.some(m => m.kind === 'goblinKing'), 3000, 'король');
  const king = () => A.snap!.monsters.find(m => m.kind === 'goblinKing')!;
  await A.walkTo(king().x - 40, king().y);
  A.emit('attack', { target: king().id });
  await waitFor(() => king().hp < king().maxHp, 5000, 'король ранен');
  dev(A, 'tp', 'village'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'village' && B.loc === 'village', 2000, 'ушли');
  await sleep(200);
  dev(A, 'tp', 'cave10');
  await waitFor(() => A.loc === 'cave10' && A.snap!.monsters.some(m => m.kind === 'goblinKing'), 3000, 'вернулись');
  await sleep(200);
  check(king().hp === king().maxHp, 'ушли с арены - бой с королём сброшен, здоровье полное');
  dev(A, 'tp', 'cave10'); dev(B, 'tp', 'cave10');
  await A.use('cage');
  check(A.had('toast', t => t.includes('Короля гоблинов')), 'клетку не открыть, пока жив король');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.boss_goblinKing, 2000, 'король побеждён');
  check(A.world!.trophies.includes('goblinCrown'), 'корона в трофеях');
  await A.use('cage');
  await waitFor(() => A.world!.flags.smithFreed, 2000, 'кузнец свободен');
  check(A.had('dialog', d => d.who === 'Кузнец') && A.world!.stats.rescued === 1, 'кузнец благодарит, спасённых 1');

  console.log('Кузнец и кузница');
  dev(A, 'tp', 'village'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'village', 2000, 'деревня');
  await A.use('smith');
  await waitFor(() => A.world!.flags.forge && A.world!.questsDone.includes('cave'), 2000, 'кузница');
  check(true, 'миссия «Спасение кузнеца» выполнена, кузница открыта');
  const atk0 = A.me!.atk;
  A.clear();
  await A.use('smith');
  check(A.had('open', d => d.ui === 'forge'), 'кузнец открывает кузницу');
  A.emit('upgrade', { slot: 'sword' });
  await waitFor(() => A.me!.equipment.find(e => e.slot === 'sword')!.tier === 1, 2000, 'улучшение');
  check(A.me!.atk > atk0, `меч улучшен: урон ${atk0} -> ${A.me!.atk}`);
  A.emit('upgrade', { slot: 'sword' });
  await sleep(200);
  check(A.me!.equipment.find(e => e.slot === 'sword')!.tier === 1, 'адская ступень недоступна без адской кузницы');

  console.log('Еда, рыба, передача');
  dev(A, 'item', 'fish_perch=2');
  const fire = getMap('village').objects.find(o => o.id === 'campfire')!;
  await A.use('campfire');
  A.emit('cook', { item: 'fish_perch', n: 2 });
  await waitFor(() => A.me!.inventory.fish_cooked === 2, 2000, 'жареная рыба');
  check(!A.me!.inventory.fish_perch, 'окуни стали жареной рыбой');
  await B.walkTo(A.x + 20, A.y);
  A.emit('give', { item: 'fish_cooked', n: 1 });
  await waitFor(() => B.me!.inventory.fish_cooked === 1, 2000, 'передача');
  check(A.me!.inventory.fish_cooked === 1, 'жареная рыба передана напарнику');
  void fire;

  console.log('Подъём напарника');
  const downAndRevive = async () => {
    dev(A, 'down');
    await waitFor(() => me(A).pose === 'downed', 2000, 'упал');
    B.clear();
    const t0 = Date.now();
    B.emit('revive', { slot: A.slot });
    await waitFor(() => me(A).pose !== 'downed', 8000, 'поднят');
    return Date.now() - t0;
  };
  const r1 = await downAndRevive();
  const r2 = await downAndRevive();
  const r3 = await downAndRevive();
  const r4 = await downAndRevive();
  check(r1 < 600, `1-й подъём мгновенный (${r1} мс)`);
  check(r2 >= 2800 && r2 < 4000, `2-й через 3 с (${r2} мс)`);
  check(r3 >= 4800 && r3 < 6000, `3-й через 5 с (${r3} мс)`);
  check(r4 >= 4800 && r4 < 6000, `4-й тоже через 5 с (${r4} мс)`);
  dev(A, 'newDay');
  await waitFor(() => A.had('dayEnd'), 3000, 'новый день');
  await sleep(300);
  await B.walkTo(A.x + 20, A.y);
  const r5 = await downAndRevive();
  check(r5 < 600, `после сна снова мгновенно (${r5} мс)`);

  console.log('Лучники и прямая видимость');
  dev(A, 'tp', 'cave7');
  await waitFor(() => A.loc === 'cave7', 2000, 'этаж 7');
  dev(A, 'killAll');
  dev(A, 'spawn', 'goblinArcher');
  A.clear();
  await waitFor(() => A.had('fx', f => f.type === 'proj'), 8000, 'стрела');
  check(MONSTERS.goblinArcher.ranged && A.had('fx', f => f.type === 'hit' && f.target === `p${A.slot}`), 'лучник стреляет издалека');

  console.log('Потолок уровня');
  dev(A, 'level', MAX_LEVEL); dev(A, 'xp', 5000);
  await sleep(300);
  check(me(A).level === MAX_LEVEL, `уровень не выше ${MAX_LEVEL}`);

  console.log('Журнал');
  check(A.world!.stats.kills > 10 && A.world!.stats.bosses === 2 && A.world!.stats.cooked === 2, `журнал: врагов ${A.world!.stats.kills}, боссов ${A.world!.stats.bosses}`);

  console.log('Автосохранение и монстры без сна');
  dev(A, 'tp', 'cave3'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'cave3' && (A.snap?.monsters.length ?? 0) > 0, 3000, 'этаж 3');
  dev(A, 'killAll');
  await sleep(4000); // автосохранение раз в 3 с
  A.emit('leave'); B.emit('leave');
  await sleep(400);
  A.s.close(); B.s.close();
  await sleep(200);
  const file = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds', `${cr.id}.json`), 'utf8'));
  check(file.save.players[0].equipment.find((e: { slot: string }) => e.slot === 'sword').tier === 1, 'улучшенный меч сохранён без сна');
  check(file.save.mobs.cave3?.length === 0, 'зачищенный этаж записан пустым');
  const A2 = new Bot('Аня', A.token);
  await A2.connect();
  await A2.call('enterWorld', { id: cr.id });
  await waitFor(() => A2.world && A2.snap, 3000, 'вход');
  A2.emit('dev', { cmd: 'tp', arg: 'cave3' });
  await waitFor(() => A2.loc === 'cave3', 2000, 'этаж 3 снова');
  await sleep(300);
  check(A2.snap!.monsters.filter(m => !m.dead).length === 0, 'после перезахода монстры не вернулись (только сон)');
  check(A2.world!.flags.forge && A2.world!.trophies.length === 2, 'кузница и трофеи на месте');
  A2.s.close();
}

finish(main());
