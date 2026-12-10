// Дымовой тест без браузера: вся отрисовка выполняется без исключений, все объекты достижимы.
import { drawCharacter, drawFisherman, drawGroundTile, drawMonster, drawObject, drawSleeper, OBJ_SIZE, type ObjArt } from '../client/src/game/art.ts';
import type { Painter } from '../client/src/game/painter.ts';
import { LOCATIONS, type LocId } from '../shared/content.ts';
import { approachPoint, findPath, getMap } from '../shared/maps.ts';

let ops = 0, bad = 0;
const chk = (...n: number[]) => { ops++; if (n.some(v => !Number.isFinite(v))) bad++; };
const P: Painter = {
  rect: (x, y, w, h) => chk(x, y, w, h), circle: (x, y, r) => chk(x, y, r), ellipse: (x, y, w, h) => chk(x, y, w, h),
  poly: pts => chk(...pts), line: (a, b, c, d, w) => chk(a, b, c, d, w),
};
for (const cls of ['knight', 'mage'] as const) for (const gender of ['m', 'f'] as const) for (const eq of [false, true])
  for (const dir of [0, 1, 2, 3]) for (const pose of ['idle', 'sit', 'fish', 'downed'] as const) for (const attack of [-1, 0.5]) {
    const equip = eq ? (cls === 'knight' ? { sword: 0, shield: 0, armor: 0 } : { staff: 0, robe: 0 }) : {};
    drawCharacter(P, { cls, gender, equip }, { dir, t: 1.3, moving: true, pose, attack });
    drawSleeper(P, { cls, gender, equip }, 1, dir % 2 === 0);
  }
for (const k of ['rat', 'deer', 'toad', 'slime'] as const) for (const d of [false, true]) drawMonster(P, k, 2, true, d);
drawFisherman(P, 1);
for (const a of Object.keys(OBJ_SIZE) as ObjArt[]) drawObject(P, a);
let unreachable = 0;
for (const id of Object.keys(LOCATIONS) as LocId[]) {
  const m = getMap(id);
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) drawGroundTile(P, m.ground[y][x], x * 32, y * 32, x, y, (dx, dy) => m.ground[y + dy]?.[x + dx] ?? 'T');
  const from = id === 'edge' ? m.start! : m.arrival;
  if (id === 'edge' || id === 'village') { // от входа должен быть путь до выхода в туман
    let ex: { x: number; y: number } | null = null;
    for (let y = 0; y < m.h && !ex; y++) for (let x = 0; x < m.w; x++) if (m.exits[y][x]) { ex = { x: x * 32 + 16, y: y * 32 + 16 }; break; }
    const path = findPath(m, from.x, from.y, ex!.x, ex!.y, 20000);
    if (!path) { unreachable++; console.log('  нет пути к выходу', id); }
  }
  for (const o of m.objects) {
    if (o.kind === 'table' || o.kind === 'plant') continue;
    const pt = approachPoint(m, o, from.x, from.y);
    const path = findPath(m, from.x, from.y, pt.x, pt.y, 20000);
    const end = path?.[path.length - 1];
    if (!end || Math.hypot(end.x - o.x, end.y - o.y) > 84) { unreachable++; console.log('  недостижим', id, o.id); }
  }
}
console.log(`отрисовка: ${ops} операций, некорректных чисел: ${bad}; недостижимых объектов: ${unreachable}`);
process.exit(bad || unreachable ? 1 : 0);
