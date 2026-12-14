// Спрайты героев из атласов client/public/assets/heroes/<герой>_<комплект>.png (собирает tools/hero_sheets.py).
import type { ClassId, Gender, SlotId } from '../../../shared/config.ts';
import { HERO_SHEETS, type HeroAnim } from './heroes.gen.ts';

/** Размер героя в мире: кадр рисуется в этом масштабе (герой примерно 45 px ростом). */
export const HERO_SCALE = 0.92;
/** Во сколько раз герой больше исходного размера 0.46: под него масштабируем позы, нарисованные кодом. */
export const HERO_K = HERO_SCALE / 0.46;
/** Кадров в секунду: бег (как в присланных Диме GIF, 90 мс), дыхание в стойке. */
export const RUN_FPS = 11, IDLE_FPS = 3;
/** Сколько длится анимация удара, мс. */
export const ATTACK_MS = 500;

export const heroKey = (cls: ClassId, gender: Gender, tier: number) => `hero_${cls}_${gender}_${tier}`;
export const heroUrl = (cls: ClassId, gender: Gender, tier: number) => `assets/heroes/${cls}_${gender}_${tier}.png`;
export const sheetOf = (cls: ClassId, gender: Gender) => HERO_SHEETS[`${cls}_${gender}`];

/** Комплект: 0 - рубаха (до сундука), 1 - снаряжение из сундука, 2 - улучшенное у кузнеца, 3 - адское.
 *  Смотрим на броню у рыцаря и мантию у волшебника: их ступень и есть вид героя. */
export function heroTier(cls: ClassId, equip: Partial<Record<SlotId, number>>): number {
  const t = equip[cls === 'knight' ? 'armor' : 'robe'];
  return t === undefined ? 0 : 1 + Math.min(2, Math.max(0, t));
}

/** Кадры комплекта для направления игры (0 вниз, 1 влево, 2 вправо, 3 вверх). */
export const heroAnim = (cls: ClassId, gender: Gender, tier: number, dir: number): HeroAnim => sheetOf(cls, gender).tiers[tier].dirs[dir];
/** Кадр героя на лавке у костра или undefined, если у комплекта такого нет (рубаха). */
export const heroSit = (cls: ClassId, gender: Gender, tier: number, side: 'left' | 'right' | 'bottom') => sheetOf(cls, gender).tiers[tier].sit[side];

// ---------- для HTML (меню, лобби, портреты) ----------

const images = new Map<string, HTMLImageElement>();

function image(cls: ClassId, gender: Gender, tier: number, onReady: (img: HTMLImageElement) => void) {
  const key = heroKey(cls, gender, tier);
  let img = images.get(key);
  if (!img) { img = new Image(); img.src = heroUrl(cls, gender, tier); images.set(key, img); }
  if (img.complete && img.naturalWidth) onReady(img);
  else img.addEventListener('load', () => onReady(img!), { once: true });
}

/** Левый верхний угол первого кадра стойки лицом к зрителю в атласе. */
function frontXY(cls: ClassId, gender: Gender, tier: number) {
  const s = sheetOf(cls, gender), i = s.tiers[tier].dirs[0].idle[0];
  return { x: (i % s.cols) * s.w, y: Math.floor(i / s.cols) * s.h };
}

/** Герой лицом к зрителю на canvas. k - масштаб кадра. */
export function heroFrontCanvas(cls: ClassId, gender: Gender, tier: number, k: number): HTMLCanvasElement {
  const s = sheetOf(cls, gender), p = frontXY(cls, gender, tier);
  const c = document.createElement('canvas');
  c.width = Math.round(s.w * k); c.height = Math.round(s.h * k);
  image(cls, gender, tier, img => {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, p.x, p.y, s.w, s.h, 0, 0, c.width, c.height);
  });
  return c;
}

/** Портрет: голова и плечи героя в квадрате size x size. */
export function heroPortrait(cls: ClassId, gender: Gender, tier: number, size: number): HTMLCanvasElement {
  const s = sheetOf(cls, gender), p = frontXY(cls, gender, tier);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const box = 58; // сторона квадрата в пикселях кадра
  const top = s.h - s.foot - 96; // примерно макушка (рост в стойке 90)
  image(cls, gender, tier, img => {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, p.x + s.w / 2 - box / 2, p.y + Math.max(0, top), box, box, 0, 0, size, size);
  });
  return c;
}
