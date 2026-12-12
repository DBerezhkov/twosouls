# Дом изнутри из картинок Димы (assets/source/house):
#   house.png -> client/public/assets/house/house.jpg (фон, на нём уже кровати, сундук, камин, стол);
#   bed_sleep_m/f.png -> client/public/assets/house/sleep_m/f.png (кровать со спящим, кладётся поверх кровати на фоне);
#   fireplace_sheet.png -> client/public/assets/house/fireplace.png (кадры огня в камине);
#   положение спящих кроватей и огня -> client/src/game/house.gen.ts.
# Координаты в пикселях картинки дома (1447x1087). Карта проходимости дома (16x12 клеток) - в shared/content.ts.
import json, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/house')
OUT = os.path.join(ROOT, 'client/public/assets/house')
os.makedirs(OUT, exist_ok=True)

house = Image.open(os.path.join(SRC, 'house.png')).convert('RGB')
house.save(os.path.join(OUT, 'house.jpg'), quality=90)

# Подогнано по шишкам на столбиках: спящая кровать (картинка 1448x1086) -> верхняя кровать на фоне.
SX, SY, OX, OY = 0.3845, 0.36, -12.7, 212.4
FIX = {'m': (0, 8), 'f': (0, 0)}  # мальчик на своей картинке нарисован чуть выше
BED_DY = 320  # нижняя кровать ниже верхней на столько пикселей фона

meta = {'w': house.width, 'h': house.height, 'bedDy': BED_DY, 'sleep': {}}
for g in ('m', 'f'):
    a = np.array(Image.open(os.path.join(SRC, f'bed_sleep_{g}.png')).convert('RGBA'))
    a[a[:, :, 3] < 200] = 0  # полупрозрачная дымка вокруг
    ys, xs = np.nonzero(a[:, :, 3])
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    im = Image.fromarray(a[y0:y1, x0:x1]).resize((round((x1 - x0) * SX), round((y1 - y0) * SY)), Image.LANCZOS)
    im.save(os.path.join(OUT, f'sleep_{g}.png'), optimize=True)
    meta['sleep'][g] = {'x': round(OX + x0 * SX + FIX[g][0], 1), 'y': round(OY + y0 * SY + FIX[g][1], 1)}
    print(g, im.size, meta['sleep'][g])

# Огонь в камине: из каждого кадра листа fireplace_sheet.png (4x2) берём только внутренность топки
# (огонь, поленья, задняя стенка) и кладём в арку камина на фоне. Камни, полка и корзина остаются с фона.
import cv2
from PIL import ImageDraw, ImageFilter
sheet = np.array(Image.open(os.path.join(SRC, 'fireplace_sheet.png')).convert('RGB'))
SH_ARCH = (117, 197, 272, 335)      # арка в первом кадре листа: лево, верх, право, низ
HO_ARCH = (1100, 302, 1203, 395)    # та же арка на фоне дома
ARCH = [(1101, 395), (1101, 322), (1108, 311), (1122, 304), (1145, 301), (1168, 303), (1186, 311), (1198, 323),
        (1203, 334), (1203, 395)]   # контур проёма на фоне, по нему обрезаем огонь
CELL = sheet.shape[1] / 4
gray = cv2.cvtColor(sheet, cv2.COLOR_RGB2GRAY)
ref = gray[150:380, 40:340]          # камни вокруг арки в первом кадре
fx0, fy0 = HO_ARCH[0] - 2, HO_ARCH[1] - 3
fw, fh = HO_ARCH[2] - HO_ARCH[0] + 5, HO_ARCH[3] - HO_ARCH[1] + 5
mask = Image.new('L', (fw * 4, fh * 4), 0)  # контур с запасом по точности, потом уменьшаем
ImageDraw.Draw(mask).polygon([((x - fx0) * 4, (y - fy0) * 4) for x, y in ARCH], fill=255)
mask = mask.resize((fw, fh), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
mask = np.minimum(np.asarray(mask), np.asarray(mask.filter(ImageFilter.MinFilter(3))))  # мягкий край только внутрь
k = (HO_ARCH[2] - HO_ARCH[0]) / (SH_ARCH[2] - SH_ARCH[0])
frames = []
for i in range(8):
    r, c = divmod(i, 4)
    gx, gy = round(c * CELL), round(r * sheet.shape[0] / 2)
    # сдвиг кадра: где камни вокруг арки совпадают с первым кадром
    win = gray[max(0, gy + 150 - 30):gy + 380 + 30, max(0, gx + 40 - 30):gx + 340 + 30]
    _, _, _, loc = cv2.minMaxLoc(cv2.matchTemplate(win, ref, cv2.TM_CCOEFF_NORMED))
    ox, oy = max(0, gx + 40 - 30) + loc[0] - 40, max(0, gy + 150 - 30) + loc[1] - 150
    # область кадра, которая ляжет в рамку fw x fh на фоне
    sx0 = ox + SH_ARCH[0] - (HO_ARCH[0] - fx0) / k
    sy0 = oy + SH_ARCH[1] - (HO_ARCH[1] - fy0) / k
    part = Image.fromarray(sheet).resize((round(sheet.shape[1] * k), round(sheet.shape[0] * k)), Image.LANCZOS)
    part = np.asarray(part.crop((round(sx0 * k), round(sy0 * k), round(sx0 * k) + fw, round(sy0 * k) + fh)))
    frames.append(np.dstack([part, mask]))
    print('огонь, кадр', i + 1, 'сдвиг в листе', ox - gx, oy - gy)
strip = Image.fromarray(np.hstack(frames).astype(np.uint8), 'RGBA')
strip.save(os.path.join(OUT, 'fireplace.png'), optimize=True)
meta['fireplace'] = {'x': fx0, 'y': fy0, 'w': fw, 'h': fh, 'frames': len(frames)}

ts = ('// Сгенерировано tools/house_assets.py, руками не править.\n'
      '// Дом: размер фона, левый верхний угол кровати со спящим (верхняя кровать) и кадров огня в камине, в пикселях фона.\n'
      f'export const HOUSE = {json.dumps(meta)} as const;\n')
open(os.path.join(ROOT, 'client/src/game/house.gen.ts'), 'w').write(ts)
