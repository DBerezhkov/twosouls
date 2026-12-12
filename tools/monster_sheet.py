# Монстры из листа Димы (assets/source/monsters/monsters.png, 5 столбцов x 4 строки):
# столбцы - крыса, олень, слизень, краб, гоблин; строки - вниз, вверх, влево, вправо.
# Для каждого монстра атлас client/public/assets/monsters/<вид>.png из 4 кадров в порядке направлений игры
# (0 вниз, 1 влево, 2 вправо, 3 вверх) и размеры кадров в client/src/game/monsters.gen.ts.
# Размер: самая длинная сторона кадра «влево» = SIZE пикселей мира (крыса как была, олень, краб и гоблин вдвое больше).
# Атлас рисуется вдвое крупнее (OUT_K), в игре показывается с масштабом 1/OUT_K: чётче при приближении.
import json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / 'source' / 'monsters' / 'monsters.png'
OUT = ROOT / 'client' / 'public' / 'assets' / 'monsters'
KINDS = ['rat', 'deer', 'slime', 'crab', 'goblin']
SIZE = {'rat': 32, 'deer': 64, 'slime': 32, 'crab': 64, 'goblin': 64}
SRC_ROW = [0, 2, 3, 1]  # направление игры -> строка листа
OUT_K = 2
PAD = 2

im = np.array(Image.open(SRC).convert('RGBA'))
im[im[:, :, 3] < 128] = 0  # свечение вокруг спрайтов
H, W = im.shape[:2]
cw, ch = W / 5, H / 4


def frame(r, c):
    """Спрайт из клетки: крупнейшая область и мелочь рядом с ней, обрезанные по краям."""
    cell = im[round(r * ch):round((r + 1) * ch), round(c * cw):round((c + 1) * cw)].copy()
    n, lab, st, _ = cv2.connectedComponentsWithStats((cell[:, :, 3] > 0).astype(np.uint8), connectivity=8)
    body = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    bx0, by0 = st[body, 0] - 10, st[body, 1] - 10
    bx1, by1 = st[body, 0] + st[body, 2] + 10, st[body, 1] + st[body, 3] + 10
    # кусочки рядом с телом оставляем, обрывки соседних строк у края клетки - нет
    near = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= 30 and st[i, 0] >= bx0 and st[i, 1] >= by0
            and st[i, 0] + st[i, 2] <= bx1 and st[i, 1] + st[i, 3] <= by1]
    keep = np.isin(lab, near)
    cell[~keep] = 0
    ys, xs = np.nonzero(keep)
    return cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


meta = {}
for c, kind in enumerate(KINDS):
    frames = [frame(SRC_ROW[d], c) for d in range(4)]
    k = SIZE[kind] * OUT_K / max(frames[1].shape[:2])
    frames = [Image.fromarray(f).resize((max(1, round(f.shape[1] * k)), max(1, round(f.shape[0] * k))), Image.LANCZOS) for f in frames]
    fw = max(f.width for f in frames) + PAD * 2
    fh = max(f.height for f in frames) + PAD * 2
    atlas = Image.new('RGBA', (fw * 4, fh), (0, 0, 0, 0))
    for d, f in enumerate(frames):  # низ по центру: ноги на земле
        atlas.alpha_composite(f, (d * fw + (fw - f.width) // 2, fh - PAD - f.height))
    atlas.save(OUT / f'{kind}.png', optimize=True)
    meta[kind] = {'w': fw, 'h': fh, 'foot': PAD, 'scale': 1 / OUT_K}
    print(kind, 'кадр', fw, 'x', fh, 'в мире', round(fw / OUT_K), 'x', round(fh / OUT_K))

ts = ('// Сгенерировано tools/monster_sheet.py, руками не править.\n'
      '// Атлас монстра: 4 кадра в строку по направлениям игры (0 вниз, 1 влево, 2 вправо, 3 вверх).\n'
      f'export const MONSTER_SHEETS: Record<string, {{ w: number; h: number; foot: number; scale: number }}> = {json.dumps(meta)};\n')
(ROOT / 'client' / 'src' / 'game' / 'monsters.gen.ts').write_text(ts)
