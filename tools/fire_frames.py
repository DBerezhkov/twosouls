"""Живой костёр в починенной деревне из 10 кадров Димы (assets/source/fire/fire_N.png).

1. Из каждого кадра вырезаем костёр (камни, брёвна, пламя, искры) без белого фона
   и без земли вокруг, выравниваем кадры по камням и складываем в полоску
   client/public/assets/props/fire_anim.png.
2. В картинках деревни (разрушенной, починенной и с кузницей) затираем нарисованное неподвижное
   пламя (client/public/assets/village/village_*.jpg), чтобы оно не торчало
   из-под анимации.
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'source'
OUT = ROOT / 'client' / 'public' / 'assets' / 'props' / 'fire_anim.png'
VILLAGE = ROOT / 'client' / 'public' / 'assets' / 'village'

BOX = (330, 170, 910, 850)              # костёр в исходнике 1254x1254
RING = (620, 691, 282, 152)             # эллипс каменного кольца: центр и полуоси
RING_Y = 560                            # выше этой строки только пламя и искры
SCALE = 118 / 525                       # ширина кольца на фоне / в исходнике
SPOT = (641, 453)                       # центр кольца на фоне деревни 1280x960
PAINTED = (600, 360, 690, 470)          # где на фоне нарисован огонь


def load(i):
    return np.asarray(Image.open(SRC / 'fire' / f'fire_{i}.png').convert('RGB')).astype(np.float32)


def shift_to(ref, img):
    """Сдвиг кадра (dx, dy), при котором камни совпадают с первым кадром."""
    x0, y0, x1, y1 = 360, 700, 880, 830
    r = ref[y0:y1, x0:x1]
    best = (1e18, 0, 0)
    for dy in range(-6, 7):
        for dx in range(-6, 7):
            e = float(np.abs(r - img[y0 + dy:y1 + dy, x0 + dx:x1 + dx]).mean())
            if e < best[0]:
                best = (e, dx, dy)
    return best[1], best[2]


def fill_holes(mask):
    """Маска с залитыми дырками: всё, куда нельзя дойти от края кадра снаружи."""
    m = Image.fromarray(np.pad(mask, 1).astype(np.uint8) * 255, 'L').copy()
    ImageDraw.floodfill(m, (0, 0), 128)
    return (np.asarray(m)[1:-1, 1:-1] != 128).astype(np.float32)


def cutout(img, dx, dy):
    x0, y0, x1, y1 = BOX
    a = img[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    ys = np.arange(y0, y1)[:, None]
    xs = np.arange(x0, x1)[None, :]
    # пламя: у жёлтого и оранжевого зелёный канал сильно выше синего,
    # у бледного ореола на белом фоне разница маленькая
    solid = np.clip((G - B - 30) / 40, 0, 1) * np.clip((R - 150) / 40, 0, 1) * np.clip((R - G + 10) / 10, 0, 1)
    solid = np.maximum(solid, fill_holes(solid > 0.5))
    glow = np.clip((255 - B) / 255, 0, 1) * 0.55 * np.clip((R - 230) / 20, 0, 1) * np.clip((R - G) / 30, 0, 1)
    fire = np.maximum(solid, glow) * np.clip((RING_Y + 10 - ys) / 20, 0, 1)
    fire *= np.clip((190 - np.abs(xs - RING[0])) / 15, 0, 1)  # по бокам трава, не огонь
    # каменное кольцо с брёвнами: эллипс с мягким краем, земля вокруг уходит
    cx, cy, rx, ry = RING
    d = np.sqrt(((xs - cx) / rx) ** 2 + ((ys - cy) / ry) ** 2)
    ring = np.clip((1 - d) * 25, 0, 1)
    alpha = np.maximum(fire, ring)
    rgba = np.dstack([R, G, B, alpha * 255]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def frames():
    ref = load(1)
    out = []
    for i in range(1, 11):
        img = load(i)
        dx, dy = (0, 0) if i == 1 else shift_to(ref, img)
        f = cutout(img, dx, dy)
        out.append(f.resize((round(f.width * SCALE), round(f.height * SCALE)), Image.LANCZOS))
    fw, fh = out[0].size
    sheet = Image.new('RGBA', (fw * len(out), fh))
    for i, f in enumerate(out):
        sheet.paste(f, (i * fw, 0))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT)
    ox = (RING[0] - BOX[0]) * SCALE / fw
    oy = (RING[1] - BOX[1]) * SCALE / fh
    print(f'{OUT.relative_to(ROOT)}: 10 кадров {fw}x{fh}, origin {ox:.3f}, {oy:.3f}')


def village(name):
    """Затираем нарисованный огонь на фоне: всё яркое оранжевое над кольцом."""
    img = Image.open(SRC / 'village' / f'{name}.png').convert('RGB').resize((1280, 960), Image.LANCZOS)
    a = np.asarray(img).copy()
    x0, y0, x1, y1 = PAINTED
    part = a[y0:y1, x0:x1].astype(np.float32)
    R, G, B = part[..., 0], part[..., 1], part[..., 2]
    mask = (((R > 225) & (G - B > 70)) | ((R > 180) & (R - G > 75) & (R - B > 110))).astype(np.uint8) * 255
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    full = np.zeros(a.shape[:2], np.uint8)
    full[y0:y1, x0:x1] = mask
    bgr = cv2.cvtColor(a, cv2.COLOR_RGB2BGR)
    fixed = cv2.inpaint(bgr, full, 5, cv2.INPAINT_TELEA)
    out = VILLAGE / f'{name}.jpg'
    Image.fromarray(cv2.cvtColor(fixed, cv2.COLOR_BGR2RGB)).save(out, quality=92)
    print(f'{out.relative_to(ROOT)}: затёрто {int((full > 0).sum())} пикселей огня')


if __name__ == '__main__':
    frames()
    village('village_ruined')
    village('village_restored')
    village('village_smith')
