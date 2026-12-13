// Единый каталог ассетов клиента: что рисовать для каждого монстра и какая музыка у локации.
// Временная графика заменяется здесь (или новым листом в tools/monster_sheet.py) без правки игровой логики.
import type { MonsterKind } from '../../../shared/config.ts';
import { MONSTER_SHEETS } from './monsters.gen.ts';
import { MONSTER_ANIM_SHEETS } from './monsters_anim.gen.ts';

export interface MonArt {
  sheet: string; w: number; h: number; foot: number; scale: number; tint?: number;
  /** Анимированный лист (tools/anim_monster.py): cols кадров на направление, номера кадров стойки, шага и удара. */
  cols?: number; anim?: { idle: number[]; walk: number[]; attack: number[] };
}

/** Монстр из существующего листа: k - во сколько раз крупнее, tint - временная перекраска. */
const from = (sheet: string, k = 1, tint?: number): MonArt => {
  const s = MONSTER_SHEETS[sheet];
  return { sheet, w: s.w, h: s.h, foot: s.foot, scale: s.scale * k, tint };
};

/** Монстр с анимацией: свой лист Димы, кадры по направлениям. */
const anim = (sheet: string, k = 1): MonArt => ({ ...MONSTER_ANIM_SHEETS[sheet], sheet, scale: MONSTER_ANIM_SHEETS[sheet].scale * k });

export const MONSTER_ART: Record<MonsterKind, MonArt> = {
  rat: from('rat'), deer: from('deer'), slime: from('slime'), crab: from('crab'), goblin: from('goblin'),
  bigCrab: anim('bigCrab'),
  caveRat: anim('caveRat'),
  caveSlime: from('slime', 1.15, 0x9aff8a),
  caveGoblin: from('goblin', 1, 0xc8d0a0),
  bigCaveRat: from('rat', 2.4, 0xb0a090),
  caveCrab: from('crab', 1.1, 0x90b8d0),
  strongSlime: from('slime', 1.3, 0x6080ff),
  goblinArcher: from('goblin', 0.95, 0xa0d8a0),
  goblinGuard: from('goblin', 1.1, 0xa0a8c0),
  goblinElite: from('goblin', 1.2, 0xd09090),
  goblinKing: from('goblin', 2, 0xffd070),
  // версия 0.3: временная перекраска существующих листов (см. docs/ASSETS.md)
  goblinWarrior: from('goblin', 1.15, 0xc09070),
  campArcher: from('goblin', 1, 0x80c0a0),
  campGuard: from('goblin', 1.25, 0x8890b0),
  wolf: from('rat', 1.9, 0x9a9aa0),
  direWolf: from('rat', 2.2, 0x6a6a78),
  spider: from('crab', 1.2, 0x6a5080),
  spiderling: from('crab', 0.7, 0x8a70a0),
  spiderQueen: from('crab', 2.3, 0x9a50c0),
  skeleton: from('goblin', 1.05, 0xf0ecdc),
  skeletonWarrior: from('goblin', 1.2, 0xd8d8e8),
  ghost: from('slime', 1.2, 0xc8e8ff),
  risenKnight: from('goblin', 2.1, 0x7888a8),
  // версия 0.4
  stoneGuard: from('goblin', 1.4, 0x9a9488),
  cryptKnight: from('goblin', 1.25, 0x8a9ab8),
  imp: from('goblin', 0.8, 0xff7050),
  fireSpirit: from('slime', 1.2, 0xffa030),
  demon: from('goblin', 1.5, 0xc03828),
  forgeGuardian: from('goblin', 2.4, 0x707078),
  // версия 1.0: финальный босс
  ashLord: from('goblin', 2.7, 0xb04870),
};

/** Листы монстров для загрузки (ключ текстуры mon_<лист>). */
export const MONSTER_SHEET_KEYS = [...Object.keys(MONSTER_SHEETS), ...Object.keys(MONSTER_ANIM_SHEETS)];

/** Фоновая музыка: ключ из LocationDef.music -> файл в client/public/assets. Пока есть только деревня. */
export const MUSIC: Record<string, string> = {
  village: 'music/village.mp3',
  // forest: 'music/forest.mp3', lake: 'music/lake.mp3', cave: 'music/cave.mp3', boss: 'music/boss.mp3',
  // camp: 'music/camp.mp3', darkForest: 'music/darkForest.mp3', cemetery: 'music/cemetery.mp3',
  // temple: 'music/temple.mp3', catacombs: 'music/catacombs.mp3',
};
