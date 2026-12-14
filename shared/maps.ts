// Разбор ASCII-карт, проходимость, поиск пути. Общий для клиента и сервера.
import { TILE } from './config.ts';
import { LOCATIONS, type LocId, type Rect } from './content.ts';
import { TREE_TILES } from './trees.gen.ts';

export type ObjKind =
  | 'trash' | 'material' | 'campfire' | 'sign' | 'house' | 'gate' | 'bed'
  | 'sharedChest' | 'table' | 'plant' | 'fisherman' | 'fishSpot' | 'houseExit' | 'stairs' | 'cage' | 'smith'
  | 'garden' | 'supplies' | 'crypt' | 'tomb'
  | 'plate' | 'lever' | 'crystal' | 'boulder' | 'rune' | 'plaque' | 'hellForge';

export interface MapObj {
  id: string;
  kind: ObjKind;
  tag?: string;
  tx: number; ty: number;
  x: number; y: number; // центр тайла в пикселях
  variant: number;
  blocks: boolean;
  slot?: number; // кровать: чей
  dock?: boolean;
  /** Объект есть в мире, только когда стоит этот флаг (кузнец после спасения). */
  flag?: string;
}

export interface ParsedMap {
  id: LocId;
  w: number; h: number;
  ground: string[][]; // базовый тайл без объектов
  blocked: boolean[][];
  objects: MapObj[];
  exits: boolean[][];
  arrival: { x: number; y: number };
  doorPoint?: { x: number; y: number };
  start?: { x: number; y: number };
  building?: Rect; // прямоугольник здания в тайлах (дом в деревне, хижина у озера)
}

const BLOCK_TILES = new Set(['T', 'R', 'B', '~', 'F', '#', 'X', 'Q', 'I', 'W', 'U', 'Y', 'O', 'H', 'K', 'Z', 'V', '^', '%', '&']);

const OBJ_CHARS: Record<string, { kind: ObjKind; blocks: boolean; id?: string; tag?: string; slot?: number; flag?: string }> = {
  t: { kind: 'trash', blocks: false, tag: 'trash' },
  m: { kind: 'material', blocks: false, tag: 'material' },
  C: { kind: 'campfire', blocks: true, id: 'campfire' },
  S: { kind: 'sign', blocks: true, id: 'sign' },
  D: { kind: 'house', blocks: true, id: 'house' },
  g: { kind: 'gate', blocks: false, id: 'gate' },
  b: { kind: 'bed', blocks: true, id: 'bed0', slot: 0 },
  n: { kind: 'bed', blocks: true, id: 'bed1', slot: 1 },
  c: { kind: 'sharedChest', blocks: true, id: 'sharedChest' },
  L: { kind: 'table', blocks: true },
  p: { kind: 'plant', blocks: true },
  N: { kind: 'fisherman', blocks: true, id: 'fisherman' },
  f: { kind: 'fishSpot', blocks: false, tag: 'fishSpot' },
  q: { kind: 'fishSpot', blocks: false, tag: 'fishSpot' },
  x: { kind: 'houseExit', blocks: false },
  v: { kind: 'stairs', blocks: false, id: 'stairs' },
  J: { kind: 'cage', blocks: true, id: 'cage' },
  k: { kind: 'smith', blocks: true, id: 'smith', flag: 'smithFreed' },
  G: { kind: 'garden', blocks: true, tag: 'garden' },
  u: { kind: 'stairs', blocks: false, id: 'stairs', tag: 'gate' },
  h: { kind: 'supplies', blocks: true, id: 'supplies' },
  l: { kind: 'tomb', blocks: true, id: 'tomb' },
  '1': { kind: 'crypt', blocks: true, id: 'crypt1' },
  '2': { kind: 'crypt', blocks: true, id: 'crypt2' },
  '3': { kind: 'crypt', blocks: true, id: 'crypt3' },
  // храм и катакомбы (версия 0.4)
  '6': { kind: 'plate', blocks: false, id: 'plateA' },
  '7': { kind: 'plate', blocks: false, id: 'plateB' },
  '8': { kind: 'lever', blocks: true, id: 'lever' },
  '9': { kind: 'crystal', blocks: true, id: 'crystal' },
  '0': { kind: 'boulder', blocks: true, id: 'boulder' },
  r: { kind: 'rune', blocks: true, id: 'rune0' },
  s: { kind: 'rune', blocks: true, id: 'rune1' },
  y: { kind: 'rune', blocks: true, id: 'rune2' },
  z: { kind: 'rune', blocks: true, id: 'rune3' },
  j: { kind: 'plaque', blocks: true, id: 'plaque' },
  d: { kind: 'stairs', blocks: false, id: 'stairs', tag: 'door' },
  e: { kind: 'hellForge', blocks: true, id: 'hellForge' },
};

const cache = new Map<LocId, ParsedMap>();

export function getMap(id: LocId): ParsedMap {
  const c = cache.get(id);
  if (c) return c;
  const def = LOCATIONS[id];
  const h = def.map.length;
  const w = def.map[0].length;
  const ground: string[][] = [];
  const blocked: boolean[][] = [];
  const exits: boolean[][] = [];
  const objects: MapObj[] = [];
  let arrival = { x: 0, y: 0 };
  let doorPoint: { x: number; y: number } | undefined;
  let start: { x: number; y: number } | undefined;
  let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
  let n = 0;
  const floor = def.indoor ? '_' : '.';
  for (let y = 0; y < h; y++) {
    ground.push([]); blocked.push([]); exits.push([]);
    for (let x = 0; x < w; x++) {
      const ch = def.map[y][x] ?? 'T';
      const px = x * TILE + TILE / 2, py = y * TILE + TILE / 2;
      let g = ch;
      let b = BLOCK_TILES.has(ch);
      const o = OBJ_CHARS[ch];
      if (o) {
        g = ch === 'q' ? '=' : floor;
        b = o.blocks && !o.flag; // объект по флагу не перекрывает путь, пока его нет
        if (o.kind !== 'houseExit') {
          objects.push({
            id: o.id ?? `${id}_${ch}_${x}_${y}`, kind: o.kind, tag: o.tag, tx: x, ty: y, x: px, y: py,
            variant: n++ % 3, blocks: o.blocks, slot: o.slot, dock: ch === 'q', flag: o.flag,
          });
        }
      }
      if ('EAPox'.includes(ch)) g = ch === 'x' ? floor : (ch === 'E' || ch === 'A' ? ':' : floor);
      if (ch === 'w' || ch === '*') g = floor; // паутина, магическая печать: украшение на полу
      if (ch === 'E' || ch === 'x') exits[y][x] = true; else exits[y][x] = false;
      if (ch === 'A') arrival = { x: px, y: py };
      if (ch === 'o') doorPoint = { x: px, y: py };
      if (ch === 'P') start = { x: px, y: py };
      if (ch === '#' || ch === 'D') {
        if (!def.indoor) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
      }
      ground[y][x] = g;
      blocked[y][x] = b;
    }
  }
  // деревья на фоне (tools/occluders.py): комель непроходим, под остальным деревом можно пройти - герой за ним
  const trees = TREE_TILES[def.backdrop?.[0] ?? ''];
  if (trees) {
    for (const [x, y] of trees.open) if (blocked[y]?.[x] && 'TX'.includes(def.map[y][x])) blocked[y][x] = false; // вода, заборы, дома - как были
    for (const [x, y] of trees.block) if (blocked[y]) blocked[y][x] = true;
  }
  if (def.indoor) arrival = doorPoint ?? arrival;
  const building = bx1 >= 0 ? { x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1 } : undefined;
  const pm: ParsedMap = { id, w, h, ground, blocked, objects, exits, arrival, doorPoint, start, building };
  cache.set(id, pm);
  return pm;
}

export function isBlockedTile(m: ParsedMap, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return true;
  return m.blocked[ty][tx];
}

export function isBlockedPx(m: ParsedMap, x: number, y: number): boolean {
  return isBlockedTile(m, Math.floor(x / TILE), Math.floor(y / TILE));
}

/** Круг радиуса r в точке (x,y) задевает непроходимый тайл? */
export function circleBlocked(m: ParsedMap, x: number, y: number, r: number): boolean {
  return isBlockedPx(m, x - r, y - r * 0.5) || isBlockedPx(m, x + r, y - r * 0.5) ||
    isBlockedPx(m, x - r, y + r * 0.5) || isBlockedPx(m, x + r, y + r * 0.5);
}

export function isExitPx(m: ParsedMap, x: number, y: number): boolean {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return false;
  return m.exits[ty][tx];
}

/** Двигает точку на dx,dy со скольжением вдоль стен. */
export function moveWithCollision(m: ParsedMap, x: number, y: number, dx: number, dy: number, r: number) {
  let nx = x + dx, ny = y + dy;
  if (!circleBlocked(m, nx, ny, r)) return { x: nx, y: ny };
  if (!circleBlocked(m, nx, y, r)) return { x: nx, y };
  if (!circleBlocked(m, x, ny, r)) return { x, y: ny };
  return { x, y };
}

/** Прямая видимость по тайлам (для сглаживания пути и проверки прохода). */
export function lineClear(m: ParsedMap, x0: number, y0: number, x1: number, y1: number, r = 8): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(d / 8);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (circleBlocked(m, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r)) return false;
  }
  return true;
}

/** Ближайший проходимый тайл к точке (поиск по спирали). */
export function nearestWalkable(m: ParsedMap, tx: number, ty: number): { tx: number; ty: number } | null {
  if (!isBlockedTile(m, tx, ty)) return { tx, ty };
  for (let r = 1; r < 8; r++) {
    let best: { tx: number; ty: number } | null = null;
    let bd = 1e9;
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) {
      if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r) continue;
      if (isBlockedTile(m, x, y)) continue;
      const d = (x - tx) ** 2 + (y - ty) ** 2;
      if (d < bd) { bd = d; best = { tx: x, ty: y }; }
    }
    if (best) return best;
  }
  return null;
}

/** A* по тайлам, 8 направлений без срезания углов. Возвращает точки в пикселях. */
export function findPath(m: ParsedMap, sx: number, sy: number, ex: number, ey: number, maxNodes = 4000): { x: number; y: number }[] | null {
  const stx = Math.floor(sx / TILE), sty = Math.floor(sy / TILE);
  const goal = nearestWalkable(m, Math.floor(ex / TILE), Math.floor(ey / TILE));
  if (!goal) return null;
  const start = isBlockedTile(m, stx, sty) ? nearestWalkable(m, stx, sty) : { tx: stx, ty: sty };
  if (!start) return null;
  const W = m.w;
  const key = (x: number, y: number) => y * W + x;
  const g = new Map<number, number>();
  const came = new Map<number, number>();
  const open: { k: number; f: number }[] = [];
  const sk = key(start.tx, start.ty), gk = key(goal.tx, goal.ty);
  g.set(sk, 0);
  open.push({ k: sk, f: 0 });
  const closed = new Set<number>();
  let found = false;
  let count = 0;
  while (open.length && count++ < maxNodes) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (closed.has(cur.k)) continue;
    if (cur.k === gk) { found = true; break; }
    closed.add(cur.k);
    const cx = cur.k % W, cy = Math.floor(cur.k / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (isBlockedTile(m, nx, ny)) continue;
      if (dx && dy && (isBlockedTile(m, cx + dx, cy) || isBlockedTile(m, cx, cy + dy))) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const ng = (g.get(cur.k) ?? 0) + (dx && dy ? 1.414 : 1);
      if (ng < (g.get(nk) ?? 1e9)) {
        g.set(nk, ng);
        came.set(nk, cur.k);
        const hh = Math.hypot(goal.tx - nx, goal.ty - ny);
        open.push({ k: nk, f: ng + hh });
      }
    }
  }
  if (!found) return null;
  const tiles: number[] = [];
  let k: number | undefined = gk;
  while (k !== undefined && k !== sk) { tiles.push(k); k = came.get(k); }
  tiles.reverse();
  const pts = tiles.map(t => ({ x: (t % W) * TILE + TILE / 2, y: Math.floor(t / W) * TILE + TILE / 2 }));
  // точная конечная точка, если она проходима
  if (pts.length && goal.tx === Math.floor(ex / TILE) && goal.ty === Math.floor(ey / TILE)) pts[pts.length - 1] = { x: ex, y: ey };
  if (!pts.length) pts.push({ x: ex, y: ey });
  // сглаживание: выкидываем промежуточные точки при прямой видимости
  const out: { x: number; y: number }[] = [];
  let ax = sx, ay = sy, i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !lineClear(m, ax, ay, pts[j].x, pts[j].y, 9)) j--;
    out.push(pts[j]);
    ax = pts[j].x; ay = pts[j].y;
    i = j + 1;
  }
  return out;
}

/** Ближайшая проходимая точка рядом с объектом (для подхода). */
/** С какого расстояния (px от центра клетки) можно пользоваться предметом. Костёр большой: каменное кольцо 4x2 клетки. */
export function reachOf(o: MapObj): number {
  return o.kind === 'campfire' ? 110 : 84;
}

export function approachPoint(m: ParsedMap, o: MapObj, fromX: number, fromY: number): { x: number; y: number } {
  if (!o.blocks) return { x: o.x, y: o.y };
  let best = { x: o.x, y: o.y + TILE }, bd = 1e12;
  // свободная клетка, с которой достаёт; сначала соседние, у костра и дальше (он за лавками)
  for (let r = 1; r <= 3 && (bd === 1e12 || reachOf(o) > 84); r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const tx = o.tx + dx, ty = o.ty + dy;
      if (isBlockedTile(m, tx, ty)) continue;
      const p = { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 };
      const near = Math.hypot(p.x - o.x, p.y - o.y);
      if (near > reachOf(o) - 4) continue;
      // ближе к игроку и вплотную к предмету; клетка прямо под предметом чуть лучше
      const d = Math.hypot(p.x - fromX, p.y - fromY) + 2 * near - (dy === 1 ? 30 : 0);
      if (d < bd) { bd = d; best = p; }
    }
  }
  return best;
}
