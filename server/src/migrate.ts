// Миграция сохранений между версиями формата. Каждая ступень идемпотентна: повторный прогон ничего не ломает.
// Существующий прогресс игроков не удаляется никогда, только дополняется.
import { caveFlag } from '../../shared/caves.ts';
import { campFlag } from '../../shared/regions.ts';
import { MAX_LEVEL, xpToNext } from '../../shared/config.ts';
import { SAVE_VERSION, type WorldSave } from '../../shared/types.ts';

export function migrateSave(save: WorldSave, createdAt: number): WorldSave {
  let v = save.version ?? 1;
  if (v < 2) {
    // v2: журнал приключений, трофеи, этажи пещеры, задание «Спасение кузнеца», таблица опыта из ТЗ
    save.stats ??= { startedAt: createdAt, kills: 0, fish: 0, veggies: 0, bosses: 0, rescued: 0, cooked: 0 };
    save.trophies ??= [];
    if (save.flags.unlock_cave) save.flags[caveFlag(1)] = true;
    if (save.questsDone.includes('lake') && !save.quest && !save.questsDone.includes('cave')) {
      save.quest = { id: 'cave', step: 0, counter: 0 };
    }
    // новая таблица опыта: накопленный опыт сверх порога сразу переводится в уровни
    for (const p of save.players) {
      if (!p) continue;
      while (p.level < MAX_LEVEL && p.xp >= xpToNext(p.level)) { p.xp -= xpToNext(p.level); p.level++; }
    }
    v = 2;
  }
  if (v < 3) {
    // v3: огород и лагерь гоблинов; кто уже спас кузнеца, сразу получает задание лагеря
    save.garden ??= {};
    if (save.questsDone.includes('cave')) {
      save.flags.unlock_camp = true;
      save.flags[campFlag(1)] = true;
      if (!save.quest && !save.questsDone.includes('camp')) save.quest = { id: 'camp', step: 0, counter: 0 };
    }
    v = 3;
  }
  if (v < 4) {
    // v4: храм и катакомбы; кто прошёл кладбище, получает задание храма
    if (save.questsDone.includes('cemetery')) {
      save.flags.unlock_temple = true;
      save.flags.temple_1 = true;
      if (!save.quest && !save.questsDone.includes('temple')) save.quest = { id: 'temple', step: 0, counter: 0 };
    }
    v = 4;
  }
  if (v < 5) {
    // v5: Цитадель пепла; кто победил Стража адской кузницы, видит её на карте, кто прошёл катакомбы, получает задание
    if (save.flags.boss_forgeGuardian) save.flags.unlock_citadel = true;
    if (save.questsDone.includes('catacombs') && !save.quest && !save.questsDone.includes('citadel')) {
      save.quest = { id: 'citadel', step: 0, counter: 0 };
    }
    v = 5;
  }
  // сюда добавляются следующие ступени: if (v < 6) { ...; v = 6; }
  save.version = Math.max(v, SAVE_VERSION);
  return save;
}
