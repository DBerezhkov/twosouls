// Области 0.3-0.4: заброшенный лагерь гоблинов (три участка), тёмный лес, старое кладбище, склепы, катакомбы.
// Карты постоянные (shared/areas.ts), графика временная. Когда появятся картинки, область
// переводится на фон (backdrop) с картой, размеченной по картинке, как лес и озеро.
import { caveFlag, caveFloorOf, caveId, CAVE_FLOOR_COUNT } from './caves.ts';

export type RegionId = 'camp' | 'camp2' | 'camp3' | 'darkForest' | 'cemetery' | 'crypt1' | 'crypt2' | 'crypt3'
  | 'catacombs' | 'cata2' | 'cata3' | 'cata4' | 'cata5' | 'citadel';

export interface RegionDef {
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
const CATA = { floor: 0x4e3e38, wall: 0x1c1210, accent: 0xff5030 };

export const REGIONS: RegionDef[] = [
  { id: 'camp', name: 'Заброшенный лагерь. Внешний частокол', lvl: '10-11', theme: CAMP, music: 'camp',
    unlockFlag: 'camp_1' },
  { id: 'camp2', name: 'Заброшенный лагерь. Палаточный двор', lvl: '11', theme: CAMP, music: 'camp',
    unlockFlag: 'camp_2' },
  { id: 'camp3', name: 'Заброшенный лагерь. Склад вождя', lvl: '12', theme: CAMP, music: 'camp',
    unlockFlag: 'camp_3' },
  { id: 'darkForest', name: 'Тёмный лес', lvl: '12-14', music: 'darkForest', dark: 0.28,
    theme: { floor: 0x3e4a32, wall: 0x101a0c, accent: 0xb0c8ff, outdoor: true },
    unlockFlag: 'unlock_darkForest' },
  { id: 'cemetery', name: 'Старое кладбище', lvl: '14-16', music: 'cemetery', dark: 0.22,
    theme: { floor: 0x4b5244, wall: 0x1c2118, accent: 0x9affc8, outdoor: true },
    unlockFlag: 'unlock_cemetery' },
  { id: 'crypt1', name: 'Северный склеп', lvl: '14-15', theme: CRYPT, music: 'cemetery', parent: 'cemetery', dark: 0.3 },
  { id: 'crypt2', name: 'Восточный склеп', lvl: '15', theme: CRYPT, music: 'cemetery', parent: 'cemetery', dark: 0.3 },
  { id: 'crypt3', name: 'Склеп рыцаря', lvl: '16', theme: CRYPT, music: 'boss', parent: 'cemetery', dark: 0.3 },
  // катакомбы (версия 0.4): пять секций, в последней Страж адской кузницы
  { id: 'catacombs', name: 'Катакомбы. Древние коридоры', lvl: '18', theme: CATA, music: 'catacombs', dark: 0.25,
    unlockFlag: 'cata_1' },
  { id: 'cata2', name: 'Катакомбы. Огненные залы', lvl: '18-19', theme: CATA, music: 'catacombs', dark: 0.25,
    unlockFlag: 'cata_2' },
  { id: 'cata3', name: 'Катакомбы. Зал статуй', lvl: '19', theme: CATA, music: 'catacombs', dark: 0.25,
    unlockFlag: 'cata_3' },
  { id: 'cata4', name: 'Катакомбы. Лавовые мосты', lvl: '19-20', theme: CATA, music: 'catacombs', dark: 0.25,
    unlockFlag: 'cata_4' },
  { id: 'cata5', name: 'Катакомбы. Адская кузница', lvl: '20', theme: CATA, music: 'boss', dark: 0.2,
    unlockFlag: 'cata_5' },
  // Цитадель (версия 1.0): финальный босс, открывается сразу после победы над Стражем адской кузницы
  { id: 'citadel', name: 'Цитадель пепла', lvl: '20+', music: 'boss', dark: 0.25,
    theme: { floor: 0x3e3644, wall: 0x141018, accent: 0xc070ff }, unlockFlag: 'unlock_citadel' },
];

// ---------- цепочки участков: пещера (10 этажей), лагерь (3), храм (4 зала), катакомбы (5 секций) ----------

export type ChainId = 'cave' | 'camp' | 'temple' | 'catacombs';
export const campFlag = (n: number) => `camp_${n}`;
const CHAINS: Record<Exclude<ChainId, 'cave'>, { ids: string[]; flag: (n: number) => string }> = {
  camp: { ids: ['camp', 'camp2', 'camp3'], flag: campFlag },
  temple: { ids: ['temple', 'temple2', 'temple3', 'temple4'], flag: n => `temple_${n}` },
  catacombs: { ids: ['catacombs', 'cata2', 'cata3', 'cata4', 'cata5'], flag: n => `cata_${n}` },
};

/** Участок в цепочке: номер, всего, флаг открытия следующего и его id. null - локация не из цепочки.
 *  Последний зал храма ведёт в первую секцию катакомб. */
export function chainOf(loc: string): { chain: ChainId; n: number; count: number; next: string | null; nextFlag: string | null } | null {
  const c = caveFloorOf(loc);
  if (c) return { chain: 'cave', n: c, count: CAVE_FLOOR_COUNT, next: c < CAVE_FLOOR_COUNT ? caveId(c + 1) : null, nextFlag: c < CAVE_FLOOR_COUNT ? caveFlag(c + 1) : null };
  for (const [chain, d] of Object.entries(CHAINS) as [Exclude<ChainId, 'cave'>, (typeof CHAINS)['camp']][]) {
    const k = d.ids.indexOf(loc);
    if (k < 0) continue;
    const last = k + 1 >= d.ids.length;
    if (last && chain === 'temple') return { chain, n: k + 1, count: d.ids.length, next: 'catacombs', nextFlag: CHAINS.catacombs.flag(1) };
    return { chain, n: k + 1, count: d.ids.length, next: last ? null : d.ids[k + 1], nextFlag: last ? null : d.flag(k + 2) };
  }
  return null;
}

/** Участки цепочки по порядку: [id, флаг открытия]. */
export function chainAreas(chain: ChainId): { id: string; flag: string }[] {
  if (chain === 'cave') return Array.from({ length: CAVE_FLOOR_COUNT }, (_, i) => ({ id: caveId(i + 1), flag: caveFlag(i + 1) }));
  return CHAINS[chain].ids.map((id, i) => ({ id, flag: CHAINS[chain].flag(i + 1) }));
}


