// Общие типы сохранения и сетевого протокола.
import type { ClassId, Gender, ItemId, MonsterKind, SlotId } from './config.ts';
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
  inventory: Inventory;
  equipment: EquipItem[];
}

export interface QuestState { id: string; step: number; counter: number }

export interface WorldSave {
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
}

export interface MonsterPub {
  id: string; kind: MonsterKind; x: number; y: number; hp: number; maxHp: number;
  dir: number; moving: boolean; dead: boolean; stunned: boolean; level: number;
}

export interface WorldPub {
  day: number;
  flags: Record<string, boolean>;
  quest: QuestState | null;
  questTotal: number; // для счётчиков
  questsDone: string[];
  objState: Record<string, string>;
  monstersLeft: Partial<Record<LocId, number>>;
}

export interface MePriv {
  slot: number;
  inventory: Inventory;
  equipment: EquipItem[];
  atk: number;
  def: number;
  cooldowns: Record<string, number>; // время готовности (серверное now + мс)
  serverNow: number;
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
  | { type: 'cook'; slot: number; n: number };

/** id цели в эффектах: 'p0' / 'p1' для игроков, иначе id монстра. */
export const pid = (slot: number) => `p${slot}`;
