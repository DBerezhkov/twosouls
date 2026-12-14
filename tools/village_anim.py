# Живая деревня: кадры бурного ручья и флагов на ветру из пикселей самих фонов отстроенной деревни.
# Ручей: нарисованная вода течёт по полю течения (приём flow map: два слоя со сдвигом в полпериода,
# перетекают друг в друга), сверху буруны и пена из шума, который несёт тем же течением.
# Флаги: волна идёт от древка, верхний край закреплён, низ колышется сильнее; складки бегут светом и тенью.
# Кадры зациклены. Пишет client/public/assets/village/anim_<фон>_<что>.png и client/src/game/village.gen.ts.
# Запуск: python3 tools/village_anim.py
import json, os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'client/public/assets')
BACKDROPS = ['village_restored', 'village_smith']
N = 16  # кадров в цикле
rng = np.random.default_rng(7)


def bilinear(img, x, y):
    """img[h, w, c] в дробных точках x, y (за краем берётся край)."""
    h, w = img.shape[:2]
    x = np.clip(x, 0, w - 1.001); y = np.clip(y, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    a = img[y0, x0]; b = img[y0, x0 + 1]; c = img[y0 + 1, x0]; d = img[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def noise(h, w, sy, sx, octaves=3):
    """Гладкий шум 0..1: случайная сетка, растянутая в sy x sx раз, несколько октав."""
    out = np.zeros((h, w)); amp = 1; tot = 0
    for o in range(octaves):
        gh, gw = max(2, int(h / sy * 2 ** o)), max(2, int(w / sx * 2 ** o))
        g = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += np.asarray(g) / 255 * amp; tot += amp; amp *= 0.5
    out /= tot
    return (out - out.min()) / (out.max() - out.min())


def fill_outside(rgb, mask, it=60):
    """Цвета воды растекаются за её край, чтобы сдвинутая выборка у берега не тянула камни и траву."""
    c = rgb * mask[..., None]; m = mask.astype(float).copy()
    for _ in range(it):
        cs = sum(np.roll(c, s, a) for s in (1, -1) for a in (0, 1))
        ms = sum(np.roll(m, s, a) for s in (1, -1) for a in (0, 1))
        new = (ms > 0) & (m == 0)
        c[new] = cs[new] / ms[new][:, None]; m[new] = 1
    return c


def sheet(frames, cols=4):
    h, w = frames[0].shape[:2]; rows = (len(frames) + cols - 1) // cols
    out = np.zeros((rows * h, cols * w, 4), np.uint8)
    for i, f in enumerate(frames): out[(i // cols) * h:(i // cols + 1) * h, (i % cols) * w:(i % cols + 1) * w] = f
    return Image.fromarray(out)


def stream(a):
    X0, Y0, X1, Y1 = 0, 700, 430, 960
    rgb = a[Y0:Y1, X0:X1].astype(float); h, w = rgb.shape[:2]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    yy, xx = np.mgrid[Y0:Y1, X0:X1].astype(float)
    fall = (xx >= 38) & (xx <= 108) & (yy >= 758) & (yy <= 845)
    pool = (xx >= 30) & (xx <= 120) & (yy >= 830) & (yy <= 878)
    water = (b > r + 35) & (b > 110) & (g > r)
    white = (np.minimum(np.minimum(r, g), b) > 165) & (fall | pool)
    mask = water | white
    m = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))) / 255
    # поле течения: канал сверху слева к водопаду, водопад вниз, нижний поток вправо-вниз;
    # границы зон размыты, иначе на стыках видны прямоугольные швы
    blur = lambda v, r: np.asarray(Image.fromarray((np.clip(v, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))) / 255
    wf = blur(fall.astype(float), 6); wp = blur(pool.astype(float), 8)
    canal = ((yy < 792) & (xx < 62)).astype(float)
    fx = (1 - wf) * 1.0; fy = wf * 1.0 + (1 - wf) * blur(canal * 0.9 + (1 - canal) * 0.33, 6)
    n = np.hypot(fx, fy); fx /= n; fy /= n
    L = 40 + 22 * wf  # путь за цикл, px: водопад быстрее
    src = fill_outside(rgb, mask)
    foamS = noise(h, w, 4, 12, 4); foamF = noise(h, w, 16, 3)
    foam_src = foamF * wf + foamS * (1 - wf) + 0.25 * wp
    shade = noise(h, w, 6, 10)
    frames = []
    for k in range(N):
        t1 = k / N; t2 = (t1 + 0.5) % 1; wgt = abs(2 * t1 - 1)
        def adv(img, t):
            return bilinear(img, xx - X0 - fx * L * t, yy - Y0 - fy * L * t)
        col = adv(src, t1) * wgt + adv(src, t2) * (1 - wgt)
        f = (adv(foam_src[..., None], t1) * wgt + adv(foam_src[..., None], t2) * (1 - wgt))[..., 0]
        s = (adv(shade[..., None], t1) * wgt + adv(shade[..., None], t2) * (1 - wgt))[..., 0]
        col *= (0.82 + 0.36 * s)[..., None]  # бегущие тени и блики глубины
        fa = np.clip((f - (0.56 - 0.14 * np.maximum(wf, wp))) * 5, 0, 0.92)  # буруны и пена
        col = col * (1 - fa[..., None]) + np.array([240, 250, 255]) * fa[..., None]
        out = np.dstack([np.clip(col, 0, 255), m * 255]).astype(np.uint8)
        frames.append(out)
    return (X0, Y0, w, h), frames


def flag(a, box, keep, top_fixed=True, amp=2.2, waves=0.11):
    """Полотнище в box (x0, y0, x1, y1), keep(rgb) -> маска ткани. Верх закреплён, волна идёт слева направо."""
    x0, y0, x1, y1 = box; P = 4
    X0, Y0 = x0 - P, y0 - P
    rgb = a[Y0:y1 + P, X0:x1 + P].astype(float); h, w = rgb.shape[:2]
    mask = keep(rgb).astype(float)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    hang = np.clip((yy - P) / (y1 - y0), 0, 1) ** 1.2  # у крепления не двигается
    src = np.dstack([rgb, mask * 255])
    frames = []
    for k in range(N):
        ph = 2 * np.pi * k / N - (xx - P) * waves - (yy - P) * 0.05
        dx = amp * hang * np.sin(ph); dy = amp * 0.5 * hang * np.cos(ph)
        o = bilinear(src, xx - dx, yy - dy)
        o[..., :3] *= (1 + 0.16 * hang * np.cos(ph + 0.8))[..., None]  # складки светом и тенью
        frames.append(np.clip(o, 0, 255).astype(np.uint8))
    return (X0, Y0, w, h), frames


def red(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return ((r > 120) & (r > g + 45) & (r > b + 40)) | ((r > 150) & (g > 120) & (b < 90))  # красное и жёлтые ромбы


def cloth(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (r > 165) & (g > 140) & (r >= b + 12) & (r - b < 90)


gen = {}
for bg in BACKDROPS:
    a = np.asarray(Image.open(os.path.join(ASSETS, 'village', bg + '.jpg')).convert('RGB'))
    items = []
    for name, (geo, frames), fps in [
        ('stream', stream(a), 14),
        ('flagGate', flag(a, (606, 662, 694, 722), red), 9),
        ('flagHouse', flag(a, (564, 170, 642, 242), cloth, amp=1.8, waves=0.09), 7),
    ]:
        key = f'anim_{bg}_{name}'
        sheet(frames).save(os.path.join(ASSETS, 'village', key + '.png'), optimize=True)
        x, y, w, h = geo
        items.append({'key': key, 'x': x, 'y': y, 'w': w, 'h': h, 'frames': N, 'fps': fps, 'cols': 4})
        print(key, w, h)
    gen[f'village/{bg}'] = items

ts = ('// Сгенерировано tools/village_anim.py, руками не править.\n'
      '// Анимации поверх фона деревни: ключ фона -> листы кадров (x, y - левый верхний угол в px фона).\n'
      'export interface BackdropAnim { key: string; x: number; y: number; w: number; h: number; frames: number; fps: number; cols: number }\n'
      f'export const BACKDROP_ANIMS: Record<string, BackdropAnim[]> = {json.dumps(gen)};\n')
open(os.path.join(ROOT, 'client/src/game/village.gen.ts'), 'w').write(ts)
