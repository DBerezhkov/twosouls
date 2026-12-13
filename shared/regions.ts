// Области версии 0.3: заброшенный лагерь гоблинов (три участка), тёмный лес, старое кладбище и склепы.
// Карты строит генератор (shared/caves.ts), графика временная. Когда появятся картинки, область
// переводится на фон (backdrop) с ручной картой, как лес и озеро.
import { caveFlag, caveFloorOf, caveId, CAVE_FLOOR_COUNT, type AreaGenDef } from './caves.ts';

export type RegionId = 'camp' | 'camp2' | 'camp3' | 'darkForest' | 'cemetery' | 'crypt1' | 'crypt2' | 'crypt3';

export interface RegionDef extends AreaGenDef {
  id: RegionId;
  name: string;
  lvl: string;
  theme: { floor: number; wall: number; accent: number; outdoor?: boolean };
  music: string;
  unlockFlag?: string;
  /** Склеп: выход ведёт обратно к своей двери на кладбище, на карте мира его нет. */
  parent?: RegionId;
  /** Затемнение (полумрак), 0-1. */
  dark?: number;
}

const CAMP = { floor: 0x7a6446, wall: 0x26331d, accent: 0xe0a040, outdoor: true };
const CRYPT = { floor: 0x4a4a52, wall: 0x1c1c22, accent: 0x9ab0ff };

export const REGIONS: RegionDef[] = [
  { id: 'camp', name: 'Заброшенный лагерь. Внешний частокол', lvl: '10-11', seed: 1101, rooms: 6, theme: CAMP, music: 'camp',
    unlockFlag: 'camp_1', deco: ['tents', 'barrels', 'crates', 'fences'], end: 'u',
    mobs: [{ kind: 'goblinWarrior', count: 6 }, { kind: 'campArcher', count: 3 }] },
  { id: 'camp2', name: 'Заброшенный лагерь. Палаточный двор', lvl: '11', seed: 1202, rooms: 6, theme: CAMP, music: 'camp',
    unlockFlag: 'camp_2', deco: ['tents', 'bonfires', 'carts', 'barrels'], end: 'u',
    mobs: [{ kind: 'goblinWarrior', count: 4 }, { kind: 'campArcher', count: 4 }, { kind: 'campGuard', count: 2 }] },
  { id: 'camp3', name: 'Заброшенный лагерь. Склад вождя', lvl: '12', seed: 1303, rooms: 5, theme: CAMP, music: 'camp',
    unlockFlag: 'camp_3', deco: ['crates', 'barrels', 'tents', 'fences'], end: 'h',
    mobs: [{ kind: 'campGuard', count: 5 }, { kind: 'campArcher', count: 3 }] },
  { id: 'darkForest', name: 'Тёмный лес', lvl: '12-14', seed: 1404, rooms: 5, music: 'darkForest', dark: 0.28,
    theme: { floor: 0x3e4a32, wall: 0x101a0c, accent: 0xb0c8ff, outdoor: true },
    unlockFlag: 'unlock_darkForest', deco: ['trees', 'bushes', 'webs', 'rocks'], boss: 'spiderQueen',
    mobs: [{ kind: 'wolf', count: 6 }, { kind: 'direWolf', count: 3 }, { kind: 'spider', count: 6 }] },
  { id: 'cemetery', name: 'Старое кладбище', lvl: '14-16', seed: 1505, rooms: 7, music: 'cemetery', dark: 0.22,
    theme: { floor: 0x4b5244, wall: 0x1c2118, accent: 0x9affc8, outdoor: true },
    unlockFlag: 'unlock_cemetery', deco: ['graves', 'deadTrees', 'fences'], extras: ['1', '2', '3'],
    mobs: [{ kind: 'skeleton', count: 6 }, { kind: 'ghost', count: 4 }, { kind: 'skeletonWarrior', count: 3 }] },
  { id: 'crypt1', name: 'Северный склеп', lvl: '14-15', seed: 1601, rooms: 4, theme: CRYPT, music: 'cemetery', parent: 'cemetery', dark: 0.3,
    deco: ['torches', 'graves'], end: 'l', mobs: [{ kind: 'skeleton', count: 3 }, { kind: 'ghost', count: 2 }] },
  { id: 'crypt2', name: 'Восточный склеп', lvl: '15', seed: 1702, rooms: 4, theme: CRYPT, music: 'cemetery', parent: 'cemetery', dark: 0.3,
    deco: ['torches', 'graves'], end: 'l', mobs: [{ kind: 'skeletonWarrior', count: 3 }, { kind: 'ghost', count: 2 }] },
  { id: 'crypt3', name: 'Склеп рыцаря', lvl: '16', seed: 1803, rooms: 3, theme: CRYPT, music: 'boss', parent: 'cemetery', dark: 0.3,
    deco: ['torches'], boss: 'risenKnight', mobs: [{ kind: 'skeleton', count: 2 }] },
];

// ---------- цепочки участков: пещера (10 этажей) и лагерь (3 участка) ----------

const CAMP_IDS: RegionId[] = ['camp', 'camp2', 'camp3'];
export const campFlag = (n: number) => `camp_${n}`;

/** Участок в цепочке: номер, всего, флаг открытия следующего и его id. null - локация не из цепочки. */
export function chainOf(loc: string): { chain: 'cave' | 'camp'; n: number; count: number; next: string | null; nextFlag: string | null } | null {
  const c = caveFloorOf(loc);
  if (c) return { chain: 'cave', n: c, count: CAVE_FLOOR_COUNT, next: c < CAVE_FLOOR_COUNT ? caveId(c + 1) : null, nextFlag: c < CAVE_FLOOR_COUNT ? caveFlag(c + 1) : null };
  const k = CAMP_IDS.indexOf(loc as RegionId);
  if (k >= 0) return { chain: 'camp', n: k + 1, count: CAMP_IDS.length, next: CAMP_IDS[k + 1] ?? null, nextFlag: k + 1 < CAMP_IDS.length ? campFlag(k + 2) : null };
  return null;
}

/** Участки цепочки по порядку: [id, флаг открытия]. */
export function chainAreas(chain: 'cave' | 'camp'): { id: string; flag: string }[] {
  if (chain === 'cave') return Array.from({ length: CAVE_FLOOR_COUNT }, (_, i) => ({ id: caveId(i + 1), flag: caveFlag(i + 1) }));
  return CAMP_IDS.map((id, i) => ({ id, flag: campFlag(i + 1) }));
}
