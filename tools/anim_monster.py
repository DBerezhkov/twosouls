# Анимированный монстр из атласа Димы: строки - направления, в строке кадры (стойка, шаг, удар).
# Выход: client/public/assets/monsters/<вид>.png - 4 строки по направлениям игры (0 вниз, 1 влево, 2 вправо, 3 вверх)
# по N кадров, и запись в client/src/game/monsters_anim.gen.ts (размер кадра, ноги, масштаб, номера кадров анимаций).
# Нет строки «вверх» - берётся строка «вниз». Размер: самая длинная сторона первого кадра «влево» = SIZE px мира.
# Запуск: python3 tools/anim_monster.py
import json
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_K = 2  # атлас вдвое крупнее, в игре масштаб 1/OUT_K
PAD = 2
def S(kind, rows, n, size, anim=None, **kw):
    """Лист assets/source/monsters/<вид>_anim.png: rows - ряды листа для направлений игры (вниз, влево, вправо, вверх)."""
    return dict(src=f'assets/source/monsters/{kind}_anim.png', rows=rows, n=n, size=size,
                anim=anim or {'idle': [0], 'walk': [0, 1, 2, 3], 'attack': [4, 5]}, **kw)


SHEETS = {
    # Большой краб (босс озера): ряды вниз, влево, вправо; 10 кадров: 2 стойка, 4 шаг, 4 удар (замах, удар, пыль)
    'bigCrab': dict(src='assets/source/monsters/bigCrab_anim.png', rows=[0, 1, 2, 0], n=10, size=100,
                    anim={'idle': [0, 1], 'walk': [2, 3, 4, 5], 'attack': [6, 7, 8, 9]}),
    # Пещерная крыса: ряды вниз, влево, вправо, вверх; 6 кадров: 4 шаг, присела, укус (между кадрами чёрточки-разделители)
    'caveRat': dict(src='assets/source/monsters/caveRat_anim.png', rows=[0, 1, 2, 3], n=6, size=60,
                    anim={'idle': [0], 'walk': [0, 1, 2, 3], 'attack': [4, 5]}),
    # Зелёный слизень: ряды вниз, вправо, влево, вверх (волна удара во 2 ряду бьёт вправо); 7 кадров: 5 перекат, сжался, волна
    'caveSlime': dict(src='assets/source/monsters/caveSlime_anim.png', rows=[0, 2, 1, 3], n=7, size=42, norm=False,
                      anim={'idle': [0, 4], 'walk': [0, 1, 2, 3, 4], 'attack': [5, 6]}),
    # листы 2026-12-13 (вечер): 6 кадров = 4 шаг + 2 удар, если не сказано иное; grid - ряды слиплись, режем по высоте
    'caveGoblin': S('caveGoblin', [0, 1, 2, 3], 8, 56, {'idle': [0], 'walk': [0, 1, 2, 3, 4], 'attack': [5, 6, 7]}),
    'goblinElite': S('goblinElite', [0, 1, 2, 3], 7, 80, {'idle': [0], 'walk': [0, 1, 2, 3, 4], 'attack': [5, 6]}),
    'goblinArcher': S('goblinArcher', [0, 2, 3, 1], 6, 56),
    'goblinKing': S('goblinKing', [0, 2, 3, 1], 6, 112),
    'goblinWarrior': S('goblinWarrior', [0, 2, 1, 3], 6, 68),
    'campArcher': S('campArcher', [0, 2, 1, 3], 6, 58),
    'goblinGuard': S('goblinGuard', [0, 1, 2, 3], 6, 74, grid=4),
    'wolf': S('wolf', [0, 2, 1, 3], 6, 70),
    'direWolf': S('direWolf', [0, 2, 1, 3], 6, 82),
    'spider': S('spider', [0, 2, 1, 3], 6, 64),
    'spiderQueen': S('spiderQueen', [0, 2, 1, 3], 6, 132),
    'skeleton': S('skeleton', [0, 1, 2, 3], 6, 96, grid=4),
    'skeletonWarrior': S('skeletonWarrior', [0, 1, 2, 3], 6, 100),
    'ghost': S('ghost', [0, 1, 2, 3], 6, 88),
    'risenKnight': S('risenKnight', [0, 1, 2, 3], 6, 118, grid=4),
}


def runs(v, gap):
    out, s, g, e = [], None, 0, 0
    for i, x in enumerate(v):
        if x:
            if s is None: s = i
            g, e = 0, i
        elif s is not None:
            g += 1
            if g > gap: out.append([s, e]); s = None
    if s is not None: out.append([s, e])
    return out


def frames_of(a, n, grid=0):
    """Ряды атласа и кадры в каждом: полосы по прозрачности (grid - ровно столько рядов по высоте листа),
    слипшиеся кадры делятся по самому узкому месту."""
    al = a[..., 3] > 40
    if grid:
        hh = a.shape[0] / grid
        bands = []
        for i in range(grid):  # внутри своей полосы - по краям рисунка
            y0, y1 = round(i * hh), round((i + 1) * hh) - 1
            ys = np.nonzero(al[y0:y1 + 1].any(1))[0]
            bands.append([y0 + ys.min(), y0 + ys.max()])
    else:
        bands = runs(al.any(1), 15)
    rows = []
    for y0, y1 in bands:
        prof = al[y0:y1 + 1].sum(0)
        cols = [c for c in runs(prof > 0, 3) if c[1] - c[0] >= 10]  # тонкие линии-разделители не кадры
        med = float(np.median([c[1] - c[0] for c in cols]))
        cols = [c for c in cols if c[1] - c[0] >= 0.35 * med]  # летящая стрела и прочие обрывки не кадры
        while len(cols) < n:  # самый широкий кусок пополам по минимуму профиля в средней трети
            i = max(range(len(cols)), key=lambda k: cols[k][1] - cols[k][0])
            c0, c1 = cols[i]; w = c1 - c0
            cut = c0 + w // 3 + int(np.argmin(prof[c0 + w // 3:c1 - w // 3]))
            cols[i:i + 1] = [[c0, cut], [cut + 1, c1]]
        rows.append([(y0, y1, c0, c1) for c0, c1 in cols[:n]])
    return rows


def body_area(f):
    rgb = f[..., :3].astype(int)
    return int(((f[..., 3] > 40) & (rgb.max(2) - rgb.min(2) > 60)).sum())


def body_cx(f):
    """Центр тела по горизонтали: цветные пиксели, без серых следов удара."""
    rgb = f[..., :3].astype(int)
    sat = rgb.max(2) - rgb.min(2)
    m = (f[..., 3] > 40) & (sat > 60)
    xs = np.nonzero(m)[1]
    return float(xs.mean()) if len(xs) else f.shape[1] / 2


meta = {}
for kind, d in SHEETS.items():
    a = np.asarray(Image.open(ROOT / d['src']).convert('RGBA')).copy()
    a[a[..., 3] <= 40] = 0  # шум фона и слабое свечение
    rows = frames_of(a, d['n'], d.get('grid', 0))
    first_left = rows[d['rows'][1]][0]
    k = d['size'] * OUT_K / max(first_left[1] - first_left[0], first_left[3] - first_left[2])
    cut = [[a[y0:y1 + 1, c0:c1 + 1] for y0, y1, c0, c1 in rows[r]] for r in d['rows']]
    # художник рисует кадры разного размера: каждый кадр подгоняется к первому кадру ряда по площади тела
    # (norm=False - не подгонять: у слизня сплющенные кадры и волна задуманы такими)
    fk = [[min(1.35, max(0.8, (body_area(row[0]) / max(1, body_area(f))) ** 0.5)) if d.get('norm', True) else 1.0
           for f in row] for row in cut]
    # ширина кадра с запасом под смещение по центру тела, высота - по самой высокой полосе
    half = max(max(body_cx(f), f.shape[1] - body_cx(f)) * fk[r][i] for r, row in enumerate(cut) for i, f in enumerate(row))
    fw = int(np.ceil(2 * half * k)) + PAD * 2
    fh = int(np.ceil(max(f.shape[0] * fk[r][i] for r, row in enumerate(cut) for i, f in enumerate(row)) * k)) + PAD * 2
    atlas = Image.new('RGBA', (fw * d['n'], fh * 4), (0, 0, 0, 0))
    for di, row in enumerate(cut):
        for fi, f in enumerate(row):
            kk = k * fk[di][fi]
            im = Image.fromarray(f).resize((max(1, round(f.shape[1] * kk)), max(1, round(f.shape[0] * kk))), Image.LANCZOS)
            x = fi * fw + round(fw / 2 - body_cx(f) * kk)
            atlas.alpha_composite(im, (x, di * fh + fh - PAD - im.height))  # низ полосы ряда - земля
    atlas.save(ROOT / f'client/public/assets/monsters/{kind}.png', optimize=True)
    meta[kind] = {'w': fw, 'h': fh, 'foot': PAD + 6, 'scale': 1 / OUT_K, 'cols': d['n'], 'anim': d['anim']}
    print(kind, 'кадр', fw, 'x', fh, 'в мире', round(fw / OUT_K), 'x', round(fh / OUT_K))

ts = ('// Сгенерировано tools/anim_monster.py, руками не править.\n'
      '// Анимированный монстр: строки - направления игры (0 вниз, 1 влево, 2 вправо, 3 вверх), cols кадров в строке.\n'
      'export const MONSTER_ANIM_SHEETS: Record<string, { w: number; h: number; foot: number; scale: number; cols: number;'
      ' anim: { idle: number[]; walk: number[]; attack: number[] } }> = ' + json.dumps(meta) + ';\n')
(ROOT / 'client/src/game/monsters_anim.gen.ts').write_text(ts)
