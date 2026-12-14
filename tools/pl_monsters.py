# Листы монстров из кадров PixelLab: assets/source/monsters/pixellab/<вид>/
#   rot_<сторона>.png (стойка, холст 160x160), walk_<сторона>_1..4.png и attack_<сторона>_1..4.png (холст 192x192).
# Выход: client/public/assets/monsters/pl_<вид>.png - строки по направлениям игры (0 вниз, 1 влево, 2 вправо, 3 вверх),
# в строке 9 кадров: стойка, 4 шага, 4 удара; и client/src/game/monsters_pl.gen.ts (размер кадра, ноги, масштаб, кадры анимаций).
# Рост монстра в стойке лицом вниз = HEIGHT px мира (как у прежних листов). Белые штрихи и крошки, не связанные с телом, убираем.
# Запуск: python3 tools/pl_monsters.py
import json
from pathlib import Path
import numpy as np
from PIL import Image
import cv2

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets/source/monsters/pixellab'
OUT = ROOT / 'client/public/assets/monsters'
SIDES = ['south', 'west', 'east', 'north']  # направление игры -> сторона PixelLab
ANCHOR = (96, 163)  # ноги на холсте 192x192 (стойка 160x160 лежит в нём со сдвигом 16)
OUT_K = 2  # атлас вдвое крупнее мира, но не крупнее исходника
PAD = 2
# рост в стойке, px мира: у прежних листов - как было, у новых - как у временной замены
HEIGHT = {
    'rat': 17.5, 'caveRat': 40.5, 'deer': 70.5, 'slime': 16.5, 'caveSlime': 31.5, 'strongSlime': 22, 'crab': 33, 'bigCrab': 72.5, 'caveCrab': 36,
    'goblin': 55, 'caveGoblin': 61.5, 'goblinWarrior': 72, 'goblinElite': 77, 'goblinKing': 112.5, 'goblinArcher': 55.5, 'campArcher': 63.5,
    'goblinGuard': 74.5, 'wolf': 62, 'direWolf': 72, 'spider': 59.5, 'spiderQueen': 109.5, 'skeleton': 81.5, 'skeletonWarrior': 98.5,
    'ghost': 92, 'risenKnight': 115.5, 'cryptKnight': 69, 'stoneGuard': 77, 'imp': 44, 'fireSpirit': 50, 'demon': 82,
    'forgeGuardian': 132, 'ashLord': 148,
}
MAGIC = {'ghost', 'fireSpirit', 'imp', 'ashLord', 'demon'}  # у них яркие вспышки удара оставляем

def clean(a, magic):
    """Убрать куски, не связанные с телом: мелкие крошки и (у немагических) белые штрихи движения."""
    al = (a[:, :, 3] > 0).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(al, connectivity=8)
    if n <= 2: return a
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    a = a.copy()
    for i in range(1, n):
        if i == big: continue
        m = lab == i
        px = a[m][:, :3].astype(int)
        white = px.min(axis=1).mean() > 160 and px.mean() > 200  # белые и бледно-голубые штрихи
        if st[i, cv2.CC_STAT_AREA] < st[big, cv2.CC_STAT_AREA] * 0.02 or (white and not magic): a[m] = 0
    return a

def load(p, off=0):
    a = np.array(Image.open(p).convert('RGBA'))
    if off:
        c = np.zeros((192, 192, 4), np.uint8); c[off:off + a.shape[0], off:off + a.shape[1]] = a; a = c
    return a

meta = {}
for kind in sorted(HEIGHT):
    d = SRC / kind
    if not d.exists(): continue
    rows = []
    for s in SIDES:
        rows.append([load(d / f'rot_{s}.png', 16)] + [clean(load(d / f'walk_{s}_{i}.png'), kind in MAGIC) for i in range(1, 5)]
                    + [clean(load(d / f'attack_{s}_{i}.png'), kind in MAGIC) for i in range(1, 5)])
    ys, xs = np.nonzero(rows[0][0][:, :, 3] > 0)
    body_h, body_w = ANCHOR[1] - ys.min(), xs.max() - xs.min() + 1
    f = min(1.0, HEIGHT[kind] * OUT_K / body_h)  # px исходника -> px атласа
    scale = HEIGHT[kind] / (body_h * f)  # px атласа -> px мира
    L = R = U = D = 0
    for row in rows:
        for a in row:
            yy, xx = np.nonzero(a[:, :, 3] > 0)
            L = max(L, ANCHOR[0] - xx.min()); R = max(R, xx.max() + 1 - ANCHOR[0]); U = max(U, ANCHOR[1] - yy.min()); D = max(D, yy.max() + 1 - ANCHOR[1])
    half = int(np.ceil(max(L, R) * f)) + PAD
    up, down = int(np.ceil(U * f)) + PAD, int(np.ceil(max(D, 0) * f)) + PAD
    w, h = half * 2, up + down
    atlas = Image.new('RGBA', (w * 9, h * 4), (0, 0, 0, 0))
    for r, row in enumerate(rows):
        for c, a in enumerate(row):
            im = Image.fromarray(a).resize((round(192 * f), round(192 * f)), Image.LANCZOS)
            atlas.alpha_composite(im, (int(c * w + half - ANCHOR[0] * f), int(r * h + up - ANCHOR[1] * f)))
    atlas.save(OUT / f'pl_{kind}.png', optimize=True)
    meta[kind] = {'w': w, 'h': h, 'foot': down, 'scale': round(scale, 4), 'cols': 9, 'bw': round(body_w * f), 'bh': round(body_h * f),
                  'anim': {'idle': [0], 'walk': [1, 2, 3, 4], 'attack': [5, 6, 7, 8]}}
    print(kind, 'кадр', w, 'x', h, 'масштаб', round(scale, 3))

ts = ('// Сгенерировано tools/pl_monsters.py, руками не править.\n'
      '// Монстр из кадров PixelLab: строки - направления игры (0 вниз, 1 влево, 2 вправо, 3 вверх), 9 кадров: стойка, 4 шага, 4 удара.\n'
      '// bw, bh - ширина тела и рост над ногами в px атласа (тень и полоска здоровья не зависят от вспышек удара).\n'
      'export const MONSTER_PL_SHEETS: Record<string, { w: number; h: number; foot: number; scale: number; cols: number; bw: number; bh: number; '
      'anim: { idle: number[]; walk: number[]; attack: number[] } }> = ' + json.dumps(meta) + ';\n')
(ROOT / 'client/src/game/monsters_pl.gen.ts').write_text(ts)
