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
# листы, где стойка в строке «вправо» нарисована лицом влево: стойку вправо берём из отдельной картинки
# (посох в правой руке, зеркало стойки «влево» переложило бы его в левую)
IDLE_RIGHT = {'mage_m': 'mage_m_idle_right.png'}
PAD = 4
# Шаг из PixelLab (assets/source/heroes/pixellab/<папка>/walk_<сторона>_<0..n-1>.png, стойка ref_<сторона>.png):
# герой -> {комплект: папка}. Кадры встают столбцами COLS..COLS+n-1 в строки этого комплекта, n - сколько кадров в папке.
PL_DIR = os.path.join(SRC, 'pixellab')
PL_WALK = {'knight_m': {0: 'knight_m', 1: 'knight_m_armor'}, 'knight_f': {0: 'knight_f'}, 'mage_f': {0: 'mage_f'}, 'mage_m': {0: 'mage_m'}}
PL_SIDE = ['south', 'east', 'north', 'west']  # направление атласа -> сторона PixelLab

def load_pl(hero):
    """Кадры шага PixelLab: {(направление, i): (картинка, x головы)}, масштаб, низ строки."""
    ref = np.array(Image.open(os.path.join(PL_DIR, hero, 'ref_south.png')).convert('RGBA'))
    ys = np.nonzero(ref[:, :, 3] > 0)[0]
    k = STAND_H / float(ys.max() - ys.min())
    cells, base = {}, {}
    for d, side in enumerate(PL_SIDE):
        bots = []
        n = len([f for f in os.listdir(os.path.join(PL_DIR, hero)) if f.startswith(f'walk_{side}_')])
        for i in range(n):
            a = np.array(Image.open(os.path.join(PL_DIR, hero, f'walk_{side}_{i}.png')).convert('RGBA'))
            ys, xs = np.nonzero(a[:, :, 3] > 0)
            a = a[:, xs.min():xs.max() + 1]  # пустые поля холста по бокам не нужны
            top, bot = ys.min(), ys.max()
            _, hx = np.nonzero(a[top:top + int((bot - top) * 0.35), :, 3] > 0)
            cells[(d, i)] = (a, hx.mean()); bots.append(bot)
        base[d] = int(np.median(bots))
    top = min(np.nonzero(c[:, :, 3] > 0)[0].min() for c, _ in cells.values())  # и пустое небо сверху
    cells = {key: (c[top:], ax) for key, (c, ax) in cells.items()}
    base = {d: b - top for d, b in base.items()}
    return cells, k, base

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
    if name in IDLE_RIGHT:  # подогнать по росту стойки «влево» и поставить на ту же землю
        ref, _, bot = cells[(2, 0)]
        ys = np.nonzero(ref[:, :, 3] > 0)[0]
        im = Image.open(os.path.join(SRC, IDLE_RIGHT[name])).convert('RGBA')
        im = np.array(im.resize((round(im.width * (bot - ys.min() + 1) / im.height), bot - ys.min() + 1), Image.LANCZOS))
        cell = np.zeros((ref.shape[0], im.shape[1], 4), np.uint8); cell[ys.min():bot + 1] = im
        _, hx = np.nonzero(im[:int(im.shape[0] * 0.35), :, 3] > 0)
        cells[(3, 0)] = (cell, hx.mean(), bot)
    k = STAND_H / float(np.median(heights))
    base = {r: int(np.median([cells[(r, c)][2] for c in range(COLS)])) for r in range(ROWS)}  # общий уровень земли строки
    return cells, k, base

meta = {}
for hero in HEROES:
    sheets = [load(hero + suffix) for suffix in TIERS]
    pls = {t: load_pl(d) for t, d in PL_WALK.get(hero, {}).items()}
    pl_n = {t: len(pl[0]) // 4 for t, pl in pls.items()}
    cols = COLS + max(pl_n.values(), default=0)
    L = R = U = 0
    for cells, k, base in sheets:
        for (r, c), (cell, ax, _) in cells.items():
            L = max(L, ax * k); R = max(R, (cell.shape[1] - ax) * k); U = max(U, base[r] * k)
    for pl in pls.values():
        for (d, i), (cell, ax) in pl[0].items():
            L = max(L, ax * pl[1]); R = max(R, (cell.shape[1] - ax) * pl[1]); U = max(U, pl[2][d] * pl[1])
    half = int(max(L, R)) + PAD
    cw, ch = half * 2, int(U) + PAD * 2
    atlas = Image.new('RGBA', (cw * cols, ch * 4 * len(TIERS)), (0, 0, 0, 0))
    for t, (cells, k, base) in enumerate(sheets):
        for d in range(4):
            r = SRC_ROW[d]
            for c in range(COLS):
                cell, ax, _ = cells[(r, c)]
                fr = Image.fromarray(cell)
                fr = fr.resize((round(fr.width * k), round(fr.height * k)), Image.LANCZOS)
                atlas.alpha_composite(fr, (int(c * cw + half - ax * k), int((t * 4 + d) * ch + ch - PAD - base[r] * k)))
    for t, (cells, k, base) in pls.items():
        for (d, i), (cell, ax) in cells.items():
            fr = Image.fromarray(cell)
            fr = fr.resize((round(fr.width * k), round(fr.height * k)), Image.LANCZOS)
            atlas.alpha_composite(fr, (int((COLS + i) * cw + half - ax * k), int((t * 4 + d) * ch + ch - PAD - base[d] * k)))
    atlas.save(os.path.join(OUT, hero + '.png'), optimize=True)
    meta[hero] = {'w': cw, 'h': ch, 'cols': cols, 'foot': PAD}
    if pls: meta[hero]['walk'] = {t: pl_n[t] for t in sorted(pls)}
    print(hero, 'кадр', cw, 'x', ch)

ts = ('// Сгенерировано tools/hero_sheets.py, руками не править.\n'
      '// Атлас героя: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.\n'
      '// Комплект 0 - до сундука, 1 - со снаряжением. walk: комплект -> сколько кадров шага из PixelLab после 7 обычных.\n'
      f'export const HERO_SHEETS: Record<string, {{ w: number; h: number; cols: number; foot: number; walk?: Record<number, number> }}> = {json.dumps(meta)};\n')
open(os.path.join(ROOT, 'client/src/game/heroes.gen.ts'), 'w').write(ts)
