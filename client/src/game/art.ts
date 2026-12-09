// Временная графика, нарисованная кодом. Заменяется на спрайты без изменения логики:
// сцена знает только функции drawCharacter / drawMonster / drawObject.
import type { ClassId, Gender, MonsterKind, SlotId } from '../../../shared/config.ts';
import type { Pose } from '../../../shared/types.ts';
import { hash, type Painter } from './painter.ts';

export interface CharLook {
  cls: ClassId;
  gender: Gender;
  equip: Partial<Record<SlotId, number>>;
}

export interface CharAnim {
  dir: number; // 0 вниз, 1 влево, 2 вправо, 3 вверх
  t: number; // время, сек
  moving: boolean;
  pose: Pose;
  attack: number; // 0..1 фаза удара, -1 нет
}

const SKIN = 0xf2c9a0, SKIN_D = 0xd9a77f;
const HAIR: Record<string, number> = { knight_m: 0x5a3a1e, knight_f: 0x9a3b1e, mage_m: 0x2b2522, mage_f: 0xe6cf7a };
const LINEN = 0xdccca4, LINEN_D = 0xb9a77f, PANTS = 0x6f5a43, BOOTS = 0x4a3324, BELT = 0x5b3a1f;
const STEEL = 0xb5bec8, STEEL_D = 0x7e8893, STEEL_L = 0xe3e9ee;
const ROBE = 0x3f4aa8, ROBE_D = 0x2c3478, GOLD = 0xe0b84a;
const WOOD = 0x8a5a2b, WOOD_D = 0x5e3b1a;

/** Персонаж. Точка (0,0) - под ногами. Влево рисуется зеркально снаружи (scaleX=-1). */
export function drawCharacter(p: Painter, look: CharLook, a: CharAnim) {
  const side = a.dir === 1 || a.dir === 2;
  const back = a.dir === 3;
  const sit = a.pose === 'sit';
  const fish = a.pose === 'fish';
  const walk = a.moving && a.pose === 'idle';
  const ph = a.t * 10;
  const bob = walk ? Math.abs(Math.sin(ph)) * 1.5 : Math.sin(a.t * 2.2) * 0.4;
  const legA = walk ? Math.sin(ph) * 3 : 0;
  const by = -bob + (sit ? 7 : 0); // смещение тела
  const hair = HAIR[`${look.cls}_${look.gender}`];
  const armor = look.equip.armor !== undefined;
  const robe = look.equip.robe !== undefined;
  const hasSword = look.equip.sword !== undefined;
  const hasShield = look.equip.shield !== undefined;
  const hasStaff = look.equip.staff !== undefined;
  const female = look.gender === 'f';

  p.ellipse(0, 0, 24, 8, 0x000000, 0.28);

  // щит за спиной, если смотрим вверх
  if (hasShield && back) drawShield(p, 7, -18 + by, true);
  if (hasStaff && back) drawStaff(p, 8, by, a, true);

  // ноги
  if (sit) {
    p.rect(-6, -4, 5, 4, PANTS); p.rect(1, -4, 5, 4, PANTS);
    p.rect(-7, -2, 5, 3, BOOTS); p.rect(2, -2, 5, 3, BOOTS);
  } else if (!robe) {
    const lc = armor ? STEEL_D : PANTS;
    if (side) {
      p.rect(-3 + legA, -11, 4, 10, lc); p.rect(-1 - legA, -11, 4, 10, lc);
      p.rect(-3 + legA, -3, 6, 3, BOOTS); p.rect(-1 - legA, -3, 6, 3, BOOTS);
    } else {
      p.rect(-6, -11 + (legA > 0 ? -legA * 0.5 : 0), 5, 10, lc); p.rect(1, -11 + (legA < 0 ? legA * 0.5 : 0), 5, 10, lc);
      p.rect(-6, -3, 5, 3, BOOTS); p.rect(1, -3, 5, 3, BOOTS);
    }
  }

  // туловище
  if (robe) {
    const sw = walk ? Math.sin(ph) * 1.5 : 0;
    p.poly([-7, -25 + by, 7, -25 + by, 10 + sw, -1, -10 + sw, -1], ROBE);
    p.poly([-2, -25 + by, 2, -25 + by, 3 + sw, -1, -3 + sw, -1], ROBE_D);
    p.rect(-10 + sw, -3, 20, 2, GOLD);
    p.rect(-7, -15 + by, 14, 2, GOLD);
    if (!side) { p.rect(-3, -1, 3, 2, BOOTS); p.rect(1, -1, 3, 2, BOOTS); }
  } else {
    p.rect(-7, -25 + by, 14, 15, armor ? STEEL : LINEN);
    if (armor) {
      p.rect(-7, -25 + by, 14, 3, STEEL_L);
      p.rect(-1, -22 + by, 2, 10, STEEL_D);
      p.circle(-7, -23 + by, 3.5, STEEL_D); p.circle(7, -23 + by, 3.5, STEEL_D);
    } else {
      p.rect(-7, -25 + by, 14, 2, LINEN_D);
      if (!back && !side) p.poly([-2, -25 + by, 2, -25 + by, 0, -21 + by], SKIN_D);
    }
    p.rect(-7, -13 + by, 14, 3, BELT);
    p.rect(-1, -13 + by, 3, 3, GOLD);
  }

  // руки
  const armSwing = walk ? Math.sin(ph) * 3 : 0;
  const sleeve = robe ? ROBE : armor ? STEEL : LINEN;
  let handRX = 9, handRY = -13 + by + armSwing;
  let handLX = -9, handLY = -13 + by - armSwing;
  if (side) { handRX = 2 + armSwing; handRY = -13 + by; handLX = -2 - armSwing; handLY = -13 + by; }
  if (a.attack >= 0 && hasSword) { // замах мечом
    const k = Math.sin(a.attack * Math.PI);
    handRY -= k * 6; handRX += side ? k * 6 : 0;
  }
  if (fish) { handRX = 6; handRY = -17 + by; }
  if (!side) {
    p.rect(-11, -24 + by, 4, 10 - armSwing * 0.3, sleeve);
    p.rect(7, -24 + by, 4, 10 + armSwing * 0.3, sleeve);
  } else {
    p.rect(-2 + armSwing * 0.5, -24 + by, 4, 10, sleeve);
  }
  p.circle(handLX, handLY, 2.3, SKIN);
  p.circle(handRX, handRY, 2.3, SKIN);

  // голова
  const hy = -32 + by;
  if (!back) {
    p.circle(0, hy, 7, SKIN);
    // волосы
    if (side) {
      p.ellipse(-2, hy - 3, 14, 9, hair);
      p.rect(-7, hy - 3, 5, 8, hair);
      if (female) { p.rect(-8, hy, 4, 12, hair); }
      p.rect(3, hy - 1, 2, 2, 0x2a1a10);
    } else {
      p.ellipse(0, hy - 4, 15, 8, hair);
      p.rect(-7, hy - 4, 3, 6, hair); p.rect(4, hy - 4, 3, 6, hair);
      if (female) { p.rect(-8, hy - 3, 3, 13, hair); p.rect(5, hy - 3, 3, 13, hair); }
      p.rect(-3, hy, 2, 2, 0x2a1a10); p.rect(2, hy, 2, 2, 0x2a1a10);
      p.rect(-1, hy + 3, 3, 1, 0xc07a6a);
    }
  } else {
    p.circle(0, hy, 7, hair);
    if (female) { p.rect(-5, hy, 10, 11, hair); p.ellipse(0, hy + 11, 8, 5, hair); }
  }

  // оружие спереди
  if (hasSword) drawSword(p, handRX, handRY, a, side, look.equip.sword!);
  if (hasShield && !back) drawShield(p, side ? 4 : -10, -18 + by, false, side);
  if (hasStaff && !back) drawStaff(p, side ? handRX + 2 : 10, by, a, false);
  if (fish) {
    p.line(handRX, handRY, handRX + 24, handRY - 22, 1.5, WOOD);
    p.line(handRX + 24, handRY - 22, handRX + 34, handRY + 10, 0.7, 0xeeeeee, 0.8);
  }
}

function drawSword(p: Painter, hx: number, hy: number, a: CharAnim, side: boolean, tier: number) {
  let ang = side ? -0.9 : -1.3;
  if (a.attack >= 0) ang = -2.2 + a.attack * 2.6;
  if (a.pose === 'sit') ang = 0.2;
  const len = 15;
  const tx = hx + Math.cos(ang) * len, ty = hy + Math.sin(ang) * len;
  p.line(hx, hy, tx, ty, 3, tier >= 2 ? 0xffffff : STEEL_L);
  p.line(hx - Math.sin(ang) * 3, hy + Math.cos(ang) * 3, hx + Math.sin(ang) * 3, hy - Math.cos(ang) * 3, 2, WOOD_D);
  if (tier >= 2) p.circle(tx, ty, 3, 0xffffff, 0.6);
}

function drawShield(p: Painter, x: number, y: number, back: boolean, side = false) {
  const w = side ? 7 : 12;
  p.poly([x - w / 2, y - 7, x + w / 2, y - 7, x + w / 2, y + 2, x, y + 8, x - w / 2, y + 2], back ? WOOD_D : WOOD);
  p.rect(x - w / 2, y - 7, w, 2, STEEL);
  if (!back) { p.rect(x - 1, y - 5, 2, 11, STEEL_D); p.circle(x, y - 1, 2, GOLD); }
}

function drawStaff(p: Painter, x: number, by: number, a: CharAnim, back: boolean) {
  const lift = a.attack >= 0 ? Math.sin(a.attack * Math.PI) * 5 : 0;
  p.line(x, -2 + by - lift, x, -40 + by - lift, 2.5, back ? WOOD_D : WOOD);
  p.circle(x, -42 + by - lift, 4, 0x6fd3ff, 0.9);
  p.circle(x, -42 + by - lift, 7, 0x6fd3ff, 0.25 + (a.attack >= 0 ? 0.3 : 0));
}

/** Монстры. Точка (0,0) - под ногами. Смотрят вправо, влево - зеркально. */
export function drawMonster(p: Painter, kind: MonsterKind, t: number, moving: boolean, dead: boolean) {
  const ph = t * 12;
  if (dead) { drawDead(p, kind); return; }
  switch (kind) {
    case 'rat': {
      const b = moving ? Math.abs(Math.sin(ph)) * 2 : 0;
      p.ellipse(0, 0, 22, 6, 0x000000, 0.25);
      p.line(-9, -5, -17, -3 + Math.sin(ph) * 2, 2, 0xd99a9a);
      p.ellipse(-1, -6 - b, 20, 11, 0x7d7470);
      p.ellipse(-1, -8 - b, 14, 6, 0x958b86);
      p.circle(9, -7 - b, 5, 0x857b77);
      p.circle(7, -12 - b, 2.5, 0xd99a9a);
      p.circle(12, -6 - b, 1.5, 0xff3030);
      p.circle(14, -6 - b, 1.2, 0x332222);
      if (moving) { p.rect(-6, -2, 2, 2, 0x5b5350); p.rect(4, -2, 2, 2, 0x5b5350); }
      break;
    }
    case 'deer': {
      const l = moving ? Math.sin(ph * 0.8) * 4 : 0;
      p.ellipse(0, 0, 30, 8, 0x000000, 0.25);
      for (const [x, s] of [[-8, 1], [-5, -1], [6, 1], [9, -1]]) p.line(x, -10, x + l * s, 0, 2.5, 0x6e4a26);
      p.ellipse(0, -14, 26, 12, 0xa8733c);
      p.ellipse(0, -11, 18, 5, 0xe0c6a0);
      p.rect(-14, -18, 4, 4, 0xffffff);
      p.poly([8, -18, 13, -28, 17, -26, 13, -14], 0xa8733c);
      p.ellipse(17, -29, 10, 7, 0xa8733c);
      p.circle(21, -28, 1.5, 0x221510);
      p.circle(18, -30, 1.4, 0x221510);
      p.line(15, -32, 12, -40, 1.5, 0xd8c8a0); p.line(13, -37, 9, -40, 1.5, 0xd8c8a0);
      p.line(17, -32, 19, -41, 1.5, 0xd8c8a0); p.line(18, -38, 22, -41, 1.5, 0xd8c8a0);
      break;
    }
    case 'toad': {
      const hop = moving ? Math.abs(Math.sin(ph * 0.6)) * 5 : 0;
      p.ellipse(0, 0, 24, 7, 0x000000, 0.25);
      p.ellipse(0, -8 - hop, 24, 15, 0x4f8a2e);
      p.ellipse(1, -6 - hop, 16, 8, 0xb9c96a);
      p.circle(5, -15 - hop, 4.5, 0x4f8a2e); p.circle(-3, -15 - hop, 4.5, 0x4f8a2e);
      p.circle(6, -16 - hop, 2.6, 0xffe14a); p.circle(-2, -16 - hop, 2.6, 0xffe14a);
      p.rect(6, -17 - hop, 1.5, 3, 0x111111); p.rect(-2, -17 - hop, 1.5, 3, 0x111111);
      p.circle(-6, -11 - hop, 1.5, 0x2f5a1a); p.circle(-9, -7 - hop, 1.5, 0x2f5a1a);
      p.rect(2, -5 - hop, 8, 1.5, 0x2f3a1a);
      break;
    }
    case 'slime': {
      const sq = Math.sin(t * (moving ? 8 : 3)) * 2;
      p.ellipse(0, 0, 26, 7, 0x000000, 0.2);
      p.ellipse(0, -9, 26 + sq, 18 - sq, 0x3fa7d6, 0.85);
      p.ellipse(0, -6, 20 + sq, 8, 0x2a7fb0, 0.6);
      p.ellipse(-5, -14, 7, 4, 0xffffff, 0.6);
      p.circle(4, -11, 2, 0x0b2a40); p.circle(9, -11, 2, 0x0b2a40);
      break;
    }
  }
}

function drawDead(p: Painter, kind: MonsterKind) {
  const c = { rat: 0x6d6460, deer: 0x8a5e32, toad: 0x3f6a26, slime: 0x2f7fa6 }[kind];
  p.ellipse(0, -3, kind === 'deer' ? 30 : 22, 8, c, 0.8);
  p.line(-4, -6, 2, -2, 1.5, 0x222222); p.line(2, -6, -4, -2, 1.5, 0x222222);
}

export function drawFisherman(p: Painter, t: number) {
  p.ellipse(0, 0, 24, 8, 0x000000, 0.28);
  p.rect(-6, -11, 5, 10, 0x4b5a6a); p.rect(1, -11, 5, 10, 0x4b5a6a);
  p.rect(-6, -3, 5, 3, 0x3a2a1a); p.rect(1, -3, 5, 3, 0x3a2a1a);
  p.rect(-8, -25, 16, 15, 0x7a8f5a);
  p.rect(-8, -14, 16, 2, 0x5a3a1f);
  p.rect(-11, -24, 4, 11, 0x7a8f5a); p.rect(7, -24, 4, 11, 0x7a8f5a);
  p.circle(-9, -13, 2.3, SKIN); p.circle(9, -13, 2.3, SKIN);
  const hy = -32 + Math.sin(t * 1.5) * 0.4;
  p.circle(0, hy, 7, SKIN);
  p.ellipse(0, hy + 4, 12, 8, 0xdddddd);
  p.rect(-3, hy - 1, 2, 2, 0x222222); p.rect(2, hy - 1, 2, 2, 0x222222);
  p.ellipse(0, hy - 5, 22, 5, 0xc9a55a);
  p.ellipse(0, hy - 8, 12, 7, 0xc9a55a);
  p.line(10, -12, 22, -46, 1.5, WOOD);
}

// ---------- статичные объекты (рисуются один раз в текстуру) ----------

export type ObjArt =
  | 'tree' | 'tree2' | 'rock' | 'bush' | 'sign' | 'campfire' | 'trash0' | 'trash1' | 'trash2'
  | 'material0' | 'material1' | 'material2' | 'gateBroken' | 'gateFixed' | 'bed0' | 'bed1'
  | 'chestKnight' | 'chestMage' | 'chestOpen' | 'sharedChest' | 'table' | 'plant' | 'houseBroken' | 'houseFixed' | 'hut'
  | 'fenceH' | 'fenceV' | 'fenceHBroken' | 'fenceVBroken';

/** Размер текстуры и точка привязки (низ по центру = основание объекта). */
export const OBJ_SIZE: Record<ObjArt, [number, number]> = {
  tree: [64, 84], tree2: [60, 76], rock: [36, 28], bush: [36, 28], sign: [30, 36], campfire: [40, 30],
  trash0: [30, 20], trash1: [30, 24], trash2: [30, 20], material0: [34, 20], material1: [36, 22], material2: [30, 22],
  gateBroken: [36, 30], gateFixed: [36, 30], bed0: [32, 58], bed1: [32, 58], chestKnight: [30, 26], chestMage: [30, 26],
  chestOpen: [30, 30], sharedChest: [36, 28], table: [66, 36], plant: [24, 34], houseBroken: [232, 190], houseFixed: [232, 200],
  hut: [136, 150], fenceH: [32, 26], fenceV: [12, 34], fenceHBroken: [32, 26], fenceVBroken: [12, 34],
};

export function drawObject(p: Painter, art: ObjArt) {
  const [w, h] = OBJ_SIZE[art];
  const cx = w / 2, by = h; // основание
  switch (art) {
    case 'tree':
    case 'tree2': {
      const s = art === 'tree' ? 1 : 0.9;
      p.ellipse(cx, by - 4, 40 * s, 12, 0x000000, 0.25);
      p.rect(cx - 5, by - 26 * s, 10, 24 * s, 0x6b4423);
      p.rect(cx - 5, by - 26 * s, 3, 24 * s, 0x553418);
      const g1 = art === 'tree' ? 0x2f6b2a : 0x3c7a30, g2 = art === 'tree' ? 0x3f8a35 : 0x4f9a3c, g3 = 0x6cb24f;
      p.circle(cx - 14 * s, by - 38 * s, 16 * s, g1); p.circle(cx + 14 * s, by - 38 * s, 16 * s, g1);
      p.circle(cx, by - 52 * s, 20 * s, g1);
      p.circle(cx - 8 * s, by - 44 * s, 15 * s, g2); p.circle(cx + 9 * s, by - 50 * s, 14 * s, g2);
      p.circle(cx - 6 * s, by - 58 * s, 7 * s, g3, 0.8); p.circle(cx + 12 * s, by - 44 * s, 5 * s, g3, 0.6);
      break;
    }
    case 'rock':
      p.ellipse(cx, by - 4, 34, 10, 0x000000, 0.22);
      p.ellipse(cx, by - 11, 32, 20, 0x8a8f94);
      p.ellipse(cx - 4, by - 15, 18, 10, 0xa9aeb2);
      p.ellipse(cx + 7, by - 8, 10, 6, 0x72777c);
      break;
    case 'bush':
      p.ellipse(cx, by - 4, 34, 10, 0x000000, 0.22);
      p.circle(cx - 8, by - 11, 10, 0x3a7d34); p.circle(cx + 8, by - 11, 10, 0x3a7d34); p.circle(cx, by - 17, 11, 0x4b9440);
      p.circle(cx - 5, by - 19, 3, 0xd04545); p.circle(cx + 6, by - 13, 3, 0xd04545); p.circle(cx + 1, by - 9, 2.5, 0xd04545);
      break;
    case 'sign':
      p.rect(cx - 2, by - 30, 4, 30, 0x6b4423);
      p.rect(cx - 14, by - 32, 28, 13, 0x9c6b3f);
      p.rect(cx - 14, by - 32, 28, 2, 0xb9844f);
      p.rect(cx - 10, by - 27, 18, 1.5, 0x4a2e15); p.rect(cx - 10, by - 23, 13, 1.5, 0x4a2e15);
      break;
    case 'campfire':
      for (let i = 0; i < 8; i++) {
        const an = (i / 8) * Math.PI * 2;
        p.ellipse(cx + Math.cos(an) * 14, by - 10 + Math.sin(an) * 6, 9, 6, i % 2 ? 0x7b7f84 : 0x95999e);
      }
      p.line(cx - 9, by - 8, cx + 9, by - 13, 4, 0x5e3b1a); p.line(cx - 9, by - 13, cx + 9, by - 8, 4, 0x6b4423);
      break;
    case 'trash0':
      p.ellipse(cx, by - 6, 26, 12, 0x6b5a3e); p.ellipse(cx - 4, by - 9, 12, 7, 0x8a7a5c);
      p.rect(cx + 2, by - 12, 7, 3, 0x9a8f7a); p.circle(cx + 7, by - 6, 3, 0x5a6a3a);
      break;
    case 'trash1':
      p.rect(cx - 9, by - 18, 18, 16, 0x7a5228); p.rect(cx - 9, by - 14, 18, 2, 0x444444); p.rect(cx - 9, by - 7, 18, 2, 0x444444);
      p.poly([cx - 9, by - 18, cx - 2, by - 22, cx + 3, by - 18], 0x7a5228);
      p.rect(cx + 6, by - 5, 8, 3, 0x6b4423);
      break;
    case 'trash2':
      p.ellipse(cx, by - 5, 26, 9, 0x8a6a2a); p.circle(cx - 6, by - 8, 4, 0xa47c30); p.circle(cx + 5, by - 8, 4, 0x7a5a1a);
      p.line(cx - 10, by - 4, cx + 10, by - 10, 2, 0xe8e0d0);
      break;
    case 'material0': // доски
      for (let i = 0; i < 3; i++) p.rect(cx - 15, by - 6 - i * 5, 30, 4, i % 2 ? 0xb07a45 : 0xc58b52);
      break;
    case 'material1': // брёвна
      p.rect(cx - 14, by - 10, 28, 9, 0x7a4c22); p.circle(cx + 14, by - 5.5, 4.5, 0xcf9d63);
      p.rect(cx - 10, by - 18, 24, 8, 0x8a5a2b); p.circle(cx + 14, by - 14, 4, 0xcf9d63);
      break;
    case 'material2': // камни
      p.ellipse(cx - 6, by - 6, 14, 10, 0x8a8f94); p.ellipse(cx + 6, by - 6, 13, 9, 0x9aa0a5); p.ellipse(cx, by - 13, 12, 9, 0xb0b5b9);
      break;
    case 'gateBroken':
      p.rect(cx - 15, by - 26, 4, 26, 0x6b4423); p.rect(cx + 11, by - 26, 4, 26, 0x6b4423);
      p.line(cx - 11, by - 18, cx + 4, by - 4, 3, 0x8a5a2b); p.rect(cx + 2, by - 5, 9, 3, 0x8a5a2b);
      break;
    case 'gateFixed':
      p.rect(cx - 15, by - 28, 4, 28, 0x6b4423); p.rect(cx + 11, by - 28, 4, 28, 0x6b4423);
      p.rect(cx - 11, by - 22, 22, 4, 0xa06a35); p.rect(cx - 11, by - 10, 22, 4, 0xa06a35);
      p.line(cx - 10, by - 8, cx + 10, by - 20, 3, 0x8a5a2b);
      p.circle(cx - 15 + 2, by - 29, 2.5, 0x8a5a2b); p.circle(cx + 13, by - 29, 2.5, 0x8a5a2b);
      break;
    case 'fenceH':
    case 'fenceHBroken': {
      const br = art === 'fenceHBroken';
      p.rect(2, by - 22, 4, 22, 0x6b4423); p.rect(w - 6, by - 22, 4, 22, 0x6b4423);
      p.rect(0, by - 18, w, 3, 0x9c6b3f);
      if (!br) p.rect(0, by - 9, w, 3, 0x9c6b3f); else p.line(6, by - 9, w - 8, by - 2, 3, 0x9c6b3f);
      break;
    }
    case 'fenceV':
    case 'fenceVBroken':
      p.rect(cx - 2, by - 30, 4, 30, 0x6b4423);
      if (art === 'fenceV') p.rect(cx - 1, 0, 2, by, 0x9c6b3f);
      break;
    case 'bed0':
    case 'bed1': {
      const bl = art === 'bed0' ? 0x3a6fb0 : 0xb04a5a;
      p.rect(1, 2, 30, by - 2, 0x6b4423);
      p.rect(3, 6, 26, by - 10, 0xeeeeee);
      p.rect(5, 8, 22, 10, 0xffffff); p.rect(5, 8, 22, 2, 0xdddddd);
      p.rect(3, 22, 26, by - 26, bl); p.rect(3, 22, 26, 3, 0xffffff, 0.3);
      break;
    }
    case 'chestKnight':
    case 'chestMage':
    case 'sharedChest': {
      const c = art === 'chestMage' ? 0x5a3a8a : 0x8a5a2b, cw = art === 'sharedChest' ? 34 : 28;
      p.ellipse(cx, by - 2, cw + 2, 6, 0x000000, 0.25);
      p.rect(cx - cw / 2, by - 20, cw, 18, c);
      p.rect(cx - cw / 2, by - 24, cw, 6, art === 'chestMage' ? 0x6f4aa8 : 0xa06a35);
      p.rect(cx - cw / 2 + 3, by - 24, 3, 22, 0x777777); p.rect(cx + cw / 2 - 6, by - 24, 3, 22, 0x777777);
      p.rect(cx - 2, by - 17, 4, 5, GOLD);
      if (art === 'chestKnight') p.line(cx - 6, by - 6, cx + 6, by - 6, 2, STEEL_L);
      if (art === 'chestMage') p.circle(cx, by - 8, 2, 0x6fd3ff);
      break;
    }
    case 'chestOpen':
      p.rect(cx - 14, by - 18, 28, 16, 0x6b4423);
      p.rect(cx - 14, by - 30, 28, 10, 0x8a5a2b);
      p.rect(cx - 12, by - 17, 24, 4, 0x2a1a10);
      break;
    case 'table':
      p.ellipse(cx, by - 3, 60, 8, 0x000000, 0.2);
      p.rect(4, by - 14, 4, 12, 0x5e3b1a); p.rect(w - 8, by - 14, 4, 12, 0x5e3b1a);
      p.rect(1, by - 28, w - 2, 16, 0x9c6b3f); p.rect(1, by - 28, w - 2, 3, 0xb9844f);
      p.circle(cx - 12, by - 22, 4, 0xeeeeee); p.rect(cx + 6, by - 26, 6, 8, 0xc9a55a);
      break;
    case 'plant':
      p.rect(cx - 7, by - 12, 14, 12, 0xa0522d); p.rect(cx - 8, by - 13, 16, 3, 0xb8653a);
      p.circle(cx - 4, by - 19, 6, 0x3f8a35); p.circle(cx + 4, by - 21, 6, 0x4f9a3c); p.circle(cx, by - 27, 5, 0x5aa846);
      break;
    case 'houseBroken':
    case 'houseFixed':
      drawHouse(p, w, h, art === 'houseFixed');
      break;
    case 'hut':
      drawHut(p, w, h);
      break;
  }
}

function drawHouse(p: Painter, w: number, h: number, fixed: boolean) {
  const wallTop = h - 96, base = h;
  const left = 4, right = w - 4;
  // стены
  p.rect(left, wallTop, right - left, 96, fixed ? 0xc9a06a : 0x9c7a50);
  for (let y = wallTop + 6; y < base; y += 12) p.rect(left, y, right - left, 1.5, fixed ? 0xa98250 : 0x7a5a38);
  p.rect(left, base - 6, right - left, 6, 0x777b80);
  // окна
  for (const wx of [left + 22, right - 58]) {
    p.rect(wx, wallTop + 24, 36, 30, 0x5e3b1a);
    p.rect(wx + 3, wallTop + 27, 30, 24, fixed ? 0xffe9a0 : 0x2a2018);
    if (fixed) { p.rect(wx + 17, wallTop + 27, 2, 24, 0x5e3b1a); p.rect(wx + 3, wallTop + 38, 30, 2, 0x5e3b1a); }
    else { p.line(wx + 3, wallTop + 27, wx + 33, wallTop + 51, 3, 0x8a5a2b); p.line(wx + 33, wallTop + 30, wx + 5, wallTop + 48, 3, 0x7a4c22); }
  }
  // дверь (по центру)
  const dx = w / 2 - 16;
  p.rect(dx, base - 50, 32, 44, 0x5e3b1a);
  p.rect(dx + 3, base - 47, 26, 41, fixed ? 0x8a5a2b : 0x3a2414);
  if (fixed) p.circle(dx + 23, base - 26, 2, GOLD);
  else { p.rect(dx - 2, base - 38, 36, 5, 0x9c6b3f); p.rect(dx - 2, base - 24, 36, 5, 0x8a5a2b); }
  // крыша
  const roof = fixed ? 0xa8442e : 0x6b5a48;
  const roofD = fixed ? 0x83321f : 0x55483a;
  p.poly([left - 10, wallTop + 4, w / 2, 8, right + 10, wallTop + 4], roofD);
  p.poly([left - 4, wallTop, w / 2, 14, right + 4, wallTop], roof);
  for (let i = 1; i < 6; i++) {
    const yy = 14 + ((wallTop - 14) * i) / 6;
    const half = ((right + 4 - (left - 4)) / 2) * (i / 6);
    p.line(w / 2 - half, yy, w / 2 + half, yy, 1.5, roofD);
  }
  if (fixed) {
    p.rect(right - 52, 30, 14, 40, 0x8a8f94); p.rect(right - 54, 28, 18, 5, 0x6f747a);
  } else {
    p.poly([w / 2 - 30, 60, w / 2 + 10, 54, w / 2 + 4, 84, w / 2 - 34, 86], 0x2a2018);
    p.poly([w / 2 + 40, 80, w / 2 + 62, 78, w / 2 + 60, 96], 0x2a2018);
    p.line(w / 2 - 30, 60, w / 2 - 20, 96, 2, 0x5e3b1a);
  }
}

function drawHut(p: Painter, w: number, h: number) {
  const wallTop = h - 90;
  p.rect(6, wallTop, w - 12, 90, 0x7a5a38);
  for (let x = 10; x < w - 10; x += 10) p.rect(x, wallTop, 2, 90, 0x5e4228);
  p.rect(w / 2 - 14, h - 44, 28, 44, 0x3a2414);
  p.rect(16, wallTop + 22, 22, 18, 0xffe9a0); p.rect(26, wallTop + 22, 2, 18, 0x5e3b1a);
  p.poly([0, wallTop + 4, w / 2, 10, w, wallTop + 4], 0x8a7a50);
  p.poly([6, wallTop, w / 2, 16, w - 6, wallTop], 0xb09a62);
  for (let i = 1; i < 5; i++) {
    const yy = 16 + ((wallTop - 16) * i) / 5, half = ((w - 12) / 2) * (i / 5);
    p.line(w / 2 - half, yy, w / 2 + half, yy, 1.5, 0x8a7a50);
  }
  // сети на стене
  p.line(w - 40, wallTop + 20, w - 16, wallTop + 50, 1, 0xdddddd); p.line(w - 16, wallTop + 20, w - 40, wallTop + 50, 1, 0xdddddd);
}

// ---------- земля ----------

export function drawGroundTile(p: Painter, ch: string, x: number, y: number, tx: number, ty: number, nb: (dx: number, dy: number) => string) {
  const T = 32;
  const r = (s: number) => hash(tx, ty, s);
  const grass = () => {
    p.rect(x, y, T, T, r(1) > 0.5 ? 0x5e9c46 : 0x62a249);
    for (let i = 0; i < 5; i++) p.rect(x + r(10 + i) * 30, y + r(20 + i) * 30, 2, 3, r(30 + i) > 0.5 ? 0x4f8a3a : 0x74b55a);
  };
  switch (ch) {
    case ',':
      grass();
      for (let i = 0; i < 3; i++) {
        const fc = [0xffe14a, 0xffffff, 0xe86a9a, 0x9ab8ff][Math.floor(r(40 + i) * 4)];
        const fx = x + 4 + r(50 + i) * 24, fy = y + 4 + r(60 + i) * 24;
        p.circle(fx, fy, 2, fc); p.circle(fx, fy, 0.8, 0xffa020);
      }
      break;
    case ':':
      grass();
      p.rect(x + 1, y + 1, T - 2, T - 2, 0xb08d57);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = nb(dx, dy);
        if (n === ':' || n === 'E' || n === 'A' || n === 'g') p.rect(x + (dx > 0 ? T - 2 : dx < 0 ? 0 : 1), y + (dy > 0 ? T - 2 : dy < 0 ? 0 : 1), dx ? 2 : T - 2, dy ? 2 : T - 2, 0xb08d57);
      }
      for (let i = 0; i < 3; i++) p.circle(x + 4 + r(70 + i) * 24, y + 4 + r(80 + i) * 24, 1.5, 0x8f7046);
      break;
    case '~':
    case '=': {
      p.rect(x, y, T, T, 0x3d7fb8);
      if (r(5) > 0.6) p.rect(x + r(6) * 20, y + r(7) * 26, 8, 2, 0x6aa6d6);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = nb(dx, dy);
        if (n !== '~' && n !== '=' && n !== 'q') {
          const sx = x + (dx > 0 ? T - 6 : 0), sy = y + (dy > 0 ? T - 6 : 0);
          p.rect(sx, sy, dx ? 6 : T, dy ? 6 : T, 0xd8c48a);
          p.rect(dx > 0 ? sx - 2 : dx < 0 ? sx + 6 : sx, dy > 0 ? sy - 2 : dy < 0 ? sy + 6 : sy, dx ? 2 : T, dy ? 2 : T, 0xbfe3ff, 0.7);
        }
      }
      if (ch === '=') {
        p.rect(x, y + 4, T, T - 8, 0x9c6b3f);
        for (let i = 0; i < 4; i++) p.rect(x + i * 8, y + 4, 1.5, T - 8, 0x6b4423);
        p.rect(x + 2, y + T - 6, 4, 6, 0x5e3b1a); p.rect(x + T - 6, y + T - 6, 4, 6, 0x5e3b1a);
      }
      break;
    }
    case '_':
    case 'X':
      p.rect(x, y, T, T, 0x9c6b3f);
      p.rect(x, y + ((ty % 2) ? 15 : 7), T, 1.5, 0x7a5230);
      p.rect(x + (((tx + ty) % 3) * 10), y, 1.5, T, 0x7a5230);
      break;
    case '#':
      p.rect(x, y, T, T, 0x5b3b25);
      p.rect(x, y + T - 8, T, 8, 0x7a5230);
      p.rect(x, y + 6, T, 2, 0x4a2e1a);
      break;
    default:
      grass();
  }
}

/** Спящий персонаж: голова на подушке и одеяло. (0,0) - низ кровати. */
export function drawSleeper(p: Painter, look: CharLook, t: number, inBed: boolean) {
  const hair = HAIR[`${look.cls}_${look.gender}`];
  if (!inBed) {
    p.ellipse(0, -10, 30, 10, 0x000000, 0.2);
    p.rect(-12, -46, 24, 42, 0x7a6a4a);
  }
  const breathe = Math.sin(t * 1.6) * 1;
  p.circle(0, -42, 7, hair);
  p.circle(0, -40, 6, SKIN);
  p.rect(-3, -39, 2, 1, 0x2a1a10); p.rect(2, -39, 2, 1, 0x2a1a10);
  p.ellipse(0, -22 + breathe * 0.3, 24, 30 + breathe, inBed ? 0x000000 : 0x5a7aa0, inBed ? 0.12 : 1);
}
