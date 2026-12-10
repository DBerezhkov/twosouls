# Собирает атласы героев из листов ChatGPT (assets/source/heroes/*.png) в client/public/assets/heroes/*.png
# и пишет размеры кадров в client/src/game/heroes.gen.ts.
# Атлас: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.
# Кадры воина: стойка, шаг, шаг, замах мечом, выпад, блок щитом, удар щитом. Волшебника: стойка, шаг, шаг, замах, магия.
# Точка привязки кадра: низ по центру (ноги), по x - центр головы.
import json, os
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/heroes')
OUT = os.path.join(ROOT, 'client/public/assets/heroes')
# строки листа по комплектам: [вниз, вправо, вверх, влево или None]
LAYOUT = {
    'knight_m': [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15]],
    'knight_f': [[0, 1, 2, 3], [4, 5, 6, None], [7, 8, 9, 10], [11, 12, 13, None]],
    'mage_m':   [[0, 1, 2, 3], [4, 5, 6, None], [7, 8, 9, None], [10, 11, 12, None]],  # 13-я строка обрезана снизу
    'mage_f':   [[0, 1, 2, 3], [4, 5, 6, None], [7, 8, 9, None], [10, 11, 12, None]],
}
PAD = 4

def runs(v):
    r, s = [], None
    for i, x in enumerate(v):
        if x and s is None: s = i
        if not x and s is not None: r.append((s, i)); s = None
    if s is not None: r.append((s, len(v)))
    return r

def grid(a):
    cols = runs(a.sum(0) > 0)
    sm = np.convolve(a.sum(1).astype(float), np.ones(5) / 5, 'same')
    cuts, y = [0], 60
    while y < len(sm):
        w = sm[y:y + 60]
        if len(w) == 0: break
        m = y + int(np.argmin(w))
        if sm[m] < 0.25 * sm[max(0, m - 60):m + 60].max() or sm[m] == 0: cuts.append(m); y = m + 70
        else: y += 20
    cuts.append(len(sm))
    rows = [(cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1) if a[cuts[i]:cuts[i + 1]].sum() > 2000]
    return cols, rows

def clean(cell):
    """Оставить персонажа (крупнейшую связную область) и мелочь рядом с ним; обрывки соседних строк убрать."""
    al = cell[:, :, 3] > 40
    H, W = al.shape
    lab = np.zeros((H, W), int); best = (0, 0); k = 0
    for y in range(H):
        for x in range(W):
            if al[y, x] and not lab[y, x]:
                k += 1; q = deque([(y, x)]); lab[y, x] = k; n = 0
                while q:
                    cy, cx = q.popleft(); n += 1
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and al[ny, nx] and not lab[ny, nx]:
                            lab[ny, nx] = k; q.append((ny, nx))
                if n > best[1]: best = (k, n)
    keep = lab == best[0]
    ys, xs = np.nonzero(keep)
    near = np.zeros_like(keep)
    near[max(0, ys.min() - 4):ys.max() + 3, max(0, xs.min() - 30):xs.max() + 31] = True
    out = cell.copy()
    out[~(keep | ((lab > 0) & near))] = 0
    return out

meta = {}
for hero, tiers in LAYOUT.items():
    im = np.array(Image.open(os.path.join(SRC, hero + '.png')).convert('RGBA'))
    cols, rows = grid(im[:, :, 3] > 40)
    frames = {}  # (строка листа, столбец) -> (картинка, ax, низ)
    for ri, (y0, y1) in enumerate(rows):
        cells = []
        for ci, (x0, x1) in enumerate(cols):
            cell = clean(im[y0:y1, max(0, x0 - 6):x1 + 6])
            al = cell[:, :, 3] > 40
            ys, xs = np.nonzero(al)
            top, bot = ys.min(), ys.max()
            hy, hx = np.nonzero(al[top:top + int((bot - top) * 0.4)])
            cells.append((cell, hx.mean(), bot))
        base = int(np.median([c[2] for c in cells]))  # у всех кадров строки общий уровень земли
        for ci, (cell, ax, _) in enumerate(cells): frames[(ri, ci)] = (cell, ax, base)
    nc = len(cols)
    L = R = U = 0
    for cell, ax, base in frames.values():
        L = max(L, ax); R = max(R, cell.shape[1] - ax); U = max(U, base)
    half = int(max(L, R)) + PAD
    cw, ch = half * 2, int(U) + PAD * 2
    atlas = Image.new('RGBA', (cw * nc, ch * 16), (0, 0, 0, 0))
    for t, dirs in enumerate(tiers):
        for d in range(4):
            src_row, mirror = dirs[d], False
            if src_row is None: src_row, mirror = dirs[1], True  # нет взгляда влево: зеркалим правый
            for c in range(nc):
                cell, ax, base = frames[(src_row, c)]
                fr = Image.fromarray(cell)
                if mirror: fr = fr.transpose(Image.FLIP_LEFT_RIGHT); ax = cell.shape[1] - ax
                atlas.alpha_composite(fr, (int(c * cw + half - ax), int((t * 4 + d) * ch + ch - PAD - base)))
    atlas.save(os.path.join(OUT, hero + '.png'), optimize=True)
    meta[hero] = {'w': cw, 'h': ch, 'cols': nc, 'foot': PAD}
    print(hero, 'кадр', cw, 'x', ch, 'кадров в строке', nc)

ts = ('// Сгенерировано tools/hero_sheets.py, руками не править.\n'
      '// Атлас героя: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.\n'
      f'export const HERO_SHEETS: Record<string, {{ w: number; h: number; cols: number; foot: number }}> = {json.dumps(meta)};\n')
open(os.path.join(ROOT, 'client/src/game/heroes.gen.ts'), 'w').write(ts)
