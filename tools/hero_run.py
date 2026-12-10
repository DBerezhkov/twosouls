# Атлас бега героя из листа ChatGPT 6x4 (assets/source/heroes/<герой>_run.png)
# в client/public/assets/heroes/<герой>_run.png, размеры кадра в client/src/game/heroRun.gen.ts.
# Строки листа и атласа: вниз, влево, вправо, вверх (как направления в игре), 6 кадров бега.
# Кадр уменьшаем так, чтобы бегущий герой был ростом с героя в стойке из основного атласа.
# Точка привязки: низ по центру (ноги), по x - центр головы, как в tools/hero_sheets.py.
import json, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/heroes')
OUT = os.path.join(ROOT, 'client/public/assets/heroes')
HEROES = ['knight_m']
STAND_H = 90   # рост героя в стойке в основном атласе, px
PAD = 4

meta = {}
for hero in HEROES:
    im = np.array(Image.open(os.path.join(SRC, hero + '_run.png')).convert('RGBA'))
    im[im[:, :, 3] < 40] = 0  # полупрозрачная дымка фона
    H, W = im.shape[:2]
    cw0, ch0 = W // 6, H // 4
    cells = {}
    heights = []
    for r in range(4):
        for c in range(6):
            cell = im[r * ch0:(r + 1) * ch0, c * cw0:(c + 1) * cw0]
            ys, xs = np.nonzero(cell[:, :, 3])
            top, bot = ys.min(), ys.max()
            heights.append(bot - top)
            _, hx = np.nonzero(cell[top:top + int((bot - top) * 0.35), :, 3])
            cells[(r, c)] = (cell, hx.mean(), bot)
    k = STAND_H / float(np.median(heights))
    # у кадров одной строки общий уровень земли
    base = {r: int(np.median([cells[(r, c)][2] for c in range(6)])) for r in range(4)}
    L = R = U = 0
    for (r, c), (cell, ax, _) in cells.items():
        L = max(L, ax); R = max(R, cell.shape[1] - ax); U = max(U, base[r])
    half = int(max(L, R) * k) + PAD
    cw, ch = half * 2, int(U * k) + PAD * 2
    atlas = Image.new('RGBA', (cw * 6, ch * 4), (0, 0, 0, 0))
    for (r, c), (cell, ax, _) in cells.items():
        fr = Image.fromarray(cell)
        fr = fr.resize((round(fr.width * k), round(fr.height * k)), Image.LANCZOS)
        atlas.alpha_composite(fr, (int(c * cw + half - ax * k), int(r * ch + ch - PAD - base[r] * k)))
    atlas.save(os.path.join(OUT, hero + '_run.png'), optimize=True)
    meta[hero] = {'w': cw, 'h': ch, 'cols': 6, 'foot': PAD}
    print(hero, 'бег: кадр', cw, 'x', ch, 'масштаб', round(k, 3))

ts = ('// Сгенерировано tools/hero_run.py, руками не править.\n'
      '// Атлас бега: строка = направление игры (0 вниз, 1 влево, 2 вправо, 3 вверх), 6 кадров.\n'
      f'export const HERO_RUN: Record<string, {{ w: number; h: number; cols: number; foot: number }}> = {json.dumps(meta)};\n')
open(os.path.join(ROOT, 'client/src/game/heroRun.gen.ts'), 'w').write(ts)
