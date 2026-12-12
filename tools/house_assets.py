# Дом изнутри из картинок Димы (assets/source/house):
#   house.png -> client/public/assets/house/house.jpg (фон, на нём уже кровати, сундук, камин, стол);
#   bed_sleep_m/f.png -> client/public/assets/house/sleep_m/f.png (кровать со спящим, кладётся поверх кровати на фоне);
#   положение спящих кроватей -> client/src/game/house.gen.ts.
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

ts = ('// Сгенерировано tools/house_assets.py, руками не править.\n'
      '// Дом: размер фона и левый верхний угол кровати со спящим (верхняя кровать) в пикселях фона.\n'
      f'export const HOUSE = {json.dumps(meta)} as const;\n')
open(os.path.join(ROOT, 'client/src/game/house.gen.ts'), 'w').write(ts)
