// Временная графика, нарисованная кодом. Заменяется на спрайты без изменения логики:
// сцена знает только функцию drawObject (герои и монстры уже спрайтами, см. heroSprites.ts и monsters.gen.ts).
import { hash, type Painter } from './painter.ts';

const SKIN = 0xf2c9a0, GOLD = 0xe0b84a, STEEL_L = 0xe3e9ee, WOOD = 0x8a5a2b;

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
  | 'sharedChest' | 'table' | 'plant' | 'houseBroken' | 'houseFixed' | 'hut'
  | 'fenceH' | 'fenceV' | 'fenceHBroken' | 'fenceVBroken'
  | 'stalagmite' | 'crystal' | 'torch' | 'support' | 'cart' | 'stairs' | 'cage' | 'cageOpen'
  | 'tent' | 'barrel' | 'crate' | 'bonfire' | 'grave' | 'deadTree' | 'web' | 'campGate' | 'supplies' | 'cryptDoor' | 'tomb'
  // храм и катакомбы (версия 0.4)
  | 'plate' | 'plateOn' | 'lever' | 'leverOn' | 'orb' | 'orbLit' | 'boulder' | 'runeStone' | 'runeStoneLit' | 'mirror'
  | 'templeDoor' | 'templeDoorOpen' | 'hellForge' | 'hellForgeLit' | 'lava' | 'redCrystal' | 'statue' | 'seal';

/** Размер текстуры и точка привязки (низ по центру = основание объекта). */
export const OBJ_SIZE: Record<ObjArt, [number, number]> = {
  tree: [64, 84], tree2: [60, 76], rock: [36, 28], bush: [36, 28], sign: [30, 36], campfire: [40, 30],
  trash0: [30, 20], trash1: [30, 24], trash2: [30, 20], material0: [34, 20], material1: [36, 22], material2: [30, 22],
  gateBroken: [36, 30], gateFixed: [36, 30], bed0: [32, 58], bed1: [32, 58],
  sharedChest: [36, 28], table: [66, 36], plant: [24, 34], houseBroken: [232, 190], houseFixed: [232, 200],
  hut: [136, 150], fenceH: [32, 26], fenceV: [12, 34], fenceHBroken: [32, 26], fenceVBroken: [12, 34],
  stalagmite: [30, 44], crystal: [30, 40], torch: [16, 40], support: [34, 52], cart: [40, 30], stairs: [40, 34],
  cage: [72, 76], cageOpen: [72, 76],
  tent: [56, 46], barrel: [22, 28], crate: [30, 28], bonfire: [36, 30], grave: [24, 32], deadTree: [50, 70], web: [32, 32],
  campGate: [64, 60], supplies: [54, 40], cryptDoor: [70, 72], tomb: [44, 34],
  plate: [30, 30], plateOn: [30, 30], lever: [26, 36], leverOn: [26, 36], orb: [34, 52], orbLit: [34, 52], boulder: [40, 36],
  runeStone: [30, 44], runeStoneLit: [30, 44], mirror: [40, 56], templeDoor: [64, 64], templeDoorOpen: [64, 64],
  hellForge: [80, 66], hellForgeLit: [80, 66], lava: [32, 32], redCrystal: [30, 40], statue: [30, 58], seal: [32, 32],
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
    // ---- пещера (временная графика) ----
    case 'stalagmite':
      p.ellipse(cx, by - 3, 26, 8, 0x000000, 0.3);
      p.poly([cx - 12, by - 3, cx + 12, by - 3, cx + 3, by - 42, cx - 2, by - 40], 0x6e665c);
      p.poly([cx - 12, by - 3, cx - 2, by - 3, cx - 2, by - 40], 0x857c70);
      break;
    case 'crystal':
      p.ellipse(cx, by - 3, 26, 8, 0x000000, 0.3);
      p.circle(cx, by - 16, 16, 0x7fd4ff, 0.15);
      p.poly([cx - 10, by - 2, cx - 4, by - 30, cx + 1, by - 2], 0x5ab4e8);
      p.poly([cx - 2, by - 2, cx + 4, by - 38, cx + 10, by - 2], 0x8fdcff);
      p.poly([cx + 4, by - 38, cx + 7, by - 20, cx + 10, by - 2], 0xd8f4ff, 0.8);
      break;
    case 'torch':
      p.rect(cx - 2, by - 26, 4, 26, WOOD);
      p.circle(cx, by - 30, 10, 0xffb040, 0.2);
      p.poly([cx - 5, by - 26, cx + 5, by - 26, cx, by - 40], 0xff8a20);
      p.poly([cx - 2, by - 26, cx + 3, by - 26, cx, by - 34], 0xffe070);
      break;
    case 'support':
      p.rect(cx - 15, by - 50, 5, 50, 0x6b4423); p.rect(cx + 10, by - 50, 5, 50, 0x6b4423);
      p.rect(cx - 17, by - 52, 34, 6, 0x8a5a2b);
      break;
    case 'cart':
      p.ellipse(cx, by - 3, 38, 8, 0x000000, 0.3);
      p.poly([cx - 18, by - 24, cx + 18, by - 24, cx + 14, by - 8, cx - 14, by - 8], 0x6a6a72);
      p.rect(cx - 16, by - 26, 32, 4, 0x4a4a52);
      p.circle(cx - 10, by - 6, 5, 0x333333); p.circle(cx + 10, by - 6, 5, 0x333333);
      p.ellipse(cx, by - 25, 26, 6, 0x9a8a70);
      break;
    case 'stairs':
      p.ellipse(cx, by - 14, 40, 26, 0x14100c);
      for (let i = 0; i < 4; i++) p.rect(cx - 14 + i * 2, by - 24 + i * 5, 28 - i * 4, 3, 0x6e665c);
      p.ellipse(cx, by - 14, 40, 26, 0xffffff, 0.06);
      break;
    case 'cage':
    case 'cageOpen': {
      p.ellipse(cx, by - 4, 66, 14, 0x000000, 0.3);
      p.rect(cx - 32, by - 8, 64, 6, 0x4a4a52);
      p.rect(cx - 32, by - 72, 64, 6, 0x4a4a52);
      for (let i = 0; i < 9; i++) {
        const open = art === 'cageOpen' && i >= 3 && i <= 5;
        if (!open) p.rect(cx - 30 + i * 7.5, by - 68, 3, 62, 0x7a7a84);
      }
      if (art === 'cage') { // кузнец за решёткой
        p.circle(cx, by - 46, 8, SKIN); p.rect(cx - 9, by - 38, 18, 24, 0x6b4a2a); p.rect(cx - 8, by - 42, 16, 4, 0x5a3a1a);
        for (let i = 3; i <= 5; i++) p.rect(cx - 30 + i * 7.5, by - 68, 3, 62, 0x9a9aa4);
      }
      break;
    }
    // ---- версия 0.3: лагерь, лес, кладбище (временная графика) ----
    case 'tent':
      p.ellipse(cx, by - 3, 54, 10, 0x000000, 0.3);
      p.poly([cx - 26, by - 4, cx, by - 44, cx + 26, by - 4], 0x8a6a40);
      p.poly([cx - 6, by - 4, cx, by - 26, cx + 6, by - 4], 0x2a1e12);
      p.line(cx, by - 44, cx - 26, by - 4, 2, 0x5a4428); p.line(cx, by - 44, cx + 26, by - 4, 2, 0x5a4428);
      p.rect(cx - 18, by - 22, 8, 4, 0x6a8a50); // заплатка
      break;
    case 'barrel':
      p.ellipse(cx, by - 2, 20, 6, 0x000000, 0.3);
      p.rect(cx - 9, by - 26, 18, 24, 0x7a4e26);
      p.rect(cx - 9, by - 22, 18, 2, 0x3a3a3a); p.rect(cx - 9, by - 9, 18, 2, 0x3a3a3a);
      p.ellipse(cx, by - 26, 18, 6, 0x9a6a3a);
      break;
    case 'crate':
      p.ellipse(cx, by - 2, 28, 6, 0x000000, 0.3);
      p.rect(cx - 13, by - 24, 26, 22, 0xa07440);
      p.line(cx - 13, by - 24, cx + 13, by - 2, 2, 0x6a4a24); p.line(cx + 13, by - 24, cx - 13, by - 2, 2, 0x6a4a24);
      p.rect(cx - 13, by - 24, 26, 3, 0xc09050);
      break;
    case 'bonfire':
      p.ellipse(cx, by - 6, 34, 12, 0x4a4a4a);
      p.ellipse(cx, by - 7, 24, 8, 0x2a1a10);
      p.poly([cx - 8, by - 8, cx, by - 28, cx + 8, by - 8], 0xff8a20);
      p.poly([cx - 4, by - 8, cx, by - 20, cx + 4, by - 8], 0xffe060);
      break;
    case 'grave':
      p.ellipse(cx, by - 2, 22, 6, 0x000000, 0.3);
      p.rect(cx - 8, by - 26, 16, 24, 0x8a8a90);
      p.ellipse(cx, by - 26, 16, 10, 0x8a8a90);
      p.rect(cx - 1, by - 24, 2, 10, 0x5a5a60); p.rect(cx - 4, by - 21, 8, 2, 0x5a5a60);
      p.rect(cx - 10, by - 4, 20, 3, 0x4a5a3a);
      break;
    case 'deadTree':
      p.ellipse(cx, by - 3, 30, 8, 0x000000, 0.3);
      p.rect(cx - 4, by - 50, 8, 48, 0x4a3a2e);
      p.line(cx, by - 40, cx - 18, by - 58, 3, 0x4a3a2e); p.line(cx, by - 34, cx + 20, by - 52, 3, 0x4a3a2e);
      p.line(cx - 10, by - 49, cx - 20, by - 50, 2, 0x4a3a2e); p.line(cx + 12, by - 44, cx + 16, by - 64, 2, 0x4a3a2e);
      break;
    case 'web':
      for (let i = 0; i < 4; i++) p.line(cx - 15 + i * 2, 2 + i * 7, cx + 15 - i * 2, by - 2 - i * 7, 1, 0xe8e8f0, 0.6);
      p.line(cx, 1, cx, by - 1, 1, 0xe8e8f0, 0.6); p.line(1, by / 2, w - 1, by / 2, 1, 0xe8e8f0, 0.6);
      for (const r of [5, 10, 14]) { p.ellipse(cx, by / 2, r * 2, r * 2, 0xe8e8f0, 0.12); }
      break;
    case 'campGate':
      p.rect(cx - 30, by - 58, 8, 56, 0x6a4a24); p.rect(cx + 22, by - 58, 8, 56, 0x6a4a24);
      p.rect(cx - 30, by - 58, 60, 7, 0x7a5a2e);
      for (let i = 0; i < 6; i++) p.rect(cx - 21 + i * 7.3, by - 48, 5, 44, 0x8a6236);
      p.rect(cx - 22, by - 30, 44, 4, 0x5a3a1a);
      p.poly([cx - 6, by - 58, cx, by - 66, cx + 6, by - 58], 0xc04030);
      break;
    case 'supplies':
      p.ellipse(cx, by - 3, 52, 10, 0x000000, 0.3);
      p.rect(cx - 24, by - 22, 22, 20, 0xa07440); p.rect(cx + 2, by - 18, 20, 16, 0x8a6a40);
      p.rect(cx - 14, by - 36, 20, 14, 0xb08450);
      p.line(cx + 14, by - 2, cx + 22, by - 38, 2, 0x6a4a24); p.rect(cx + 16, by - 40, 10, 4, 0x9a9aa4); // грабли
      p.ellipse(cx - 20, by - 4, 10, 6, 0xd8c090); // мешочек с семенами
      break;
    case 'cryptDoor':
      p.ellipse(cx, by - 3, 68, 12, 0x000000, 0.35);
      p.rect(cx - 32, by - 54, 64, 52, 0x6a6a72);
      p.poly([cx - 36, by - 54, cx, by - 70, cx + 36, by - 54], 0x55555c);
      p.rect(cx - 12, by - 40, 24, 38, 0x1a1a20);
      p.ellipse(cx, by - 40, 24, 14, 0x1a1a20);
      p.rect(cx - 2, by - 66, 4, 10, 0x9a9aa4); p.rect(cx - 5, by - 63, 10, 3, 0x9a9aa4);
      break;
    case 'tomb':
      p.ellipse(cx, by - 3, 42, 10, 0x000000, 0.35);
      p.rect(cx - 20, by - 22, 40, 20, 0x7a7a82);
      p.rect(cx - 22, by - 26, 44, 6, 0x9a9aa2);
      p.rect(cx - 12, by - 18, 24, 2, 0x4a4a52); p.rect(cx - 10, by - 13, 20, 2, 0x4a4a52);
      break;
    case 'plate':
    case 'plateOn': {
      const on = art === 'plateOn';
      p.rect(cx - 13, by - 28, 26, 26, 0x5a5448); p.rect(cx - 11, by - (on ? 25 : 27), 22, 22, on ? 0xe8c860 : 0x9a9080);
      p.rect(cx - 4, by - (on ? 17 : 19), 8, 6, on ? 0xfff0a0 : 0x6a6458);
      break;
    }
    case 'lever':
    case 'leverOn': {
      const on = art === 'leverOn';
      p.rect(cx - 9, by - 10, 18, 9, 0x5a5a60);
      p.line(cx, by - 8, on ? cx + 10 : cx - 10, by - 32, 3, 0x7a5a30);
      p.circle(on ? cx + 10 : cx - 10, by - 32, 4, on ? 0xe8c860 : 0xb03030);
      break;
    }
    case 'orb':
    case 'orbLit': {
      const lit = art === 'orbLit';
      p.rect(cx - 9, by - 18, 18, 16, 0x7a7468); p.rect(cx - 12, by - 6, 24, 5, 0x8a8478);
      if (lit) p.circle(cx, by - 32, 15, 0x9ad8ff, 0.3);
      p.poly([cx, by - 46, cx + 9, by - 30, cx, by - 18, cx - 9, by - 30], lit ? 0xb8ecff : 0x50607a);
      p.poly([cx, by - 46, cx + 3, by - 30, cx, by - 18], lit ? 0xffffff : 0x6a7a94, 0.6);
      break;
    }
    case 'boulder':
      p.ellipse(cx, by - 3, 38, 9, 0x000000, 0.3);
      p.circle(cx, by - 16, 16, 0x7a746a); p.circle(cx - 5, by - 20, 7, 0x8e887c);
      p.line(cx + 4, by - 26, cx + 9, by - 14, 1.5, 0x4a463e);
      break;
    case 'runeStone':
    case 'runeStoneLit': {
      const lit = art === 'runeStoneLit';
      p.ellipse(cx, by - 3, 28, 7, 0x000000, 0.3);
      p.rect(cx - 12, by - 40, 24, 38, 0x6e6a64); p.rect(cx - 12, by - 40, 24, 3, 0x8a867e);
      if (lit) p.rect(cx - 9, by - 34, 18, 22, 0xffe080, 0.35);
      break;
    }
    case 'mirror':
      p.rect(cx - 2, by - 8, 4, 8, 0x6a6458); p.rect(cx - 14, by - 6, 28, 5, 0x7a7468);
      p.ellipse(cx, by - 30, 34, 44, 0xb8a060); p.ellipse(cx, by - 30, 28, 38, 0x9ab8d8);
      p.line(cx - 6, by - 42, cx + 4, by - 22, 2, 0xe8f4ff, 0.6);
      break;
    case 'templeDoor':
    case 'templeDoorOpen': {
      const open = art === 'templeDoorOpen';
      p.rect(cx - 30, by - 62, 60, 60, 0x6a6458); p.rect(cx - 30, by - 62, 60, 6, 0x8a8478);
      p.rect(cx - 20, by - 50, 40, 48, open ? 0x16120e : 0x8a6a40);
      if (!open) { p.line(cx, by - 50, cx, by - 2, 2, 0x5a4220); p.circle(cx - 5, by - 26, 2, 0xc0a060); p.circle(cx + 5, by - 26, 2, 0xc0a060); }
      p.circle(cx, by - 57, 3, open ? 0xffe080 : 0x4a463e);
      break;
    }
    case 'hellForge':
    case 'hellForgeLit': {
      const lit = art === 'hellForgeLit';
      p.ellipse(cx, by - 3, 76, 12, 0x000000, 0.35);
      p.rect(cx - 34, by - 40, 68, 38, 0x3a2a26); p.rect(cx - 36, by - 44, 72, 6, 0x5a3e36);
      p.rect(cx - 16, by - 32, 32, 20, lit ? 0xffffff : 0x1a0e0a);
      if (lit) { p.rect(cx - 13, by - 30, 26, 16, 0xffe8c0); p.circle(cx, by - 52, 12, 0xffffff, 0.35); }
      p.rect(cx - 26, by - 64, 12, 22, 0x4a3430);
      break;
    }
    case 'lava':
      p.rect(0, 0, w, h, 0xc03810); p.circle(cx - 6, 10, 6, 0xff8020); p.circle(cx + 7, 22, 5, 0xffb030); p.circle(cx + 4, 8, 2, 0xffe060);
      break;
    case 'redCrystal':
      p.ellipse(cx, by - 3, 26, 7, 0x000000, 0.3);
      p.poly([cx - 8, by - 2, cx - 4, by - 30, cx + 1, by - 2], 0xc02030);
      p.poly([cx - 1, by - 2, cx + 5, by - 38, cx + 10, by - 2], 0xff4050);
      p.poly([cx + 3, by - 6, cx + 5, by - 34, cx + 6, by - 6], 0xffa0a8, 0.6);
      break;
    case 'statue':
      p.ellipse(cx, by - 3, 28, 7, 0x000000, 0.3);
      p.rect(cx - 12, by - 12, 24, 10, 0x7a746a);
      p.rect(cx - 7, by - 40, 14, 28, 0x8e887c); p.circle(cx, by - 46, 7, 0x8e887c);
      p.line(cx + 7, by - 36, cx + 11, by - 50, 3, 0x6e685e); // меч, отбитая рука
      break;
    case 'seal':
      p.ellipse(cx, cx, 28, 28, 0xff5030, 0.18); p.ellipse(cx, cx, 18, 18, 0xff5030, 0.12);
      p.line(cx - 10, cx, cx + 10, cx, 1, 0xff8060, 0.5); p.line(cx, cx - 10, cx, cx + 10, 1, 0xff8060, 0.5);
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
    case 'sharedChest': {
      const c = 0x8a5a2b, cw = 34;
      p.ellipse(cx, by - 2, cw + 2, 6, 0x000000, 0.25);
      p.rect(cx - cw / 2, by - 20, cw, 18, c);
      p.rect(cx - cw / 2, by - 24, cw, 6, 0xa06a35);
      p.rect(cx - cw / 2 + 3, by - 24, 3, 22, 0x777777); p.rect(cx + cw / 2 - 6, by - 24, 3, 22, 0x777777);
      p.rect(cx - 2, by - 17, 4, 5, GOLD);
      break;
    }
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

/** Цвета этажа пещеры: пол, стена, подсветка (LocationDef.theme). */
export interface GroundTheme { floor: number; wall: number; accent: number; outdoor?: boolean }

const shade = (c: number, k: number) => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

function caveTile(p: Painter, ch: string, x: number, y: number, r: (s: number) => number, nb: (dx: number, dy: number) => string, th: GroundTheme) {
  const T = 32;
  const solid = (c: string) => c === 'X';
  if (ch === 'X' && th.outdoor) { // чаща: тёмная листва кронами
    p.rect(x, y, T, T, th.wall);
    for (let i = 0; i < 3; i++) p.circle(x + 6 + r(3 + i) * 20, y + 6 + r(6 + i) * 20, 8 + r(9 + i) * 5, shade(th.wall, 1.25 + r(12 + i) * 0.4));
    if (!solid(nb(0, 1))) p.rect(x, y + T - 6, T, 6, 0x000000, 0.25);
    return;
  }
  if (ch === 'X') {
    p.rect(x, y, T, T, th.wall);
    if (!solid(nb(0, 1))) { // край скалы над полом: светлый срез
      p.rect(x, y + T - 10, T, 10, shade(th.wall, 1.7));
      p.rect(x, y + T - 10, T, 2, shade(th.wall, 2.1));
    }
    if (r(3) > 0.7) p.rect(x + r(4) * 24, y + r(5) * 20, 6, 4, shade(th.wall, 1.3));
    return;
  }
  if (ch === '~') {
    p.rect(x, y, T, T, 0x1f4a66);
    if (r(5) > 0.6) p.rect(x + r(6) * 20, y + r(7) * 26, 8, 2, 0x4f8ab0);
    return;
  }
  p.rect(x, y, T, T, r(1) > 0.5 ? th.floor : shade(th.floor, 1.07));
  for (let i = 0; i < 4; i++) p.rect(x + r(10 + i) * 28, y + r(20 + i) * 28, 3, 2, shade(th.floor, r(30 + i) > 0.5 ? 0.82 : 1.2));
  if (ch === 'E') p.rect(x, y, T, T, 0x000000, 0.25);
  if (solid(nb(0, -1))) p.rect(x, y, T, 4, 0x000000, 0.25); // тень от стены сверху
}

export function drawGroundTile(p: Painter, ch: string, x: number, y: number, tx: number, ty: number, nb: (dx: number, dy: number) => string, theme?: GroundTheme) {
  const T = 32;
  const r = (s: number) => hash(tx, ty, s);
  if (theme) { caveTile(p, ch, x, y, r, nb, theme); return; }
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

/** Спящий персонаж: одеяло (голову рисует спрайт героя). (0,0) - низ кровати. */
export function drawSleeper(p: Painter, t: number, inBed: boolean) {
  if (!inBed) {
    p.ellipse(0, -10, 30, 10, 0x000000, 0.2);
    p.rect(-12, -46, 24, 42, 0x7a6a4a);
  }
  const breathe = Math.sin(t * 1.6) * 1;
  p.ellipse(0, -22 + breathe * 0.3, 24, 30 + breathe, inBed ? 0x000000 : 0x5a7aa0, inBed ? 0.12 : 1);
}
