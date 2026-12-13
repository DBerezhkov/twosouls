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
  caveSlime: anim('caveSlime'),
  caveGoblin: anim('caveGoblin'),
  bigCaveRat: anim('caveRat', 2.3), // пока увеличенная пещерная крыса
  caveCrab: from('crab', 1.1, 0x90b8d0),
  strongSlime: from('slime', 1.3, 0x6080ff),
  goblinArcher: anim('goblinArcher'),
  goblinGuard: anim('goblinGuard'),
  goblinElite: anim('goblinElite'),
  goblinKing: anim('goblinKing'),
  // версия 0.3: лагерь, тёмный лес, кладбище
  goblinWarrior: anim('goblinWarrior'),
  campArcher: anim('campArcher'),
  campGuard: anim('goblinGuard', 1.12), // пока копейщик из пещеры, крупнее
  wolf: anim('wolf'),
  direWolf: anim('direWolf'),
  spider: anim('spider'),
  spiderling: anim('spider', 0.6),
  spiderQueen: anim('spiderQueen'),
  skeleton: anim('skeleton'),
  skeletonWarrior: anim('skeletonWarrior'),
  ghost: anim('ghost'),
  risenKnight: anim('risenKnight'),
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
