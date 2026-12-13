# Проходимость по разметке Димы: картинка фона с сеткой 32 px, непроходимые клетки залиты красным (#FF0000).
# Клетка непроходима, если красного в ней больше половины. Маски лежат в assets/source/walk/<фон>.png.
# Запуск отдельно: python3 tools/walk_mask.py <маска.png> [проверка.png] - печатает сетку и рисует картинку-проверку.
import sys
import numpy as np
from PIL import Image, ImageDraw

TILE = 32

def red_fraction(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(int)
    red = (a[..., 0] > 190) & (a[..., 1] < 70) & (a[..., 2] < 70)
    h, w = red.shape
    return red.reshape(h // TILE, TILE, w // TILE, TILE).mean(axis=(1, 3))

def grid(path):
    """Сетка из 'X' (непроходимо) и '.' по маске."""
    f = red_fraction(path)
    return [['X' if v > 0.5 else '.' for v in row] for row in f]

def check_image(bg_path, g, out):
    """Фон с сеткой и подсвеченными непроходимыми клетками: так Дима видит, как прочитана разметка."""
    im = Image.open(bg_path).convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for y, row in enumerate(g):
        for x, ch in enumerate(row):
            box = [x * TILE, y * TILE, x * TILE + TILE - 1, y * TILE + TILE - 1]
            if ch in 'X#F': d.rectangle(box, fill=(255, 0, 0, 110))  # стены и здания тоже непроходимы
            elif ch != '.': d.rectangle(box, fill=(0, 120, 255, 150))
            d.rectangle(box, outline=(0, 0, 0, 60))
    Image.alpha_composite(im, ov).convert('RGB').save(out)

if __name__ == '__main__':
    g = grid(sys.argv[1])
    for row in g: print(''.join(row))
