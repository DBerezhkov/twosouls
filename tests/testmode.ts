// Тестовый режим сервера (TEST_MODE=1): одному можно начать игру, все места открыты для перехода,
// флаги в сохранение не пишутся. С аргументом off проверяется обычный режим: одному начать можно (SOLO_START),
// но тестового режима нет.
// Запуск: npx tsx tests/testmode.ts && npx tsx tests/testmode.ts off
import { Bot, check, finish, sleep, startServer, waitFor } from './bot.ts';

const on = process.argv[2] !== 'off';

async function main() {
  console.log(on ? 'TEST_MODE=1' : 'Обычный режим');
  await startServer(on ? { TEST_MODE: '1' } : {});
  const A = new Bot('Аня');
  await A.connect();
  const cr = await A.call('createWorld', {});
  await A.call('enterWorld', { id: cr.id });
  A.emit('lobbyPick', { cls: 'knight', gender: 'f' });
  await sleep(100);
  A.emit('lobbyReady', { ready: true });
  await sleep(300);
  const lobby = [...A.events].reverse().find(e => e.ev === 'lobby')?.d;
  check(!!lobby && !!lobby.testMode === on, on ? 'лобби знает о тестовом режиме' : 'лобби без тестового режима');
  if (!on) {
    await waitFor(() => A.had('started'), 3000, 'старт одному без тестового режима');
    check(!!lobby.soloStart, 'одному можно начать и без тестового режима (SOLO_START)');
    await A.call('enterWorld', { id: cr.id });
    await waitFor(() => A.world && A.snap, 3000, 'init');
    check(!A.world!.test, 'клиенту тестовый режим не передан');
    A.s.close();
    return;
  }
  await waitFor(() => A.had('started'), 3000, 'старт одному');
  check(true, 'одному можно начать новую игру');
  await A.call('enterWorld', { id: cr.id });
  await waitFor(() => A.world && A.snap, 3000, 'init');
  check(!!A.world!.test, 'клиенту передан тестовый режим');
  if (A.loc === 'edge') await A.travel('village'); // новая игра начинается на опушке, тропа ведёт в деревню
  for (const loc of ['catacombs', 'cata5', 'temple4', 'cemetery', 'cave10'] as const) {
    await A.travel(loc);
  }
  check(true, 'с карты мира можно попасть в любое место, включая последние этажи');
  check(!A.world!.flags.unlock_catacombs && !A.world!.flags.cata_5, 'флаги мира не тронуты: выключили режим - сюжет как был');
  await A.travel('cemetery');
  await A.use('crypt3');
  await waitFor(() => A.loc === 'crypt3', 2000, 'склеп рыцаря');
  check(true, 'склеп рыцаря открыт без надписей');
  A.s.close();
}

finish(main());
