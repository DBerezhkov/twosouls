// Весь баланс игры в одном месте. Числа стартовые, для тестов.

export const TILE = 32;

/** Опыт до следующего уровня (решение Димы 2026-12-13: таблица из ТЗ). Индекс 0 - с 1-го на 2-й уровень. */
export const XP_TABLE = [100, 200, 350, 550, 800, 1100, 1450, 1850, 2300, 2800, 3400, 4100, 4900, 5800, 6800, 7900, 9100, 10400, 12000];

/** Максимальный уровень первого акта. Новые акты поднимают это число, логика опыта не меняется. */
export const MAX_LEVEL = 20;

/** Опыт до следующего уровня. За пределами таблицы (будущие акты) растёт на 1600 за уровень. */
export function xpToNext(level: number): number {
  if (level - 1 < XP_TABLE.length) return XP_TABLE[level - 1];
  return XP_TABLE[XP_TABLE.length - 1] + (level - XP_TABLE.length) * 1600;
}

/** Множитель опыта от разницы (уровень монстра - уровень игрока): за слабых меньше, с 4 уровней разницы ноль. */
export const XP_FACTORS = [1, 0.8, 0.5, 0.2];
export function xpLevelFactor(diff: number): number {
  if (diff >= 0) return XP_FACTORS[0];
  return XP_FACTORS[-diff] ?? 0;
}

export type ClassId = 'knight' | 'mage';
export type Gender = 'm' | 'f';

export interface ClassStats {
  name: string;
  description: string;
  hp: number; hpPerLevel: number;
  atk: number; atkPerLevel: number;
  def: number; defPerLevel: number;
  speed: number;
}

export const CLASSES: Record<ClassId, ClassStats> = {
  knight: {
    name: 'Рыцарь',
    description: 'Защитник. Много здоровья и брони, бьёт мечом вблизи, ударом щита оглушает и отвлекает врагов на себя.',
    hp: 120, hpPerLevel: 15, atk: 7, atkPerLevel: 2, def: 5, defPerLevel: 1.5, speed: 140,
  },
  mage: {
    name: 'Волшебник',
    description: 'Поддержка. Огненный шар издалека и исцеление себя или напарника. Здоровья и брони меньше.',
    hp: 80, hpPerLevel: 10, atk: 6, atkPerLevel: 2, def: 2, defPerLevel: 0.8, speed: 140,
  },
};

export const ABILITIES = {
  sword:     { name: 'Удар мечом',   range: 46,  cooldown: 1000, mult: 1.0 },
  shieldBash:{ name: 'Удар щитом',   range: 50,  cooldown: 8000, mult: 1.3, stunMs: 1500, tauntMs: 5000 },
  fireball:  { name: 'Огненный шар', range: 250, cooldown: 1400, mult: 1.0 },
  heal:      { name: 'Исцеление',    range: 260, cooldown: 6000, base: 22, perLevel: 5 },
} as const;

export type SlotId = 'sword' | 'shield' | 'armor' | 'staff' | 'robe';
export const CLASS_SLOTS: Record<ClassId, SlotId[]> = {
  knight: ['sword', 'shield', 'armor'],
  mage: ['staff', 'robe'],
};

/** Ступени экипировки. Сейчас доступна только 0, остальные заложены на будущее. */
export const TIER_NAMES = ['Обычный', 'Улучшенный', 'Адский'];
export const TIER_MULT = [1, 2, 3.2];

export const EQUIPMENT: Record<SlotId, { name: string; atk: number; def: number }> = {
  sword:  { name: 'Меч',    atk: 5, def: 0 },
  shield: { name: 'Щит',    atk: 0, def: 4 },
  armor:  { name: 'Доспех', atk: 0, def: 6 },
  staff:  { name: 'Посох',  atk: 6, def: 0 },
  robe:   { name: 'Мантия', atk: 0, def: 3 },
};

export type ItemId = 'meat_raw' | 'meat_cooked' | 'fish_perch' | 'fish_crucian' | 'fish_pike' | 'fish_cooked'
  | 'seed_carrot' | 'seed_onion' | 'seed_cabbage' | 'carrot' | 'onion' | 'cabbage' | 'veg_stew';
export type ItemCat = 'raw' | 'food' | 'quest' | 'resource' | 'memento' | 'seed';
export const ITEMS: Record<ItemId, { name: string; icon: string; cat: ItemCat; heal?: number }> = {
  meat_raw:     { name: 'Сырое мясо',   icon: '🥩', cat: 'raw' },
  meat_cooked:  { name: 'Жареное мясо', icon: '🍖', cat: 'food', heal: 0.25 },
  fish_perch:   { name: 'Окунь',        icon: '🐟', cat: 'raw' },
  fish_crucian: { name: 'Карась',       icon: '🐠', cat: 'raw' },
  fish_pike:    { name: 'Щука',         icon: '🐡', cat: 'raw' },
  fish_cooked:  { name: 'Жареная рыба', icon: '🍤', cat: 'food', heal: 0.25 },
  seed_carrot:  { name: 'Семена моркови', icon: '🌰', cat: 'seed' },
  seed_onion:   { name: 'Семена лука',    icon: '🌰', cat: 'seed' },
  seed_cabbage: { name: 'Семена капусты', icon: '🌰', cat: 'seed' },
  carrot:       { name: 'Морковь',        icon: '🥕', cat: 'raw' },
  onion:        { name: 'Лук',            icon: '🧅', cat: 'raw' },
  cabbage:      { name: 'Капуста',        icon: '🥬', cat: 'raw' },
  veg_stew:     { name: 'Овощное рагу',   icon: '🍲', cat: 'food', heal: 0.4 },
};

/** Огород: стадий до урожая. За сон растение растёт на 1 стадию, политое - на 2. Не погибает никогда. */
export type CropId = 'carrot' | 'onion' | 'cabbage';
export const CROPS: Record<CropId, { name: string; seed: ItemId; item: ItemId; stages: number; yield: [number, number] }> = {
  carrot:  { name: 'Морковь', seed: 'seed_carrot',  item: 'carrot',  stages: 2, yield: [2, 3] },
  onion:   { name: 'Лук',     seed: 'seed_onion',   item: 'onion',   stages: 3, yield: [2, 4] },
  cabbage: { name: 'Капуста', seed: 'seed_cabbage', item: 'cabbage', stages: 4, yield: [2, 3] },
};
/** Семена со склада гоблинов (каждому герою). */
export const CAMP_SEEDS: Partial<Record<ItemId, number>> = { seed_carrot: 3, seed_onion: 2, seed_cabbage: 2 };
/** Что во что превращается на костре (1 к 1). */
export const COOK_RECIPES: Partial<Record<ItemId, ItemId>> = {
  meat_raw: 'meat_cooked', fish_perch: 'fish_cooked', fish_crucian: 'fish_cooked', fish_pike: 'fish_cooked',
  carrot: 'veg_stew', onion: 'veg_stew', cabbage: 'veg_stew',
};
/** Порядок, в котором быстрая еда (клавиша 3) берёт продукты. */
export const FOOD_ORDER: ItemId[] = ['meat_cooked', 'fish_cooked', 'veg_stew'];
/** Ступень кузницы, доступная по флагу мира: обычная всегда, улучшенная после спасения кузнеца, адская после адской кузницы. */
export const FORGE_TIERS: { tier: number; flag: string }[] = [{ tier: 1, flag: 'forge' }, { tier: 2, flag: 'hellForge' }];

export const MEAT_HEAL_PCT = 0.25;
export const MEAT_COOLDOWN = 5000;

export const REVIVE_HP_PCT = 0.3;
/** Задержка подъёма напарника: первый раз за день мгновенно, второй 3 с, дальше по 5 с. Сбрасывается сном. */
export const REVIVE_DELAYS_MS = [0, 3000, 5000];
export const reviveDelay = (n: number) => REVIVE_DELAYS_MS[Math.min(n, REVIVE_DELAYS_MS.length - 1)];
/** Автосохранение: не чаще, чем раз в столько мс после изменения. */
export const AUTOSAVE_MS = 3000;
export const KO_HOME_HP_PCT = 0.2;

export const FISH_TABLE: { item: ItemId; weight: number }[] = [
  { item: 'fish_perch',   weight: 50 },
  { item: 'fish_crucian', weight: 35 },
  { item: 'fish_pike',    weight: 15 },
];
export const FISH_BITE_MIN = 3000;
export const FISH_BITE_MAX = 9000;
export const FISH_CATCH_CHANCE = 0.5; // рыба ловится сама, подсекать не нужно
export const FISH_XP = 1;             // опыт за каждый заброс, с уловом или без, на любом уровне

export type MonsterKind =
  | 'rat' | 'deer' | 'slime' | 'crab' | 'goblin'
  | 'bigCrab' | 'caveRat' | 'caveSlime' | 'caveGoblin' | 'bigCaveRat' | 'caveCrab' | 'strongSlime'
  | 'goblinArcher' | 'goblinGuard' | 'goblinElite' | 'goblinKing'
  | 'goblinWarrior' | 'campArcher' | 'campGuard'
  | 'wolf' | 'direWolf' | 'spider' | 'spiderling' | 'spiderQueen'
  | 'skeleton' | 'skeletonWarrior' | 'ghost' | 'risenKnight'
  | 'stoneGuard' | 'cryptKnight' | 'imp' | 'fireSpirit' | 'demon' | 'forgeGuardian' | 'ashLord';

/** Механики босса. Все опасные удары объявляются заранее (windup), область рисуется у обоих игроков. */
export interface BossDef {
  flag: string;            // флаг мира: босс побеждён, больше не появляется
  trophy?: string;         // памятный трофей в дом
  unlocks?: string;        // флаг, который ставит победа сразу (новое место на карте мира)
  slam?: { every: number; windup: number; radius: number; mult: number };  // сильный удар в точку под целью
  aoe?: { every: number; windup: number; radius: number; mult: number };   // удар по кругу вокруг себя
  summon?: { every: number; kind: MonsterKind; count: number; max: number };
  enrage?: { at: number; speed: number; cd: number }; // при здоровье ниже at: множители скорости и отката атаки
  /** Паутинный щит: ms держится, урон оружием x melee; огненный шар сжигает щит сразу. */
  shield?: { every: number; ms: number; melee: number };
}

export interface MonsterDef {
  name: string; level: number; hp: number; atk: number; def: number;
  speed: number; xp: number; meat: number;
  aggressive: boolean; aggroRange: number; attackRange: number; attackCd: number;
  leash: number; radius: number;
  /** Дальняя атака: снаряд виден, бьёт только при прямой видимости. */
  ranged?: boolean;
  boss?: BossDef;
  /** Стая: заметил героя один - подходят все такие же в радиусе 260 px. */
  pack?: boolean;
  /** Удар замедляет героя: на ms мс скорость x mult. */
  slow?: { ms: number; mult: number };
  /** Устойчивость: множитель урона оружием (меч, щит) и огнём (огненный шар). */
  resist?: { melee?: number; fire?: number };
}
export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  rat:   { name: 'Крыса', level: 1, hp: 30, atk: 7, def: 1, speed: 75, xp: 10, meat: 1,
           aggressive: true, aggroRange: 150, attackRange: 30, attackCd: 1300, leash: 320, radius: 10 },
  deer:  { name: 'Олень', level: 1, hp: 40, atk: 0, def: 1, speed: 125, xp: 10, meat: 2,
           aggressive: false, aggroRange: 120, attackRange: 0, attackCd: 0, leash: 9999, radius: 13 },
  slime: { name: 'Водяной слизень', level: 2, hp: 75, atk: 9, def: 5, speed: 50, xp: 20, meat: 0,
           aggressive: true, aggroRange: 140, attackRange: 32, attackCd: 1700, leash: 300, radius: 13 },
  crab:  { name: 'Краб', level: 2, hp: 70, atk: 11, def: 4, speed: 60, xp: 22, meat: 0,
           aggressive: true, aggroRange: 160, attackRange: 40, attackCd: 1500, leash: 340, radius: 18 },
  goblin: { name: 'Гоблин', level: 3, hp: 90, atk: 13, def: 5, speed: 80, xp: 30, meat: 0,
           aggressive: true, aggroRange: 170, attackRange: 40, attackCd: 1400, leash: 360, radius: 16 },

  // ---- мини-босс озера: на пирсе, вдвое сильнее краба, входит в освобождение озера ----
  bigCrab: { name: 'Большой краб', level: 3, hp: 140, atk: 22, def: 8, speed: 60, xp: 60, meat: 0,
           aggressive: true, aggroRange: 170, attackRange: 46, attackCd: 1500, leash: 360, radius: 24,
           boss: { flag: 'boss_bigCrab', trophy: 'crabShell',
                   slam: { every: 8000, windup: 1300, radius: 56, mult: 1.6 } } },

  // ---- пещера, этажи 2-10 ----
  caveRat:    { name: 'Пещерная крыса', level: 4, hp: 80, atk: 13, def: 3, speed: 85, xp: 30, meat: 1,
                aggressive: true, aggroRange: 160, attackRange: 30, attackCd: 1200, leash: 340, radius: 11 },
  caveSlime:  { name: 'Зелёный слизень', level: 5, hp: 160, atk: 14, def: 7, speed: 45, xp: 42, meat: 0,
                aggressive: true, aggroRange: 140, attackRange: 32, attackCd: 1700, leash: 300, radius: 14 },
  caveGoblin: { name: 'Пещерный гоблин', level: 6, hp: 170, atk: 19, def: 8, speed: 85, xp: 55, meat: 0,
                aggressive: true, aggroRange: 180, attackRange: 40, attackCd: 1300, leash: 380, radius: 16 },
  bigCaveRat: { name: 'Большая пещерная крыса', level: 7, hp: 1100, atk: 22, def: 8, speed: 80, xp: 300, meat: 6,
                aggressive: true, aggroRange: 220, attackRange: 44, attackCd: 1500, leash: 700, radius: 22,
                boss: { flag: 'boss_bigCaveRat', trophy: 'caveRatTail',
                        slam: { every: 8000, windup: 1400, radius: 64, mult: 2 },
                        summon: { every: 14000, kind: 'caveRat', count: 3, max: 4 } } },
  caveCrab:   { name: 'Пещерный краб', level: 7, hp: 220, atk: 22, def: 12, speed: 60, xp: 65, meat: 0,
                aggressive: true, aggroRange: 160, attackRange: 40, attackCd: 1500, leash: 340, radius: 18 },
  strongSlime:{ name: 'Усиленный слизень', level: 7, hp: 260, atk: 20, def: 10, speed: 45, xp: 65, meat: 0,
                aggressive: true, aggroRange: 140, attackRange: 34, attackCd: 1700, leash: 300, radius: 15 },
  goblinArcher:{ name: 'Гоблин-лучник', level: 8, hp: 170, atk: 22, def: 6, speed: 75, xp: 75, meat: 0,
                aggressive: true, aggroRange: 230, attackRange: 210, attackCd: 2000, leash: 400, radius: 15, ranged: true },
  goblinGuard: { name: 'Гоблин-стражник', level: 9, hp: 300, atk: 27, def: 14, speed: 75, xp: 90, meat: 0,
                aggressive: true, aggroRange: 180, attackRange: 42, attackCd: 1400, leash: 380, radius: 17 },
  goblinElite: { name: 'Элитный гоблин', level: 10, hp: 380, atk: 32, def: 16, speed: 90, xp: 110, meat: 0,
                aggressive: true, aggroRange: 200, attackRange: 42, attackCd: 1250, leash: 400, radius: 17 },
  goblinKing:  { name: 'Король гоблинов', level: 11, hp: 3200, atk: 38, def: 16, speed: 80, xp: 800, meat: 0,
                aggressive: true, aggroRange: 260, attackRange: 50, attackCd: 1600, leash: 900, radius: 26,
                boss: { flag: 'boss_goblinKing', trophy: 'goblinCrown',
                        slam: { every: 7000, windup: 1400, radius: 70, mult: 2.2 },
                        aoe: { every: 13000, windup: 1800, radius: 130, mult: 1.5 },
                        summon: { every: 18000, kind: 'caveGoblin', count: 2, max: 3 },
                        enrage: { at: 0.3, speed: 1.3, cd: 0.7 } } },

  // ---- заброшенный лагерь гоблинов (10-12) ----
  goblinWarrior: { name: 'Гоблин-воин', level: 10, hp: 400, atk: 34, def: 16, speed: 85, xp: 120, meat: 0,
                aggressive: true, aggroRange: 190, attackRange: 42, attackCd: 1300, leash: 400, radius: 17 },
  campArcher:  { name: 'Гоблин-стрелок', level: 11, hp: 300, atk: 36, def: 10, speed: 75, xp: 130, meat: 0,
                aggressive: true, aggroRange: 240, attackRange: 220, attackCd: 2000, leash: 420, radius: 15, ranged: true },
  campGuard:   { name: 'Гоблин-часовой', level: 12, hp: 560, atk: 42, def: 22, speed: 80, xp: 160, meat: 0,
                aggressive: true, aggroRange: 190, attackRange: 44, attackCd: 1400, leash: 400, radius: 18 },

  // ---- тёмный лес (12-14) ----
  wolf:        { name: 'Волк', level: 12, hp: 420, atk: 40, def: 14, speed: 120, xp: 140, meat: 2,
                aggressive: true, aggroRange: 200, attackRange: 36, attackCd: 1300, leash: 460, radius: 16, pack: true },
  direWolf:    { name: 'Матёрый волк', level: 13, hp: 600, atk: 48, def: 18, speed: 120, xp: 180, meat: 3,
                aggressive: true, aggroRange: 210, attackRange: 38, attackCd: 1300, leash: 460, radius: 18, pack: true },
  spider:      { name: 'Гигантский паук', level: 13, hp: 520, atk: 44, def: 16, speed: 90, xp: 170, meat: 0,
                aggressive: true, aggroRange: 180, attackRange: 40, attackCd: 1500, leash: 400, radius: 18,
                slow: { ms: 2500, mult: 0.55 } },
  spiderling:  { name: 'Паучонок', level: 12, hp: 160, atk: 30, def: 8, speed: 110, xp: 40, meat: 0,
                aggressive: true, aggroRange: 200, attackRange: 30, attackCd: 1200, leash: 500, radius: 11 },
  spiderQueen: { name: 'Королева пауков', level: 15, hp: 5200, atk: 52, def: 22, speed: 85, xp: 1500, meat: 0,
                aggressive: true, aggroRange: 260, attackRange: 50, attackCd: 1600, leash: 900, radius: 28,
                slow: { ms: 3000, mult: 0.5 },
                boss: { flag: 'boss_spiderQueen', trophy: 'queenFang',
                        slam: { every: 9000, windup: 1500, radius: 80, mult: 1.6 },
                        summon: { every: 16000, kind: 'spiderling', count: 3, max: 5 },
                        shield: { every: 15000, ms: 7000, melee: 0.25 },
                        enrage: { at: 0.3, speed: 1.25, cd: 0.75 } } },

  // ---- старое кладбище и склепы (14-16) ----
  skeleton:    { name: 'Скелет', level: 14, hp: 600, atk: 50, def: 22, speed: 80, xp: 200, meat: 0,
                aggressive: true, aggroRange: 190, attackRange: 40, attackCd: 1400, leash: 420, radius: 15,
                resist: { fire: 0.6 } },
  skeletonWarrior: { name: 'Скелет-воин', level: 15, hp: 800, atk: 58, def: 28, speed: 80, xp: 240, meat: 0,
                aggressive: true, aggroRange: 190, attackRange: 44, attackCd: 1400, leash: 420, radius: 17,
                resist: { fire: 0.6 } },
  ghost:       { name: 'Призрак', level: 15, hp: 560, atk: 54, def: 10, speed: 70, xp: 230, meat: 0,
                aggressive: true, aggroRange: 200, attackRange: 40, attackCd: 1500, leash: 420, radius: 15,
                resist: { melee: 0.5 } },
  risenKnight: { name: 'Восставший рыцарь', level: 17, hp: 8000, atk: 64, def: 30, speed: 80, xp: 2500, meat: 0,
                aggressive: true, aggroRange: 260, attackRange: 52, attackCd: 1600, leash: 900, radius: 26,
                resist: { fire: 0.75 },
                boss: { flag: 'boss_risenKnight', trophy: 'knightHelm',
                        slam: { every: 7000, windup: 1400, radius: 70, mult: 2.2 },
                        aoe: { every: 12000, windup: 1800, radius: 140, mult: 1.6 },
                        summon: { every: 20000, kind: 'skeleton', count: 2, max: 3 },
                        enrage: { at: 0.3, speed: 1.3, cd: 0.7 } } },

  // ---- храм (16-18) и катакомбы (18-20) ----
  stoneGuard:  { name: 'Каменный страж', level: 17, hp: 1100, atk: 60, def: 40, speed: 55, xp: 280, meat: 0,
                aggressive: true, aggroRange: 170, attackRange: 46, attackCd: 1700, leash: 380, radius: 20,
                resist: { melee: 0.5 } },
  cryptKnight: { name: 'Рыцарь-мертвец', level: 18, hp: 1000, atk: 70, def: 34, speed: 80, xp: 300, meat: 0,
                aggressive: true, aggroRange: 190, attackRange: 44, attackCd: 1400, leash: 420, radius: 17,
                resist: { fire: 0.6 } },
  imp:         { name: 'Бесёнок', level: 18, hp: 500, atk: 60, def: 16, speed: 125, xp: 220, meat: 0,
                aggressive: true, aggroRange: 210, attackRange: 34, attackCd: 1100, leash: 460, radius: 13, pack: true },
  fireSpirit:  { name: 'Огненный дух', level: 19, hp: 700, atk: 72, def: 18, speed: 85, xp: 320, meat: 0,
                aggressive: true, aggroRange: 230, attackRange: 200, attackCd: 2000, leash: 420, radius: 15, ranged: true,
                resist: { fire: 0.3 } },
  demon:       { name: 'Демон', level: 20, hp: 1400, atk: 84, def: 36, speed: 90, xp: 420, meat: 0,
                aggressive: true, aggroRange: 200, attackRange: 46, attackCd: 1400, leash: 440, radius: 20 },
  forgeGuardian: { name: 'Страж адской кузницы', level: 21, hp: 15000, atk: 90, def: 40, speed: 75, xp: 4000, meat: 0,
                aggressive: true, aggroRange: 280, attackRange: 56, attackCd: 1700, leash: 900, radius: 30,
                boss: { flag: 'boss_forgeGuardian', trophy: 'forgeHammer', unlocks: 'unlock_citadel',
                        slam: { every: 7000, windup: 1400, radius: 80, mult: 2.2 },
                        aoe: { every: 11000, windup: 1800, radius: 150, mult: 1.6 },
                        summon: { every: 18000, kind: 'fireSpirit', count: 2, max: 3 },
                        enrage: { at: 0.3, speed: 1.3, cd: 0.7 } } },

  // ---- Цитадель (20+): финальный босс, открывается победой над Стражем адской кузницы ----
  ashLord:     { name: 'Повелитель пепла', level: 22, hp: 20000, atk: 100, def: 44, speed: 80, xp: 6000, meat: 0,
                aggressive: true, aggroRange: 300, attackRange: 58, attackCd: 1600, leash: 1200, radius: 32,
                resist: { fire: 0.8 },
                boss: { flag: 'boss_ashLord', trophy: 'ashCrown',
                        slam: { every: 6500, windup: 1300, radius: 84, mult: 2.3 },
                        aoe: { every: 10000, windup: 1700, radius: 160, mult: 1.7 },
                        summon: { every: 16000, kind: 'demon', count: 2, max: 3 },
                        enrage: { at: 0.3, speed: 1.35, cd: 0.65 } } },
};

/** Памятные трофеи: появляются в доме, характеристик не дают. */
export const TROPHIES: Record<string, { name: string; icon: string }> = {
  crabShell:   { name: 'Панцирь большого краба', icon: '🦀' },
  caveRatTail: { name: 'Хвост пещерной крысы', icon: '🪢' },
  goblinCrown: { name: 'Корона Короля гоблинов', icon: '👑' },
  queenFang:   { name: 'Жвало Королевы пауков', icon: '🕷️' },
  knightHelm:  { name: 'Шлем Восставшего рыцаря', icon: '🪖' },
  forgeHammer: { name: 'Молот стража адской кузницы', icon: '🔨' },
  ashCrown:    { name: 'Пепельная корона Повелителя', icon: '🔥' },
};

export const RECONNECT_GRACE_MS = 60_000;
export const TICK_MS = 50;
export const SNAPSHOT_MS = 100;
