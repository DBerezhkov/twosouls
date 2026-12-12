# Собирает атласы героев из листов ChatGPT (assets/source/heroes/*.png) в client/public/assets/heroes/*.png
# и пишет размеры кадров в client/src/game/heroes.gen.ts.
# Лист: сетка 7x4, строки: вниз, вверх, влево, вправо; столбцы: стойка, 4 шага, удар (меч/магия), щит/жест.
# Атлас: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), 7 кадров в строке.
# Комплект 0 - до сундука, 1 - со снаряжением.
# Кадр уменьшаем так, чтобы герой в стойке был ростом STAND_H.
# Точка привязки кадра: низ по центру (ноги), по x - центр головы.
import json, os
import numpy as np
from PIL import Image
import cv2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/heroes')
OUT = os.path.join(ROOT, 'client/public/assets/heroes')
HEROES = ['knight_m', 'knight_f', 'mage_m', 'mage_f']
# комплекты: <герой>_plain.png - до сундука (рубаха), <герой>.png - со снаряжением
TIERS = ['_plain', '']
# порог прозрачности: у листов воина полупрозрачный светлый фон, у остальных лёгкая дымка
ALPHA = {'knight_m': 235, 'knight_m_plain': 240}
COLS, ROWS = 7, 4
SRC_ROW = [0, 3, 1, 2]  # строка атласа (вниз, вправо, вверх, влево) -> строка листа
STAND_H = 90
PAD = 4

def split_row(strip, th):
    """Разрезать строку листа на COLS кадров: тела = 7 крупнейших областей слева направо,
    остальные куски (вспышка магии, след меча) достаются ближайшему телу, даже если залезли в соседнюю клетку."""
    strip = strip.copy()
    strip[strip[:, :, 3] < th] = 0
    al = strip[:, :, 3] > 0
    n, lab, stats, _ = cv2.connectedComponentsWithStats(al.astype(np.uint8), connectivity=4)
    n -= 1
    sizes = stats[:, cv2.CC_STAT_AREA].copy(); sizes[0] = 0
    xspan = lambda i: (stats[i, cv2.CC_STAT_LEFT], stats[i, cv2.CC_STAT_LEFT] + stats[i, cv2.CC_STAT_WIDTH])
    bodies = sorted(np.argsort(sizes)[::-1][:COLS], key=lambda i: stats[i, cv2.CC_STAT_LEFT])  # 7 крупнейших слева направо
    owner = {b: c for c, b in enumerate(bodies)}
    for i in range(1, n + 1):
        if i in owner or sizes[i] < 40: continue  # мелкие крошки дымки убираем
        x0, x1 = xspan(i)
        def gap(c):
            b0, b1 = xspan(bodies[c])
            return max(0, b0 - x1, x0 - b1)
        owner[i] = min(range(COLS), key=gap)
    out = []
    for c in range(COLS):
        keep = np.isin(lab, [i for i, o in owner.items() if o == c])
        ys, xs = np.nonzero(keep)
        x0, x1 = xs.min(), xs.max() + 1
        cell = strip[:, x0:x1].copy(); cell[~keep[:, x0:x1]] = 0
        out.append((cell, lab[:, x0:x1] == bodies[c]))
    return out

def load(name):
    """Кадры листа: {(строка листа, столбец): (картинка, x головы, низ)}, масштаб до роста STAND_H, уровень земли строк."""
    im = np.array(Image.open(os.path.join(SRC, name + '.png')).convert('RGBA'))
    ch0 = im.shape[0] / ROWS
    cells, heights = {}, []
    for r in range(ROWS):
        for c, (cell, body) in enumerate(split_row(im[round(r * ch0):round((r + 1) * ch0)], ALPHA.get(name, 120))):
            ys, xs = np.nonzero(body)
            top, bot = ys.min(), ys.max()
            if c == 0: heights.append(bot - top)
            _, hx = np.nonzero(body[top:top + int((bot - top) * 0.35)])
            cells[(r, c)] = (cell, hx.mean(), bot)
    k = STAND_H / float(np.median(heights))
    base = {r: int(np.median([cells[(r, c)][2] for c in range(COLS)])) for r in range(ROWS)}  # общий уровень земли строки
    return cells, k, base

meta = {}
for hero in HEROES:
    sheets = [load(hero + suffix) for suffix in TIERS]
    L = R = U = 0
    for cells, k, base in sheets:
        for (r, c), (cell, ax, _) in cells.items():
            L = max(L, ax * k); R = max(R, (cell.shape[1] - ax) * k); U = max(U, base[r] * k)
    half = int(max(L, R)) + PAD
    cw, ch = half * 2, int(U) + PAD * 2
    atlas = Image.new('RGBA', (cw * COLS, ch * 4 * len(TIERS)), (0, 0, 0, 0))
    for t, (cells, k, base) in enumerate(sheets):
        for d in range(4):
            r = SRC_ROW[d]
            for c in range(COLS):
                cell, ax, _ = cells[(r, c)]
                fr = Image.fromarray(cell)
                fr = fr.resize((round(fr.width * k), round(fr.height * k)), Image.LANCZOS)
                atlas.alpha_composite(fr, (int(c * cw + half - ax * k), int((t * 4 + d) * ch + ch - PAD - base[r] * k)))
    atlas.save(os.path.join(OUT, hero + '.png'), optimize=True)
    meta[hero] = {'w': cw, 'h': ch, 'cols': COLS, 'foot': PAD}
    print(hero, 'кадр', cw, 'x', ch)

ts = ('// Сгенерировано tools/hero_sheets.py, руками не править.\n'
      '// Атлас героя: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.\n'
      '// Комплект 0 - до сундука, 1 - со снаряжением.\n'
      f'export const HERO_SHEETS: Record<string, {{ w: number; h: number; cols: number; foot: number }}> = {json.dumps(meta)};\n')
open(os.path.join(ROOT, 'client/src/game/heroes.gen.ts'), 'w').write(ts)
