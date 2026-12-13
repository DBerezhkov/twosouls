// Этажи пещеры: названия, уровни, цвета временной графики. Этаж 1 - нарисованная пещера из content.ts,
// карты этажей 2-10 постоянные (shared/areas.ts); с картинкой этажа карта размечается по ней.
import type { MonsterKind } from './config.ts';

export interface CaveFloorDef {
  n: number;
  name: string;
  lvl: string;              // рекомендуемый уровень
  boss?: MonsterKind;
  /** Цвета временной графики: пол, стена, подсветка. */
  theme: { floor: number; wall: number; accent: number };
}

export const CAVE_FLOORS: CaveFloorDef[] = [
  { n: 2, name: 'Сырые тоннели', lvl: '5', theme: { floor: 0x5d6058, wall: 0x2e322c, accent: 0x6f8f6a } },
  { n: 3, name: 'Заброшенная шахта', lvl: '5-6', theme: { floor: 0x6b5a45, wall: 0x35291e, accent: 0xa0763f } },
  { n: 4, name: 'Кристальный грот', lvl: '6', theme: { floor: 0x4f5670, wall: 0x262a3d, accent: 0x7fd4ff } },
  { n: 5, name: 'Логово пещерной крысы', lvl: '7', boss: 'bigCaveRat', theme: { floor: 0x5f5348, wall: 0x2d2520, accent: 0xb08a5a } },
  { n: 6, name: 'Подземное озеро', lvl: '7-8', theme: { floor: 0x4c5a5e, wall: 0x223034, accent: 0x6fd0e0 } },
  { n: 7, name: 'Гоблинские тоннели', lvl: '8', theme: { floor: 0x5e5446, wall: 0x2b241c, accent: 0xe0a040 } },
  { n: 8, name: 'Заброшенная темница', lvl: '9', theme: { floor: 0x55534f, wall: 0x262524, accent: 0xc0b090 } },
  { n: 9, name: 'Зал стражи', lvl: '9-10', theme: { floor: 0x5a4c4c, wall: 0x2a2020, accent: 0xe07a50 } },
  { n: 10, name: 'Тронный зал', lvl: '10', boss: 'goblinKing', theme: { floor: 0x5b5040, wall: 0x2a2118, accent: 0xffc040 } },
];

export const caveId = (n: number) => (n === 1 ? 'cave' : `cave${n}`);
export const caveFloorOf = (loc: string): number => (loc === 'cave' ? 1 : /^cave(\d+)$/.test(loc) ? Number(loc.slice(4)) : 0);
export const caveFlag = (n: number) => `cave_floor_${n}`;
export const CAVE_FLOOR_COUNT = 10;
