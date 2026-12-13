// Этажи пещеры 2-10: карты строятся генератором по номеру этажа (одинаково на клиенте и сервере).
// Этаж 1 - нарисованная пещера из content.ts. Когда появятся картинки этажей, этаж можно перевести
// на фон (backdrop) с ручной картой, генератор при этом не нужен.
import type { MonsterKind } from './config.ts';
import type { Rect, SpawnDef } from './content.ts';

export type CaveDeco = 'crystals' | 'stalagmites' | 'torches' | 'supports' | 'carts' | 'water' | 'puddles'
  // области под открытым небом и склепы (версия 0.3)
  | 'tents' | 'barrels' | 'crates' | 'bonfires' | 'graves' | 'deadTrees' | 'trees' | 'bushes' | 'webs' | 'rocks' | 'fences'
  // катакомбы (версия 0.4)
  | 'lava' | 'redCrystals' | 'statues' | 'seals';

/** Общее описание области для генератора: этаж пещеры, участок лагеря, лес, кладбище, склеп. */
export interface AreaGenDef {
  seed: number;
  rooms: number;
  deco: CaveDeco[];
  mobs: { kind: MonsterKind; count: number }[];
  boss?: MonsterKind;
  /** Что стоит в последней комнате: v лестница, u ворота лагеря, J клетка, h склад, l надгробие, e адская кузница. */
  end?: string;
  /** Особые объекты по одному в разные комнаты (двери склепов 1, 2, 3). */
  extras?: string[];
}

export interface CaveFloorDef {
  n: number;
  name: string;
  lvl: string;              // рекомендуемый уровень
  seed: number;
  rooms: number;
  deco: CaveDeco[];
  mobs: { kind: MonsterKind; count: number }[];
  boss?: MonsterKind;
  /** Цвета временной графики: пол, стена, подсветка. */
  theme: { floor: number; wall: number; accent: number };
}

export const CAVE_FLOORS: CaveFloorDef[] = [
  { n: 2, name: 'Сырые тоннели', lvl: '5', seed: 202, rooms: 6, deco: ['puddles', 'stalagmites'],
    mobs: [{ kind: 'caveRat', count: 6 }, { kind: 'caveSlime', count: 4 }],
    theme: { floor: 0x5d6058, wall: 0x2e322c, accent: 0x6f8f6a } },
  { n: 3, name: 'Заброшенная шахта', lvl: '5-6', seed: 303, rooms: 6, deco: ['supports', 'carts', 'torches'],
    mobs: [{ kind: 'caveRat', count: 5 }, { kind: 'caveSlime', count: 5 }],
    theme: { floor: 0x6b5a45, wall: 0x35291e, accent: 0xa0763f } },
  { n: 4, name: 'Кристальный грот', lvl: '6', seed: 404, rooms: 6, deco: ['crystals', 'stalagmites'],
    mobs: [{ kind: 'caveGoblin', count: 5 }, { kind: 'caveSlime', count: 4 }],
    theme: { floor: 0x4f5670, wall: 0x262a3d, accent: 0x7fd4ff } },
  { n: 5, name: 'Логово пещерной крысы', lvl: '7', seed: 505, rooms: 4, deco: ['stalagmites', 'torches'],
    mobs: [{ kind: 'caveRat', count: 4 }], boss: 'bigCaveRat',
    theme: { floor: 0x5f5348, wall: 0x2d2520, accent: 0xb08a5a } },
  { n: 6, name: 'Подземное озеро', lvl: '7-8', seed: 606, rooms: 6, deco: ['water', 'crystals'],
    mobs: [{ kind: 'caveCrab', count: 5 }, { kind: 'strongSlime', count: 5 }],
    theme: { floor: 0x4c5a5e, wall: 0x223034, accent: 0x6fd0e0 } },
  { n: 7, name: 'Гоблинские тоннели', lvl: '8', seed: 707, rooms: 7, deco: ['torches', 'carts'],
    mobs: [{ kind: 'caveGoblin', count: 4 }, { kind: 'goblinArcher', count: 4 }],
    theme: { floor: 0x5e5446, wall: 0x2b241c, accent: 0xe0a040 } },
  { n: 8, name: 'Заброшенная темница', lvl: '9', seed: 808, rooms: 7, deco: ['supports', 'torches'],
    mobs: [{ kind: 'goblinGuard', count: 6 }, { kind: 'goblinArcher', count: 2 }],
    theme: { floor: 0x55534f, wall: 0x262524, accent: 0xc0b090 } },
  { n: 9, name: 'Зал стражи', lvl: '9-10', seed: 909, rooms: 6, deco: ['torches', 'stalagmites'],
    mobs: [{ kind: 'goblinElite', count: 4 }, { kind: 'goblinGuard', count: 4 }],
    theme: { floor: 0x5a4c4c, wall: 0x2a2020, accent: 0xe07a50 } },
  { n: 10, name: 'Тронный зал', lvl: '10', seed: 1010, rooms: 3, deco: ['torches'],
    mobs: [], boss: 'goblinKing',
    theme: { floor: 0x5b5040, wall: 0x2a2118, accent: 0xffc040 } },
];

export const caveId = (n: number) => (n === 1 ? 'cave' : `cave${n}`);
export const caveFloorOf = (loc: string): number => (loc === 'cave' ? 1 : /^cave(\d+)$/.test(loc) ? Number(loc.slice(4)) : 0);
export const caveFlag = (n: number) => `cave_floor_${n}`;
export const CAVE_FLOOR_COUNT = 10;

const W = 52, H = 34;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Room { cx: number; cy: number; rx: number; ry: number }

/** Непроходимые символы генератора (должны совпадать с BLOCK_TILES в maps.ts). */
const SOLID = new Set(['X', 'R', 'Q', 'I', 'W', 'U', '~', 'Y', 'O', 'H', 'K', 'Z', 'V', 'T', 'B', 'F', '^', '%', '&']);
/** Объекты, которые генератор ставит в комнаты (должны быть достижимы). */
const SPECIAL = new Set(['v', 'u', 'J', 'h', 'l', '1', '2', '3', 'e']);

export interface GeneratedCave { map: string[]; spawns: SpawnDef[] }

export function generateCave(f: CaveFloorDef): GeneratedCave {
  return generateArea({ ...f, end: f.n < CAVE_FLOOR_COUNT ? 'v' : 'J' }, `этаж пещеры ${f.n}`);
}

export function generateArea(f: AreaGenDef, what = 'область'): GeneratedCave {
  for (let attempt = 0; attempt < 60; attempt++) {
    const r = tryGenerate(f, f.seed * 31 + attempt);
    if (r) return r;
  }
  throw new Error(`Не удалось построить: ${what}`);
}

function tryGenerate(f: AreaGenDef, seed: number): GeneratedCave | null {
  const rand = rng(seed);
  const ri = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const g: string[][] = Array.from({ length: H }, () => Array(W).fill('X'));
  const inside = (x: number, y: number) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  const carve = (x: number, y: number) => { if (inside(x, y)) g[y][x] = '.'; };
  const ellipse = (rm: Room) => {
    for (let y = rm.cy - rm.ry; y <= rm.cy + rm.ry; y++) for (let x = rm.cx - rm.rx; x <= rm.cx + rm.rx; x++) {
      const d = ((x - rm.cx) / (rm.rx + 0.5)) ** 2 + ((y - rm.cy) / (rm.ry + 0.5)) ** 2;
      if (d <= 1 - rand() * 0.12) carve(x, y);
    }
  };

  // комнаты: вход внизу слева, дальше случайно, последняя - самая дальняя (лестница или арена босса)
  const boss = !!f.boss;
  const entry: Room = { cx: ri(8, 14), cy: H - 8, rx: 4, ry: 3 };
  const rooms: Room[] = [entry];
  for (let a = 0; a < 400 && rooms.length < f.rooms; a++) {
    const big = boss && rooms.length === f.rooms - 1;
    const rm: Room = big ? { cx: ri(30, 40), cy: ri(9, 12), rx: 10, ry: 6 } : { cx: ri(7, W - 8), cy: ri(5, H - 9), rx: ri(4, 6), ry: ri(3, 4) };
    if (rm.cx - rm.rx < 2 || rm.cx + rm.rx > W - 3 || rm.cy - rm.ry < 2 || rm.cy + rm.ry > H - 4) continue;
    if (rooms.some(o => Math.abs(o.cx - rm.cx) < o.rx + rm.rx + 2 && Math.abs(o.cy - rm.cy) < o.ry + rm.ry + 2)) continue;
    rooms.push(rm);
  }
  if (rooms.length < Math.min(3, f.rooms)) return null;
  if (boss && rooms[rooms.length - 1].rx !== 10) return null; // арена босса не поместилась - пробуем другой вариант
  // порядок обхода: от входа к ближайшей непосещённой, арена босса всегда последняя
  const arena = boss ? rooms[rooms.length - 1] : null;
  const order: Room[] = [entry];
  const left = rooms.filter(r => r !== entry && r !== arena);
  while (left.length) {
    const cur = order[order.length - 1];
    left.sort((a, b) => Math.hypot(a.cx - cur.cx, a.cy - cur.cy) - Math.hypot(b.cx - cur.cx, b.cy - cur.cy));
    order.push(left.shift()!);
  }
  if (arena) order.push(arena);
  for (const rm of order) ellipse(rm);
  const corridor = (a: Room, b: Room) => {
    let x = a.cx, y = a.cy;
    const horizFirst = rand() < 0.5;
    const stepTo = (tx: number, ty: number) => {
      while (x !== tx || y !== ty) {
        if (x !== tx) x += Math.sign(tx - x); else y += Math.sign(ty - y);
        for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) carve(x + dx, y + dy);
        if (rand() < 0.15) carve(x + 1, y + 1);
      }
    };
    if (horizFirst) { stepTo(b.cx, a.cy); stepTo(b.cx, b.cy); } else { stepTo(a.cx, b.cy); stepTo(b.cx, b.cy); }
  };
  for (let i = 1; i < order.length; i++) corridor(order[i - 1], order[i]);
  if (order.length > 3) corridor(order[1], order[order.length - 2]); // кольцо, чтобы не ходить одним коридором

  // выход на карту мира: проход вниз от входной комнаты
  for (let y = entry.cy; y < H; y++) for (let x = entry.cx - 1; x <= entry.cx + 1; x++) g[y][x] = y >= H - 2 ? 'E' : '.';
  const ax = entry.cx, ay = H - 4;

  // украшения в комнатах (не во входной), только на клетках, вокруг которых пол
  const decoChar: Record<CaveDeco, string> = {
    crystals: 'Q', stalagmites: 'R', torches: 'I', supports: 'W', carts: 'U', water: '~', puddles: '~',
    tents: 'Y', barrels: 'O', crates: 'H', bonfires: 'K', graves: 'Z', deadTrees: 'V', trees: 'T', bushes: 'B', webs: 'w', rocks: 'R', fences: 'F',
    lava: '^', redCrystals: '%', statues: '&', seals: '*',
  };
  const floorAround = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g[y + dy]?.[x + dx] !== '.') return false;
    return true;
  };
  for (const rm of order.slice(1)) {
    for (const d of f.deco) {
      if (d === 'water' || d === 'lava') { // озерцо (или лава) сбоку комнаты
        const wx = rm.cx + (rand() < 0.5 ? -1 : 1) * Math.floor(rm.rx / 2), wy = rm.cy - 1;
        for (let y = wy - 1; y <= wy + 1; y++) for (let x = wx - 2; x <= wx + 2; x++) if (g[y]?.[x] === '.' && rand() < 0.85) g[y][x] = decoChar[d];
        continue;
      }
      const n = d === 'torches' || d === 'puddles' || d === 'tents' || d === 'bonfires' ? (d === 'bonfires' ? 1 : 2)
        : d === 'graves' || d === 'trees' || d === 'webs' ? ri(3, 6) : ri(1, 3);
      for (let k = 0, a = 0; k < n && a < 30; a++) {
        const x = ri(rm.cx - rm.rx + 1, rm.cx + rm.rx - 1), y = ri(rm.cy - rm.ry + 1, rm.cy + rm.ry - 1);
        if (Math.abs(x - rm.cx) < 2 && Math.abs(y - rm.cy) < 2) continue;
        if (!floorAround(x, y)) continue;
        g[y][x] = decoChar[d]; k++;
      }
    }
  }

  // лестница вниз, ворота, клетка, склад или надгробие - в последней комнате; двери склепов - в разных комнатах
  const last = order[order.length - 1];
  const special: { x: number; y: number; ch: string }[] = [];
  const atTop = (ch: string) => ch === 'J' || ch === 'h' || ch === 'l' || ch === 'e';
  if (f.end) special.push(atTop(f.end) ? { x: last.cx, y: last.cy - last.ry + 1, ch: f.end } : { x: last.cx + (boss ? 6 : 0), y: last.cy - (boss ? 3 : 0), ch: f.end });
  const extras = f.extras ?? [];
  if (extras.length) {
    const pool = order.slice(1);
    if (pool.length < extras.length) return null;
    extras.forEach((ch, i) => {
      const rm = pool[Math.min(pool.length - 1, Math.round(((i + 1) * pool.length) / extras.length) - 1)];
      special.push({ x: rm.cx, y: rm.cy - rm.ry + 1, ch });
    });
  }
  for (const s of special) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inside(s.x + dx, s.y + dy)) g[s.y + dy][s.x + dx] = '.';
    g[s.y][s.x] = s.ch;
  }
  g[ay][ax] = 'A';

  // связность: всё, до чего не дойти от входа, засыпаем камнем; особые клетки обязаны быть достижимы
  const seen = Array.from({ length: H }, () => Array(W).fill(false));
  const q: [number, number][] = [[ax, ay]];
  seen[ay][ax] = true;
  while (q.length) {
    const [x, y] = q.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny][nx] || SOLID.has(g[ny][nx])) continue;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    }
  }
  for (const s of special) {
    if (!SPECIAL.has(g[s.y][s.x])) return null;
    // объект стоит на клетке; достижим, если достижим сосед
    if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[s.y + dy]?.[s.x + dx])) return null;
  }
  if (boss && !seen[last.cy][last.cx]) return null; // до арены босса обязательно можно дойти
  let reach = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] === '.' && !seen[y][x]) g[y][x] = 'X';
    if (seen[y][x]) reach++;
  }
  if (reach < 260) return null;

  const all: Rect = { x: 1, y: 1, w: W - 2, h: H - 2 };
  const spawns: SpawnDef[] = f.mobs.map(m => ({ kind: m.kind, count: m.count, zone: all }));
  if (f.boss) spawns.push({ kind: f.boss, count: 1, zone: { x: last.cx, y: last.cy, w: 1, h: 1 } });
  return { map: g.map(r => r.join('')), spawns };
}
