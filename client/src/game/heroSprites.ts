// Спрайты героев из атласов client/public/assets/heroes (собирает tools/hero_sheets.py).
import type { ClassId, Gender, SlotId } from '../../../shared/config.ts';
import { HERO_SHEETS } from './heroes.gen.ts';
import { HERO_RUN } from './heroRun.gen.ts';

/** Размер героя в мире: кадр рисуется в этом масштабе (герой примерно 45 px ростом). */
export const HERO_SCALE = 0.92;
/** Во сколько раз герой больше исходного размера 0.46: под него масштабируем позы, нарисованные кодом. */
export const HERO_K = HERO_SCALE / 0.46;

/** Кадры в строке атласа. */
export const F = { idle: 0, step1: 1, step2: 2, swing: 3, thrust: 4, guard: 5, bash: 6 } as const;

export const heroKey = (cls: ClassId, gender: Gender) => `hero_${cls}_${gender}`;
export const heroUrl = (cls: ClassId, gender: Gender) => `assets/heroes/${cls}_${gender}.png`;
export const sheetOf = (cls: ClassId, gender: Gender) => HERO_SHEETS[`${cls}_${gender}`];

/** Бег из отдельного листа (tools/hero_run.py): строка = направление игры, 6 кадров. */
export const runKey = (cls: ClassId, gender: Gender) => `hero_${cls}_${gender}_run`;
export const runUrl = (cls: ClassId, gender: Gender) => `assets/heroes/${cls}_${gender}_run.png`;
export const runSheetOf = (cls: ClassId, gender: Gender) => HERO_RUN[`${cls}_${gender}`];
/** Комплекты одежды, на которые похож герой в листе бега; в остальных он ходит старыми кадрами. */
const RUN_TIERS: Record<string, number[]> = { knight_m: [1, 2] };
export const hasRun = (cls: ClassId, gender: Gender, tier: number) => !!RUN_TIERS[`${cls}_${gender}`]?.includes(tier);

/** Комплект одежды: 0 без доспеха/мантии, дальше по уровню вещи. */
export function heroTier(cls: ClassId, equip: Partial<Record<SlotId, number>>): number {
  const t = equip[cls === 'knight' ? 'armor' : 'robe'];
  return t === undefined ? 0 : Math.min(t + 1, 3);
}

/** Направление игры (0 вниз, 1 влево, 2 вправо, 3 вверх) -> строка в комплекте атласа (вниз, вправо, вверх, влево). */
const DIR_ROW = [0, 3, 1, 2];

export function heroFrame(cls: ClassId, gender: Gender, tier: number, dir: number, col: number): number {
  const s = sheetOf(cls, gender);
  return (tier * 4 + DIR_ROW[dir]) * s.cols + Math.min(col, s.cols - 1);
}

// ---------- для HTML (меню, лобби, портреты) ----------

const images = new Map<string, HTMLImageElement>();

function image(cls: ClassId, gender: Gender, onReady: (img: HTMLImageElement) => void) {
  const key = heroKey(cls, gender);
  let img = images.get(key);
  if (!img) { img = new Image(); img.src = heroUrl(cls, gender); images.set(key, img); }
  if (img.complete && img.naturalWidth) onReady(img);
  else img.addEventListener('load', () => onReady(img!), { once: true });
}

/** Герой лицом к зрителю на canvas. k - масштаб кадра. */
export function heroFrontCanvas(cls: ClassId, gender: Gender, tier: number, k: number): HTMLCanvasElement {
  const s = sheetOf(cls, gender);
  const sw = 120, sh = s.h; // середина кадра: стойка уже, чем кадр с выпадом
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  image(cls, gender, img => {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, s.w / 2 - sw / 2, tier * 4 * s.h, sw, sh, 0, 0, c.width, c.height);
  });
  return c;
}

/** Портрет: голова и плечи героя в квадрате size x size. */
export function heroPortrait(cls: ClassId, gender: Gender, tier: number, size: number): HTMLCanvasElement {
  const s = sheetOf(cls, gender);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const box = 58; // сторона квадрата в пикселях кадра
  const top = s.h - s.foot - 100; // примерно макушка
  image(cls, gender, img => {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, s.w / 2 - box / 2, tier * 4 * s.h + Math.max(0, top), box, box, 0, 0, size, size);
  });
  return c;
}
