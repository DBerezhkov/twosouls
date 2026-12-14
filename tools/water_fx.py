# Точки воды на фонах для живой воды в игре (client/src/game/water.gen.ts).
# Ручей в отстроенной деревне: голубые пиксели внизу слева; у каждой точки направление течения
# (канал сверху слева течёт к водопаду, водопад вниз, нижний поток вправо-вниз).
# Озеро: клетки «~» карты, окружённые водой со всех сторон, и на картинке там действительно вода.
# Запуск: python3 tools/water_fx.py
import json, os, re
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STEP = 6  # шаг сетки точек, px фона

def img(key):
    return np.array(Image.open(os.path.join(ROOT, 'client/public/assets', key + '.jpg')).convert('RGB')).astype(int)

def stream():
    a = img('village/village_restored')
    pts = []
    for y in range(700, a.shape[0], STEP):
        for x in range(0, 420, STEP):
            r, g, b = a[y, x]
            fall = 50 <= x <= 118 and 755 <= y <= 865 and min(r, g, b) > 170  # белая вода водопада
            if not (fall or (b > r + 35 and b > 110 and g > r)): continue
            fx, fy = (0, 1) if fall else (1, 0.6) if (y < 805 and x < 60) else (1, 0.38)
            pts.append([x, y, fx, fy, 1 if fall else 0])
    return pts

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

s, l = stream(), lake()
print('ручей', len(s), 'точек; озеро', len(l), 'клеток')
ts = ('// Сгенерировано tools/water_fx.py, руками не править.\n'
      '// Ручей: [x, y, течение x, течение y, 1 - водопад] в px фона деревни; озеро: центры клеток открытой воды в px фона озера.\n'
      f'export const STREAM: [number, number, number, number, number][] = {json.dumps(s)};\n'
      f'export const LAKE: [number, number][] = {json.dumps(l)};\n')
open(os.path.join(ROOT, 'client/src/game/water.gen.ts'), 'w').write(ts)
