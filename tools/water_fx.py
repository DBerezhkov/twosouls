# Точки воды озера для живой воды в игре (client/src/game/water.gen.ts); ручей деревни - tools/village_anim.py.
# Озеро: клетки «~» карты, окружённые водой со всех сторон, и на картинке там действительно вода.
# Запуск: python3 tools/water_fx.py
import json, os, re
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STEP = 6  # шаг сетки точек, px фона

def img(key):
    return np.array(Image.open(os.path.join(ROOT, 'client/public/assets', key + '.jpg')).convert('RGB')).astype(int)

def lake():
    src = open(os.path.join(ROOT, 'shared/content.ts')).read()
    i = src.index('  lake: {'); j = src.index('map: [', i); k = src.index('],', j)
    rows = re.findall(r"'([^']*)'", src[j:k])
    a = img('lake/lake')
    pts = []
    for ty, row in enumerate(rows):
        for tx, ch in enumerate(row):
            if ch != '~': continue
            if any(not (0 <= ty + dy < len(rows) and 0 <= tx + dx < len(row) and rows[ty + dy][tx + dx] == '~')
                   for dx in (-1, 0, 1) for dy in (-1, 0, 1)): continue
            x, y = tx * 32 + 16, ty * 32 + 16
            r, g, b = a[y, x]
            if b > r + 15: pts.append([x, y])
    return pts

l = lake()
print('озеро', len(l), 'клеток')
ts = ('// Сгенерировано tools/water_fx.py, руками не править.\n'
      '// Озеро: центры клеток открытой воды в px фона озера.\n'
      f'export const LAKE: [number, number][] = {json.dumps(l)};\n')
open(os.path.join(ROOT, 'client/src/game/water.gen.ts'), 'w').write(ts)
