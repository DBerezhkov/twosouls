// Весь баланс игры в одном месте. Числа стартовые, для тестов.

export const TILE = 32;

/** Тестовый режим: новую игру можно начать одному. Перед игрой вдвоём поставить false. */
export const SOLO_START = true;

export const XP_TABLE = [100, 200, 400, 800, 1200, 1700, 2300, 3000, 3800];

/** Опыт до следующего уровня. После таблицы растёт на 900 за уровень. */
export function xpToNext(level: number): number {
  if (level - 1 < XP_TABLE.length) return XP_TABLE[level - 1];
  return XP_TABLE[XP_TABLE.length - 1] + (level - XP_TABLE.length) * 900;
}

/** Множитель опыта от разницы (уровень монстра - уровень игрока). */
export function xpLevelFactor(diff: number): number {
  if (diff > 0) return 1.25;
  if (diff === 0) return 1;
  if (diff === -1) return 0.75;
  if (diff === -2) return 0.4;
  if (diff === -3) return 0.1;
  return 0;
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

export type ItemId = 'meat_raw' | 'meat_cooked' | 'fish_perch' | 'fish_crucian' | 'fish_pike';
export const ITEMS: Record<ItemId, { name: string; icon: string }> = {
  meat_raw:     { name: 'Сырое мясо',   icon: '🥩' },
  meat_cooked:  { name: 'Жареное мясо', icon: '🍖' },
  fish_perch:   { name: 'Окунь',        icon: '🐟' },
  fish_crucian: { name: 'Карась',       icon: '🐠' },
  fish_pike:    { name: 'Щука',         icon: '🐡' },
};

export const MEAT_HEAL_PCT = 0.25;
export const MEAT_COOLDOWN = 5000;

export const REVIVE_HP_PCT = 0.3;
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

export type MonsterKind = 'rat' | 'deer' | 'slime' | 'crab' | 'goblin';
export interface MonsterDef {
  name: string; level: number; hp: number; atk: number; def: number;
  speed: number; xp: number; meat: number;
  aggressive: boolean; aggroRange: number; attackRange: number; attackCd: number;
  leash: number; radius: number;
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
};

export const RECONNECT_GRACE_MS = 60_000;
export const TICK_MS = 50;
export const SNAPSHOT_MS = 100;
