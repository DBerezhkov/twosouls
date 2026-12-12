# Лесная поляна, Тихое озеро и Пещера из картинок Димы (assets/source/<место>/<место>.png):
#   фоны client/public/assets/<место>/<место>.jpg (1792x896 = 56x28 клеток по 32 px)
#   и ASCII-карты проходимости, которые скрипт вписывает в shared/content.ts (map: [...] у forest, lake, cave).
# Вода ('~') находится по цвету, препятствия размечены руками по сетке клеток.
# Запуск: python3 tools/wild_maps.py [--preview папка] - с --preview кладёт картинки с сеткой для проверки.
import re, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
W, H, T = 56, 28, 32


def grid():
    return [['.'] * W for _ in range(H)]


def box(g, x0, y0, x1, y1, ch='X'):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            g[y][x] = ch


def forest():
    g = grid()
    box(g, 0, 0, 55, 1); box(g, 0, 27, 55, 27)   # верх и низ: деревья и кусты
    box(g, 0, 3, 4, 5); box(g, 0, 5, 1, 27)        # скалы и ели слева
    box(g, 5, 2, 7, 4)                             # дерево слева сверху
    box(g, 12, 1, 19, 5); box(g, 12, 5, 18, 9)     # ельник с камнями сверху
    box(g, 15, 13, 19, 15); box(g, 22, 19, 27, 20)  # ели
    box(g, 26, 13, 27, 14); box(g, 36, 19, 38, 20)  # кусты
    box(g, 47, 13, 49, 16)                         # ель справа
    box(g, 19, 0, 22, 2)                           # камень сверху
    box(g, 24, 5, 25, 5)                           # куст
    box(g, 27, 3, 28, 6)                           # дерево сверху посередине
    box(g, 29, 4, 32, 5)                           # куст
    box(g, 4, 10, 8, 12); box(g, 8, 11, 9, 12)     # дерево слева с кустом
    box(g, 12, 10, 13, 11)                         # камень
    box(g, 21, 10, 25, 13)                         # дерево в центре
    box(g, 1, 12, 5, 14)                           # камни слева
    box(g, 33, 3, 37, 8); box(g, 38, 8, 39, 9)     # ели и камень
    box(g, 37, 10, 44, 12)                         # кусты и дерево справа
    box(g, 43, 1, 48, 4)                           # скалы сверху справа
    box(g, 49, 4, 54, 7)                           # дерево справа сверху
    box(g, 52, 9, 55, 26); box(g, 49, 11, 51, 13)  # ели у правого края
    box(g, 28, 12, 28, 12)                         # камешек
    box(g, 2, 19, 7, 23); box(g, 6, 22, 9, 25)     # большое дерево слева снизу и камень
    box(g, 1, 24, 4, 26)                           # камень в углу
    box(g, 10, 15, 17, 19)                         # ели с камнем
    box(g, 9, 23, 15, 26)                          # ели снизу
    box(g, 18, 22, 20, 24)                         # куст
    box(g, 19, 21, 27, 26)                         # дерево, ели, камни снизу
    box(g, 31, 18, 35, 21); box(g, 29, 18, 30, 19)  # большое дерево справа и куст
    box(g, 34, 21, 36, 22)                         # камень
    box(g, 40, 14, 42, 14)                         # камень
    box(g, 43, 16, 46, 18)                         # куст
    box(g, 50, 14, 55, 17)                         # скалы справа
    box(g, 48, 22, 52, 26)                         # дерево справа снизу
    box(g, 39, 23, 47, 26)                         # скала и ели снизу
    box(g, 29, 25, 34, 26)                         # кусты снизу
    for x in range(15, 19): g[27][x] = 'E'         # тропа вниз, на карту мира
    box(g, 15, 25, 18, 26, '.')
    g[25][17] = 'A'
    return g


def water_mask(img):
    """Доля воды в каждой клетке: голубое и бирюзовое."""
    a = np.asarray(img).astype(int)
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    wet = (B > R + 15) & (B > 50) & (G > R)  # вместе с тёмными отражениями деревьев
    return wet.reshape(H, T, W, T).mean(axis=(1, 3))


def lake(img):
    g = grid()
    wet = water_mask(img)
    for y in range(H):
        for x in range(W):
            if wet[y, x] > 0.45: g[y][x] = '~'
    box(g, 0, 0, 29, 2); box(g, 0, 27, 55, 27)    # деревья сверху, кусты снизу
    box(g, 4, 3, 7, 5); box(g, 2, 6, 4, 7)         # дерево и камни у хижины
    box(g, 0, 3, 2, 13); box(g, 3, 10, 7, 13)      # ели и кусты слева
    box(g, 5, 3, 18, 9)                            # хижина рыбака с навесом
    box(g, 7, 10, 9, 11); box(g, 11, 10, 12, 10)   # ящик, бочка
    box(g, 9, 11, 12, 13)                          # пень и ящик
    box(g, 18, 7, 19, 9)                           # корзина
    box(g, 23, 3, 26, 5)                           # ели справа от хижины
    box(g, 25, 4, 28, 9)                           # камни и камыш у берега
    box(g, 28, 0, 38, 3)                           # камни на дальнем берегу
    box(g, 28, 5, 29, 9)                           # камыш у мостков
    box(g, 30, 11, 34, 13)                         # камни и камыш у мостков снизу
    box(g, 34, 13, 55, 15)                         # каменный берег
    box(g, 0, 13, 3, 16); box(g, 4, 14, 6, 16)     # камни и дерево слева
    box(g, 0, 17, 4, 26); box(g, 5, 21, 8, 26)     # ели и скала слева снизу
    box(g, 9, 18, 10, 19); box(g, 13, 15, 14, 15)  # камешки
    box(g, 13, 17, 15, 21); box(g, 11, 22, 14, 26)  # ели и дерево в центре
    box(g, 16, 24, 19, 26); box(g, 17, 19, 19, 20)  # камни
    box(g, 21, 17, 23, 18)                         # камень
    box(g, 31, 21, 33, 23)                         # камень с кустом
    box(g, 34, 21, 37, 26); box(g, 37, 24, 44, 26)  # ели и дерево снизу
    box(g, 41, 19, 42, 20); box(g, 45, 21, 47, 23)  # камни
    box(g, 48, 19, 55, 26); box(g, 51, 15, 55, 18)  # деревья и скалы справа
    box(g, 39, 10, 44, 10, '~'); box(g, 33, 11, 45, 12, '~')  # вода под мостками (в тени её не видно по цвету)
    # мостки: дощатый настил над водой проходим
    for y, x0, x1 in ((8, 37, 44), (9, 30, 44), (10, 30, 38)):
        for x in range(x0, x1 + 1): g[y][x] = '.'
    g[11][16] = 'N'                                # рыбак нарисован на картинке
    g[9][44] = 'q'                                 # конец мостков
    for x, y in ((33, 9), (38, 10), (43, 8)):
        g[y][x] = 'f'                              # места для удочки с краю мостков
    for x in range(24, 29): g[27][x] = 'E'         # тропа вниз, на карту мира
    box(g, 24, 25, 28, 26, '.')
    g[25][26] = 'A'
    return g


def cave():
    g = [['X'] * W for _ in range(H)]                # стены, вырезаем пол
    box(g, 7, 9, 50, 24, '.'); box(g, 15, 6, 21, 8, '.'); box(g, 45, 2, 50, 8, '.')
    box(g, 0, 9, 7, 21)                            # левая стена и вход в шахту
    box(g, 7, 15, 8, 19); box(g, 9, 16, 12, 18)    # ящик, камень с киркой
    box(g, 11, 14, 14, 15)                         # камни
    box(g, 13, 4, 16, 8)                           # кристалл слева
    box(g, 19, 10, 22, 12); box(g, 22, 0, 29, 12)  # большая колонна в центре
    box(g, 28, 0, 41, 9)                           # подземное озерцо с водопадом
    box(g, 28, 10, 31, 13)                         # сталагмит у озерца
    box(g, 40, 0, 44, 10); box(g, 46, 8, 47, 10)   # колонна справа, факел
    box(g, 51, 0, 55, 14); box(g, 47, 15, 55, 27)  # правая стена, кристалл
    box(g, 45, 17, 46, 19); box(g, 45, 21, 46, 23)  # камни и грибы справа
    box(g, 37, 12, 42, 15)                         # камни посередине справа
    box(g, 31, 15, 34, 17)                         # камень
    box(g, 28, 20, 30, 24)                         # сталагмиты
    box(g, 36, 22, 37, 22)                         # камешек
    box(g, 17, 20, 19, 21)                         # камень
    box(g, 21, 20, 27, 23); box(g, 25, 17, 26, 19)  # сталагмиты в центре
    box(g, 0, 22, 9, 27); box(g, 9, 23, 13, 27)    # камни слева снизу
    box(g, 13, 25, 27, 27)                         # камни снизу
    box(g, 37, 24, 42, 27); box(g, 33, 25, 55, 27)  # камни справа снизу
    box(g, 0, 27, 55, 27)
    for x in range(46, 50): g[2][x] = 'E'          # туннель справа наверху, на карту мира
    g[5][48] = 'A'
    return g


def seal(g):
    """Закрыть проходимые клетки, до которых не дойти от входа A (щели между деревьями и камнями)."""
    walk = lambda c: c in '.EAfq'
    sy, sx = next((y, r.index('A')) for y, r in enumerate(g) if 'A' in r)
    seen = {(sy, sx)}; st = [(sy, sx)]
    while st:
        y, x = st.pop()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < H and 0 <= nx < W and (ny, nx) not in seen and walk(g[ny][nx]):
                seen.add((ny, nx)); st.append((ny, nx))
    for y in range(H):
        for x in range(W):
            if g[y][x] == '.' and (y, x) not in seen: g[y][x] = 'X'
    return g


def write_map(src, loc, rows):
    m = re.search(rf"(  {loc}: {{.*?map: \[\n)(.*?)(\n    \],)", src, re.S)
    body = '\n'.join(f"      '{r}'," for r in rows)
    return src[:m.start(2)] + body + src[m.end(2):]


def preview(img, rows, path):
    im = img.convert('RGBA')
    ov = Image.new('RGBA', im.size); d = ImageDraw.Draw(ov)
    col = {'X': (255, 60, 0, 90), '~': (0, 80, 255, 70), 'E': (0, 255, 0, 150), 'A': (0, 255, 0, 150),
           'f': (255, 0, 255, 160), 'q': (255, 0, 255, 160), 'N': (255, 255, 0, 160)}
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c in col: d.rectangle([x * T, y * T, x * T + T - 1, y * T + T - 1], fill=col[c])
    im.alpha_composite(ov); im.convert('RGB').save(path)


if __name__ == '__main__':
    content = ROOT / 'shared' / 'content.ts'
    src = content.read_text()
    out = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    for loc, fn in (('forest', forest), ('lake', lake), ('cave', cave)):
        img = Image.open(ROOT / 'assets' / 'source' / loc / f'{loc}.png').convert('RGB').resize((W * T, H * T), Image.LANCZOS)
        dst = ROOT / 'client' / 'public' / 'assets' / loc / f'{loc}.jpg'
        dst.parent.mkdir(parents=True, exist_ok=True)
        img.save(dst, quality=88)
        rows = [''.join(r) for r in seal(fn(img) if loc == 'lake' else fn())]
        src = write_map(src, loc, rows)
        if out: preview(img, rows, f'{out}/{loc}_map.png')
        print(loc, f'{W}x{H}', dst.relative_to(ROOT))
    content.write_text(src)
