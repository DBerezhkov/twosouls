// Общие типы сохранения и сетевого протокола.
import type { ClassId, CropId, Gender, ItemId, MonsterKind, SlotId } from './config.ts';
import type { LocId } from './content.ts';

export type Inventory = Partial<Record<ItemId, number>>;

export interface EquipItem { slot: SlotId; tier: number; equipped: boolean }

export interface PlayerSave {
  slot: number;
  name: string;
  cls: ClassId;
  gender: Gender;
  level: number;
  xp: number;
  hp: number;
  /** Тестовый герой: постоянный максимум здоровья вместо расчёта по классу и уровню. */
  maxHp?: number;
  inventory: Inventory;
  equipment: EquipItem[];
}

export interface QuestState { id: string; step: number; counter: number }

/** Общий журнал приключений: история пары, не соревнование. */
export interface WorldStats {
  startedAt: number;
  kills: number;
  fish: number;
  veggies: number;
  bosses: number;
  rescued: number;
  cooked: number;
}

/** Текущая версия формата сохранения. Старые сохранения поднимаются migrateSave (server/src/migrate.ts). */
export const SAVE_VERSION = 5;

/** Грядка огорода: что растёт, сколько стадий набрано, полита ли сегодня. Пустая грядка в garden отсутствует. */
export interface GardenBed { crop: CropId; stage: number; watered: boolean }

export interface WorldSave {
  version?: number;
  stats?: WorldStats;
  trophies?: string[];
  /** Живые монстры по локациям на момент сохранения: без сна они не возрождаются, даже после перезахода. */
  mobs?: Partial<Record<LocId, { k: MonsterKind; x: number; y: number }[]>>;
  /** Огород: id грядки -> посадка. */
  garden?: Record<string, GardenBed>;
  day: number;
  flags: Record<string, boolean>;
  quest: QuestState | null;
  questsDone: string[];
  objState: Record<string, string>;
  sharedChest: Inventory;
  players: PlayerSave[];
  savedAt: number;
}

export interface Member { token: string; slot: number; name: string; cls?: ClassId; gender?: Gender; ready: boolean;
  hidden?: boolean } // hidden: игрок убрал мир из своего списка (крестик в меню), у напарника он остаётся

export interface ChatMsg { slot: number; name: string; text: string; at: number }

export interface WorldMeta {
  id: string;
  code: string;
  createdAt: number;
  members: Member[];
  started: boolean;
  chat: ChatMsg[];
}

export interface WorldFile { meta: WorldMeta; save: WorldSave | null }

// ---- то, что видит клиент ----

export type Pose = 'idle' | 'sit' | 'sleep' | 'downed' | 'fish';

export interface PlayerPub {
  slot: number;
  name: string;
  cls: ClassId;
  gender: Gender;
  level: number;
  hp: number;
  maxHp: number;
  xp: number;
  xpNext: number;
  loc: LocId;
  x: number; y: number;
  dir: number; // 0 вниз, 1 влево, 2 вправо, 3 вверх
  moving: boolean;
  pose: Pose;
  status: 'online' | 'reconnecting' | 'offline';
  equip: Partial<Record<SlotId, number>>; // слот -> ступень (если надето)
  fishPhase?: 'wait' | 'idle';
  fishSpot?: string;
  sleepReady: boolean;
  /** Напарник поднимает этого героя: время окончания (серверное). */
  reviveAt?: number;
}

export interface MonsterPub {
  id: string; kind: MonsterKind; x: number; y: number; hp: number; maxHp: number;
  dir: number; moving: boolean; dead: boolean; stunned: boolean; level: number;
  /** Босс под паутинным щитом: оружие почти не берёт, огонь сжигает. */
  shielded?: boolean;
}

export interface WorldPub {
  day: number;
  flags: Record<string, boolean>;
  quest: QuestState | null;
  questTotal: number; // для счётчиков
  questsDone: string[];
  objState: Record<string, string>;
  monstersLeft: Partial<Record<LocId, number>>;
  stats: WorldStats;
  trophies: string[];
  garden: Record<string, GardenBed>;
  /** Сервер запущен в режиме разработчика (DEV_MODE=1): клиент показывает панель отладки. */
  dev?: boolean;
  /** Тестовый режим сервера: все места открыты на карте мира. */
  test?: boolean;
}

export interface MePriv {
  slot: number;
  inventory: Inventory;
  equipment: EquipItem[];
  atk: number;
  def: number;
  cooldowns: Record<string, number>; // время готовности (серверное now + мс)
  serverNow: number;
  /** Замедление паутиной: до какого серверного времени и во сколько раз медленнее. */
  slow?: { until: number; mult: number };
}

export interface Snapshot {
  t: number;
  players: PlayerPub[]; // оба игрока, даже на других локациях (для портретов)
  monsters: MonsterPub[]; // только на моей локации
}

export type Fx =
  | { type: 'hit'; target: string; amount: number; crit?: boolean; from?: string; kind: 'melee' | 'fireball' | 'bash' | 'monster' }
  | { type: 'heal'; target: string; amount: number; from: string }
  | { type: 'kill'; target: string }
  | { type: 'levelup'; slot: number; level: number }
  | { type: 'xp'; slot: number; amount: number }
  | { type: 'loot'; slot: number; text: string }
  | { type: 'campfireLit' }
  | { type: 'repair'; id: string }
  | { type: 'collect'; id: string; by: number }
  | { type: 'catch'; slot: number; item: string; name: string }
  | { type: 'miss'; slot: number }
  | { type: 'eat'; slot: number }
  | { type: 'revive'; slot: number }
  | { type: 'cook'; slot: number; n: number }
  /** Предупреждение об опасном ударе: круг радиуса r в точке x,y, удар через ms. */
  | { type: 'telegraph'; x: number; y: number; r: number; ms: number }
  | { type: 'slam'; x: number; y: number; r: number }
  | { type: 'proj'; from: string; target: string; kind: 'arrow' }
  | { type: 'summon'; target: string }
  | { type: 'enrage'; target: string }
  | { type: 'trophy'; id: string }
  | { type: 'upgrade'; slot: number; item: string; tier: number }
  | { type: 'give'; from: number; to: number; text: string }
  | { type: 'reviveStart'; slot: number; by: number; ms: number }
  | { type: 'reviveCancel'; slot: number }
  | { type: 'slowed'; slot: number; ms: number }
  | { type: 'shield'; target: string; on: boolean }
  | { type: 'garden'; id: string; what: 'plant' | 'water' | 'harvest'; text?: string }
  /** Загадка храма: сработал механизм (id объекта) или загадка сброшена. */
  | { type: 'puzzle'; id: string; what: 'ok' | 'solved' | 'reset' };

/** id цели в эффектах: 'p0' / 'p1' для игроков, иначе id монстра. */
export const pid = (slot: number) => `p${slot}`;
