# Вырезает кроны из фона опушки в отдельные PNG с мягкой маской (для лёгкого качания листвы в игре).
# Запуск: python3 tools/forest_leaves.py  (координаты печатаются для shared/content.ts, edge.foliage)
from PIL import Image, ImageFilter
import numpy as np, json
D = 'client/public/assets/forest/'
bg = np.array(Image.open(D + 'forest_edge.jpg').convert('RGB')).astype(float)
H, W, _ = bg.shape
# центр x, y и радиусы эллипса кроны в пикселях фона 1920x832
crowns = [(420, 95, 205, 115), (860, 35, 230, 85), (1655, 135, 270, 165), (130, 505, 165, 115),
          (410, 680, 75, 60), (1560, 720, 85, 60), (1120, 190, 70, 40), (600, 495, 60, 42), (680, 190, 50, 50), (110, 25, 120, 60)]
out = []
for i, (cx, cy, rx, ry) in enumerate(crowns):
    x0, y0 = max(0, cx - rx - 8), max(0, cy - ry - 8)
    x1, y1 = min(W, cx + rx + 8), min(H, cy + ry + 8)
    crop = bg[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    ell = np.clip((1.0 - d) / 0.35, 0, 1)
    r, g, b = crop[..., 0], crop[..., 1], crop[..., 2]
    leaf = np.clip((g - np.maximum(r * 0.85, b) - 5) / 25, 0, 1)  # зелёное = листва, ствол не двигаем
    m = Image.fromarray((ell * leaf * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(2))
    img = Image.fromarray(crop.astype('uint8')).convert('RGBA'); img.putalpha(m)
    img.save(f'{D}leaves_{i}.png', optimize=True)
    out.append({'key': f'forest/leaves_{i}', 'x': int(x0), 'y': int(y0)})
print(json.dumps(out, ensure_ascii=False))
