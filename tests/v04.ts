// Тест версии 0.4: храм (две плиты, рычаг и решётка, камень и кристалл, зеркальные руны, сброс загадок),
// катакомбы из пяти секций, Страж адской кузницы, адская ступень снаряжения, миграция до версии 4.
// Запуск: npx tsx tests/v04.ts
import fs from 'node:fs';
import path from 'node:path';
import { getMap } from '../shared/maps.ts';
import { RUNES } from '../shared/temple.ts';
import { migrateSave } from '../server/src/migrate.ts';
import { SAVE_VERSION, type WorldSave } from '../shared/types.ts';
import { Bot, check, dataDir, finish, sleep, startServer, waitFor } from './bot.ts';

const mon = (b: Bot, kind: string) => b.snap!.monsters.find(m => m.kind === kind && !m.dead);

async function main() {
  console.log('Миграция до версии 4');
  const old: WorldSave = {
    version: 3, day: 20, flags: { forge: true, templeKey: true }, quest: null,
    questsDone: ['prologue', 'forest', 'lake', 'cave', 'camp', 'darkForest', 'cemetery'],
    objState: { house: 'repaired' }, sharedChest: {}, savedAt: 1, players: [], garden: {},
  };
  const mg = migrateSave(structuredClone(old), 1);
  check(mg.version! >= 4 && mg.quest?.id === 'temple' && mg.flags.unlock_temple && mg.flags.temple_1, 'ключ есть - открыт храм и задание');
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
  for (let i = 0; i < 40 && A.world!.quest?.id !== 'temple'; i++) { dev(A, 'questStep'); await sleep(40); }
  await waitFor(() => A.world!.quest?.id === 'temple', 3000, 'задание храма');
  check(A.world!.flags.templeKey && A.world!.flags.unlock_temple && A.world!.flags.temple_1, 'после кладбища открыт храм');
  dev(A, 'village', 'smith');
  for (const b of [A, B]) { dev(b, 'level', 18); dev(b, 'gear', 1); }
  await sleep(300);

  console.log('Зал двух плит');
  await both('temple');
  check(A.world!.quest?.step === 1, 'шаг «войти в храм» закрыт');
  check(!!mon(A, 'stoneGuard'), 'в храме каменные стражи');
  dev(A, 'killAll'); await sleep(200);
  A.clear();
  await A.use('stairs');
  check(A.loc === 'temple' && A.had('toast', t => t.includes('Дверь заперта')), 'дверь заперта, пока загадка не решена');
  const [pa, pb] = getMap('temple').objects.filter(o => o.kind === 'plate');
  await A.walkTo(pa.x, pa.y);
  await sleep(300);
  check(!A.world!.flags.temple_2, 'одной плиты мало');
  await B.walkTo(pb.x, pb.y);
  await waitFor(() => A.world!.flags.temple_2, 2000, 'плиты');
  check(true, 'вдвоём на двух плитах: дверь открылась');
  await A.use('stairs');
  await waitFor(() => A.loc === 'temple2', 2000, 'зал 2');
  await B.use('stairs');
  await waitFor(() => B.loc === 'temple2', 2000, 'зал 2 (Б)');

  console.log('Рычаг и решётка');
  dev(A, 'killAll'); await sleep(200);
  B.clear();
  await B.use('stairs');
  check(B.loc === 'temple2' && B.had('toast', t => t.includes('Решётка опущена')), 'без рычага решётка опущена');
  await A.use('lever');
  await waitFor(() => A.world!.objState.leverHeld === '1', 1000, 'рычаг');
  await A.walkTo(A.x + 64, A.y);
  await waitFor(() => !A.world!.objState.leverHeld, 1000, 'рычаг отпущен');
  check(true, 'отошёл от рычага - он отпущен (сброс)');
  B.clear();
  await B.use('stairs');
  check(B.loc === 'temple2', 'после сброса снова не пройти');
  await A.use('lever');
  await waitFor(() => A.world!.objState.leverHeld === '1', 1000, 'рычаг 2');
  await B.use('stairs');
  await waitFor(() => B.loc === 'temple3', 2000, 'Б за решёткой');
  check(true, 'пока рыцарь держит рычаг, волшебник проходит');
  check(!A.world!.flags.temple_3 && A.world!.objState.leverHeld === '1', 'рычаг держится, пока рыцарь стоит');
  await B.use('lever');
  await waitFor(() => A.world!.flags.temple_3, 2000, 'второй рычаг');
  check(true, 'рычаг с той стороны поднял решётку навсегда');
  await A.walkTo(A.x + 64, A.y);
  await A.use('stairs');
  await waitFor(() => A.loc === 'temple3', 2000, 'А в зале 3');

  console.log('Камень и кристалл');
  dev(A, 'killAll'); await sleep(200);
  B.clear();
  await B.use('crystal');
  check(B.had('toast', t => t.includes('загораживает')), 'камень загораживает кристалл');
  await B.use('boulder');
  check(B.had('toast', t => t.includes('только рыцарю')), 'волшебнику камень не сдвинуть');
  A.clear();
  await A.use('boulder');
  await waitFor(() => A.world!.objState.boulder === 'moved', 1000, 'камень');
  await A.use('crystal');
  check(A.had('toast', t => t.includes('только на магию')) && !A.world!.flags.temple_4, 'кристалл не откликается на рыцаря');
  await B.use('crystal');
  await waitFor(() => A.world!.flags.temple_4, 2000, 'кристалл');
  check(true, 'волшебник пробудил кристалл, дверь открыта');
  await A.use('stairs'); await B.use('stairs');
  await waitFor(() => A.loc === 'temple4' && B.loc === 'temple4', 2000, 'зал 4');

  console.log('Зеркальные руны');
  dev(A, 'killAll'); await sleep(200);
  A.clear(); B.clear();
  await A.use('plaque'); await B.use('plaque');
  const hintA = A.events.find(e => e.ev === 'dialog')?.d.lines.join(' ') ?? '';
  const hintB = B.events.find(e => e.ev === 'dialog')?.d.lines.join(' ') ?? '';
  check(hintA.includes('первая') && hintA.includes('третья') && hintB.includes('вторая'), 'каждый видит свою часть подсказки');
  check(!('runeSeq' in A.world!.objState), 'ответ не уходит клиенту');
  const nameAt = (s: string, word: string) => RUNES.findIndex(r => new RegExp(`${word}( руна)? - ${r.name}`).test(s));
  const seq = [nameAt(hintA, 'первая'), nameAt(hintB, 'вторая'), nameAt(hintA, 'третья')];
  check(seq.every(i => i >= 0), 'из двух половин собирается порядок');
  await A.use(`rune${seq[0]}`);
  await waitFor(() => A.world!.objState.runeStep === '1', 1000, 'руна 1');
  A.clear();
  await A.use(`rune${[0, 1, 2, 3].find(i => i !== seq[1])!}`);
  await waitFor(() => A.world!.objState.runeStep === '0', 1000, 'сброс рун');
  check(A.had('toast', t => t.includes('сменились')) && !A.world!.objState.runeLit, 'ошибка - руны гаснут, порядок меняется');
  A.clear(); B.clear();
  await A.use('plaque'); await B.use('plaque');
  const hA2 = A.events.find(e => e.ev === 'dialog')?.d.lines.join(' ') ?? '';
  const hB2 = B.events.find(e => e.ev === 'dialog')?.d.lines.join(' ') ?? '';
  seq.splice(0, 3, nameAt(hA2, 'первая'), nameAt(hB2, 'вторая'), nameAt(hA2, 'третья'));
  for (const i of seq) { await A.use(`rune${i}`); await sleep(80); }
  await waitFor(() => A.world!.flags.cata_1, 2000, 'руны');
  await waitFor(() => A.world!.questsDone.includes('temple') && A.world!.quest?.id === 'catacombs', 3000, 'задание катакомб');
  check(A.world!.flags.unlock_catacombs, 'храм пройден, открыты катакомбы');

  console.log('Катакомбы');
  await A.use('stairs');
  await waitFor(() => A.loc === 'catacombs', 2000, 'спуск из зеркального зала');
  check(true, 'из зеркального зала лестница ведёт в катакомбы');
  dev(B, 'tp', 'catacombs');
  await waitFor(() => B.loc === 'catacombs', 2000, 'Б в катакомбах');
  const seen = new Set<string>();
  for (const [i, id] of ['catacombs', 'cata2', 'cata3', 'cata4'].entries()) {
    await waitFor(() => A.loc === id, 2000, id);
    await sleep(400); // снимок новой секции
    for (const m of A.snap!.monsters) seen.add(m.kind);
    dev(A, 'killAll');
    await waitFor(() => A.world!.flags[`cata_${i + 2}`], 2000, `секция ${i + 2} открыта`);
    await A.use('stairs');
  }
  await waitFor(() => A.loc === 'cata5', 2000, 'секция 5');
  check(['cryptKnight', 'stoneGuard', 'imp', 'fireSpirit', 'demon'].every(k => seen.has(k)), 'нежить, демоны, стражи и огненные духи');
  await waitFor(() => !!mon(A, 'forgeGuardian'), 2000, 'страж кузницы');
  check(true, 'в последней секции Страж адской кузницы');
  A.clear();
  await A.use('hellForge');
  check(A.had('toast', t => t.includes('не подпустит')), 'к горну не подойти, пока жив страж');
  dev(A, 'killAll');
  await waitFor(() => A.world!.flags.boss_forgeGuardian, 3000, 'страж');
  check(A.world!.trophies.includes('forgeHammer'), 'молот стража в трофеях');
  check(A.world!.flags.unlock_citadel && A.had('toast', t => t.includes('Цитадель пепла')), 'после стража на карте мира сразу открылась Цитадель');
  await A.use('hellForge');
  await waitFor(() => A.world!.flags.hellForgeLit, 2000, 'горн');
  check(A.had('dialog', d => d.who === 'Адская кузница'), 'горн разожжён');

  console.log('Адская ступень');
  dev(A, 'tp', 'village'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'village' && B.loc === 'village', 2000, 'деревня');
  await A.use('smith');
  await waitFor(() => A.world!.flags.hellForge && A.world!.questsDone.includes('catacombs'), 3000, 'кузнец');
  check(A.had('dialog', d => d.who === 'Кузнец' && d.lines.join(' ').includes('Адская')), 'кузнец рассказывает про адскую кузницу');
  check(A.had('questDone', d => d.message.includes('адской ступени')), 'кузнец открыл адскую ступень');
  check(A.world!.quest?.id === 'citadel', 'после кузнеца задание Цитадели');
  A.clear();
  await A.use('smith');
  await waitFor(() => A.had('open', d => d.ui === 'forge'), 1000, 'кузница');
  await B.use('smith');
  B.emit('upgrade', { slot: 'staff' });
  await waitFor(() => B.me?.equipment.find(e => e.slot === 'staff')?.tier === 2, 2000, 'адская ступень');
  check(true, 'снаряжение улучшается до адской ступени');

  console.log('Цитадель');
  dev(A, 'tp', 'citadel'); dev(B, 'tp', 'citadel');
  await waitFor(() => A.loc === 'citadel' && B.loc === 'citadel', 2000, 'цитадель');
  await waitFor(() => !!mon(A, 'ashLord'), 2000, 'финальный босс');
  check(true, 'в Цитадели ждёт Повелитель пепла');
  A.clear();
  dev(A, 'killAll');
  await waitFor(() => A.world!.questsDone.includes('citadel'), 3000, 'финал');
  check(A.world!.flags.gameComplete && !A.world!.quest, 'финальный босс побеждён, история пройдена');
  check(A.world!.trophies.includes('ashCrown'), 'пепельная корона в трофеях');
  dev(A, 'tp', 'village'); dev(B, 'tp', 'village');
  await waitFor(() => A.loc === 'village' && B.loc === 'village', 2000, 'домой');

  console.log('Сброс загадок');
  dev(A, 'puzzleReset');
  await waitFor(() => !A.world!.flags.temple_2 && !A.world!.objState.runeStep, 1000, 'сброс');
  check(true, 'команда разработчика сбрасывает загадки храма');

  console.log('Сохранение');
  dev(A, 'save');
  await sleep(300);
  const file = JSON.parse(fs.readFileSync(path.join(dataDir, 'worlds', `${cr.id}.json`), 'utf8'));
  check(file.save.version === SAVE_VERSION && file.save.flags.hellForge && file.save.flags.gameComplete, 'адская кузница и финал в сохранении');
  A.s.close(); B.s.close();
}

finish(main());
