# Временные карты проходимости для новых фонов Димы (пещера 2-10, лагерь 1-3, тёмный лес), пока нет его разметки.
# Размечено на глаз по картинке с сеткой 32 px: стены, камни, постройки, заборы - X, вода - ~ (там не ходят и
# монстры не появляются), мелкий ручей, лужи и мост - = (проходимо, но монстры там не появляются).
# Всё, куда нельзя дойти от точки прихода A, тоже закрывается. Когда Дима пришлёт красную разметку
# (assets/source/walk/<место>.png), она заменит прямоугольники ниже: см. MASKS.
# Запуск: python3 tools/backdrop_maps.py [папка для картинок-проверок] - переписывает записи в shared/areas.ts.
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from walk_mask import red_fraction, check_image

ROOT = os.path.join(os.path.dirname(__file__), '..')
CAVE = (53, 30)
OUT = (56, 28)


def cave_base(a):
    """Общее у пещер 2-9: туннель входа вверху слева, выход вверху справа, стены по краям."""
    a.open(3, 2, 9, 8); a.open(44, 2, 50, 8); a.open(3, 6, 49, 26)
    a.block(0, 0, 2, 29); a.block(50, 0, 52, 29); a.block(0, 27, 52, 29)
    a.E((5, 2), (6, 2), (7, 2)); a.A(6, 6); a.obj('v', 47, 3)


class Area:
    def __init__(self, key, bg, size, backdrop=None, flag=None):
        self.key, self.bg, (self.w, self.h) = key, bg, size
        self.g = [['X'] * self.w for _ in range(self.h)]
        self.backdrop, self.flag = backdrop or [bg, bg], flag
        self.objs, self.boss = [], {}

    def fill(self, x0, y0, x1, y1, ch, only=None):
        for y in range(max(0, y0), min(self.h - 1, y1) + 1):
            for x in range(max(0, x0), min(self.w - 1, x1) + 1):
                if only is None or self.g[y][x] in only: self.g[y][x] = ch

    def open(self, *r): self.fill(*r, '.')
    def block(self, *r): self.fill(*r, 'X')
    def water(self, *r): self.fill(*r, '~')
    def shallow(self, *r): self.fill(*r, '=', only='.~')

    def line(self, pts, ch, r=1):
        """Ручей по точкам, полуширина r клеток."""
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = max(abs(x1 - x0), abs(y1 - y0), 1)
            for i in range(n + 1):
                x, y = round(x0 + (x1 - x0) * i / n), round(y0 + (y1 - y0) * i / n)
                self.fill(x - r, y - r, x + r, y + r, ch, only='.X' if ch == '~' else '.~')

    def E(self, *cells): self.objs += [('E', x, y) for x, y in cells]
    def A(self, x, y): self.objs.append(('A', x, y))
    def obj(self, ch, x, y): self.objs.append((ch, x, y))

    def build(self):
        for ch, x, y in self.objs:
            if ch in 'EA': self.g[y][x] = '.'
        # всё, куда не дойти от A, закрывается
        ax, ay = next((x, y) for c, x, y in self.objs if c == 'A')
        seen, st = {(ax, ay)}, [(ax, ay)]
        while st:
            x, y = st.pop()
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < self.w and 0 <= ny < self.h and (nx, ny) not in seen and self.g[ny][nx] in '.=':
                    seen.add((nx, ny)); st.append((nx, ny))
        for y in range(self.h):
            for x in range(self.w):
                if self.g[y][x] in '.=' and (x, y) not in seen: self.g[y][x] = 'X'
        for ch, x, y in self.objs:
            self.g[y][x] = ch
            if ch not in 'EA':  # к объекту должна вести клетка рядом
                if not any((x + dx, y + dy) in seen for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1))):
                    BAD.append((self.key, ch, x, y))
        for k, (x, y) in self.boss.items():
            if (x, y) not in seen or self.g[y][x] != '.': BAD.append((self.key, k, x, y))
        return [''.join(r) for r in self.g]


A = {}
BAD = []  # объекты и боссы, к которым не дойти

# ---------- пещера ----------
a = A['cave2'] = Area('cave2', 'cave/cave2', CAVE); cave_base(a)  # сырые тоннели: ручей от водопада до низа справа
a.block(10, 0, 43, 7); a.block(3, 7, 6, 10); a.block(3, 12, 5, 14); a.block(10, 5, 13, 8)
a.block(15, 8, 26, 12); a.water(25, 8, 33, 11); a.block(34, 6, 38, 9)
a.block(13, 14, 21, 19); a.block(35, 12, 44, 16); a.block(33, 20, 39, 23)
a.block(4, 20, 13, 24); a.block(3, 25, 8, 26); a.block(20, 25, 27, 26); a.block(36, 25, 49, 26)
a.block(48, 8, 49, 26); a.block(45, 18, 49, 26)
a.line([(27, 12), (23, 14), (22, 17), (24, 19), (27, 21), (31, 23), (35, 24), (38, 25), (40, 26)], '=')
a.shallow(30, 16, 34, 17); a.shallow(12, 22, 17, 24); a.shallow(9, 15, 11, 16)

a = A['cave3'] = Area('cave3', 'cave/cave3', CAVE); cave_base(a)  # шахта
a.block(10, 0, 43, 5); a.block(11, 5, 15, 8); a.block(16, 7, 20, 10); a.block(20, 4, 31, 11)
a.block(30, 6, 33, 10); a.block(33, 6, 37, 9); a.block(38, 4, 43, 8)
a.block(0, 10, 10, 19); a.block(0, 20, 4, 26); a.block(4, 21, 10, 26); a.block(10, 25, 16, 26)
a.block(21, 13, 25, 16); a.block(15, 17, 22, 21); a.block(22, 20, 29, 25); a.block(35, 11, 42, 15)
a.block(33, 19, 39, 22); a.block(44, 16, 50, 21); a.block(42, 23, 50, 26); a.block(30, 25, 41, 26)

a = A['cave4'] = Area('cave4', 'cave/cave4', CAVE); cave_base(a)  # кристальный грот
a.block(9, 0, 44, 5); a.block(10, 5, 13, 8); a.block(29, 3, 44, 6); a.block(18, 6, 31, 14); a.block(35, 7, 41, 11)
a.block(2, 9, 5, 12); a.block(0, 9, 3, 15); a.block(9, 10, 15, 14); a.block(16, 15, 18, 15); a.block(18, 17, 27, 22)
a.block(34, 13, 45, 17); a.block(0, 15, 6, 18); a.block(2, 19, 11, 25); a.block(12, 24, 17, 26)
a.block(27, 22, 38, 26); a.block(44, 19, 49, 24); a.block(41, 25, 50, 26); a.block(49, 7, 50, 22)
a.shallow(11, 17, 16, 19)

a = A['cave5'] = Area('cave5', 'cave/cave5', CAVE); cave_base(a)  # логово крысы: гнездо в костяной арке слева
a.block(8, 0, 44, 7); a.block(11, 6, 16, 8); a.block(24, 2, 34, 9); a.block(19, 5, 21, 7); a.block(41, 6, 43, 7)
a.water(16, 10, 19, 11); a.water(24, 9, 34, 11); a.water(36, 12, 39, 13); a.water(33, 14, 37, 15)
a.water(39, 20, 43, 21); a.water(33, 26, 36, 26)
a.block(36, 7, 41, 9); a.block(19, 11, 25, 14); a.block(38, 11, 46, 15); a.block(33, 17, 38, 20)
a.block(0, 10, 4, 22); a.block(4, 10, 12, 14); a.block(14, 16, 14, 16); a.block(3, 22, 3, 22); a.block(24, 23, 24, 23)
a.block(42, 21, 50, 26); a.block(38, 24, 43, 26); a.block(25, 25, 28, 26); a.block(0, 25, 4, 26); a.block(49, 8, 50, 22)
a.boss['bigCaveRat'] = (8, 18)

a = A['cave6'] = Area('cave6', 'cave/cave6', CAVE); cave_base(a)  # подземное озеро: тропа вокруг воды
a.block(8, 0, 44, 6); a.block(22, 3, 38, 8)
for y, (x0, x1) in enumerate([(12, 24), (11, 44), (10, 45), (9, 45), (8, 45), (8, 44), (8, 44), (8, 44), (8, 43),
                              (9, 42), (10, 40), (11, 38), (12, 37), (13, 34), (14, 32), (16, 31), (19, 29)], start=8):
    a.water(x0, y, x1, y)
a.block(6, 9, 15, 14); a.block(8, 18, 13, 21); a.block(15, 21, 18, 23); a.block(30, 19, 34, 22)
a.block(38, 24, 42, 26); a.block(35, 25, 37, 26); a.block(38, 19, 40, 21); a.block(2, 20, 5, 25); a.block(8, 24, 9, 25)
a.block(11, 26, 14, 26); a.block(30, 26, 32, 26); a.block(46, 18, 50, 23); a.block(48, 9, 50, 13)
a.block(43, 11, 45, 13); a.block(36, 9, 40, 10); a.block(0, 7, 2, 26); a.block(1, 14, 3, 16)

a = A['cave7'] = Area('cave7', 'cave/cave7', CAVE); cave_base(a)  # гоблинские тоннели: шатёр, частоколы
a.block(15, 0, 44, 9); a.block(9, 0, 14, 7); a.block(25, 9, 32, 10); a.block(0, 10, 8, 16); a.block(4, 16, 13, 19)
a.block(0, 16, 4, 26); a.block(3, 21, 9, 25); a.block(18, 17, 21, 20); a.block(28, 19, 31, 20)
a.block(18, 10, 26, 14); a.block(34, 11, 37, 13); a.block(33, 14, 52, 24); a.block(40, 24, 48, 26)
a.block(48, 22, 52, 26); a.block(24, 25, 28, 26)

a = A['cave8'] = Area('cave8', 'cave/cave8', CAVE); cave_base(a)  # темница: камеры по стенам
a.block(11, 0, 43, 8); a.block(16, 9, 19, 10); a.block(0, 10, 14, 21); a.block(4, 23, 7, 25)
a.block(38, 10, 52, 21); a.block(37, 16, 39, 18); a.block(14, 19, 19, 26); a.block(33, 20, 41, 26)
a.block(0, 24, 8, 26); a.block(9, 25, 16, 26); a.block(25, 24, 32, 26); a.block(41, 22, 52, 26)

a = A['cave9'] = Area('cave9', 'cave/cave9', CAVE); cave_base(a)  # зал стражи: кузня, ручей, мост
a.block(0, 9, 6, 17); a.block(9, 2, 26, 10); a.block(11, 9, 15, 10); a.block(27, 3, 37, 11)
a.water(31, 9, 35, 12); a.water(34, 12, 38, 14); a.water(36, 14, 40, 17); a.water(38, 17, 42, 18)
a.water(39, 19, 42, 22); a.shallow(36, 18, 44, 21); a.water(38, 22, 46, 26)
a.block(38, 6, 44, 11); a.block(40, 4, 45, 6); a.block(47, 9, 52, 13); a.block(12, 13, 15, 16)
a.block(3, 17, 10, 24); a.block(2, 19, 5, 23); a.block(10, 19, 13, 22); a.block(0, 21, 4, 26)
a.block(24, 21, 34, 26); a.block(34, 23, 37, 26); a.block(34, 16, 35, 18); a.block(44, 16, 44, 17)
a.block(46, 19, 49, 22); a.block(46, 20, 52, 26); a.block(50, 18, 52, 21); a.block(3, 25, 12, 26)

a = A['cave10'] = Area('cave10', 'cave/cave10', CAVE, ['cave/cave10', 'cave/cave10_free'], 'smithFreed')  # тронный зал
a.open(5, 12, 47, 22); a.open(38, 16, 49, 19); a.open(10, 9, 30, 11); a.open(31, 10, 40, 12)
for y, (x0, x1) in enumerate([(47, 50), (46, 50), (46, 50), (46, 50), (45, 50), (44, 49), (43, 48), (43, 48), (44, 48),
                              (44, 48), (44, 48), (44, 48), (44, 48), (43, 47), (42, 46), (40, 45), (38, 44)], start=3):
    a.open(x0, y, x1, y)
a.block(15, 1, 26, 9); a.block(8, 5, 14, 9); a.block(2, 11, 6, 17); a.block(3, 20, 10, 26); a.block(9, 21, 11, 24)
a.block(13, 25, 18, 29); a.block(29, 25, 38, 29); a.block(36, 21, 38, 24); a.block(38, 20, 44, 25)
a.block(39, 13, 44, 16); a.block(32, 4, 40, 9); a.block(41, 8, 43, 12); a.block(29, 9, 30, 10)
a.E((48, 3), (49, 3)); a.A(46, 8); a.obj('J', 36, 9)
a.boss['goblinKing'] = (20, 14)

# ---------- лагерь ----------
a = A['camp'] = Area('camp', 'camp/camp1', OUT)  # внешний частокол: вход тропой внизу слева, выход тропой вверху справа
a.open(2, 8, 52, 22); a.open(5, 19, 11, 27); a.open(44, 5, 55, 10)
a.block(0, 0, 25, 8); a.block(25, 0, 38, 6); a.block(36, 3, 44, 9); a.block(44, 0, 49, 5); a.block(50, 0, 55, 4)
a.block(3, 9, 7, 12); a.block(6, 12, 7, 13); a.block(0, 9, 3, 16); a.block(0, 15, 7, 21); a.block(0, 21, 4, 24)
a.block(13, 18, 24, 24); a.block(25, 10, 33, 15); a.block(31, 15, 33, 16); a.block(25, 20, 29, 23)
a.block(28, 22, 35, 27); a.block(14, 24, 55, 27); a.block(38, 16, 51, 24); a.block(48, 10, 55, 27); a.block(50, 10, 52, 15)
a.E((6, 27), (7, 27), (8, 27)); a.A(8, 22); a.obj('u', 55, 7)

a = A['camp2'] = Area('camp2', 'camp/camp2', OUT)  # палаточный двор: ворота внизу и вверху
a.open(3, 4, 52, 20); a.open(25, 0, 31, 27)
a.block(17, 0, 24, 4); a.block(32, 0, 37, 4); a.block(23, 3, 24, 6); a.block(31, 3, 32, 6)
a.block(5, 2, 21, 12); a.block(2, 6, 5, 11); a.block(4, 3, 8, 7); a.block(6, 10, 10, 13)
a.block(35, 4, 50, 10); a.block(51, 4, 54, 10); a.block(40, 0, 44, 3)
a.block(23, 10, 32, 16); a.block(3, 13, 10, 19); a.block(12, 14, 15, 18); a.block(38, 10, 54, 19)
a.block(0, 19, 24, 27); a.block(32, 19, 55, 27); a.block(0, 0, 4, 20); a.block(52, 0, 55, 20); a.block(0, 0, 16, 1)
a.block(38, 0, 55, 1)
a.E((27, 27), (28, 27), (29, 27)); a.A(28, 22); a.obj('u', 28, 0)

a = A['camp3'] = Area('camp3', 'camp/camp3', OUT)  # склад вождя: арена, трон, сундуки слева
a.open(5, 4, 52, 20); a.open(25, 19, 30, 27)
a.block(0, 0, 55, 3); a.block(16, 2, 37, 4); a.block(16, 4, 19, 11); a.block(34, 4, 37, 11); a.block(20, 9, 23, 11)
a.block(32, 9, 33, 11); a.block(38, 1, 52, 13); a.block(38, 13, 52, 20); a.block(5, 4, 16, 11)
a.block(5, 12, 15, 19); a.block(24, 13, 31, 17); a.block(0, 4, 5, 22); a.block(52, 4, 55, 22)
a.block(0, 19, 24, 27); a.block(31, 19, 55, 27); a.block(22, 22, 24, 26); a.block(31, 22, 33, 26)
a.E((26, 27), (27, 27), (28, 27)); a.A(27, 22); a.obj('h', 15, 16)

# ---------- тёмный лес ----------
a = A['darkForest'] = Area('darkForest', 'forest/dark_forest', OUT)  # тропы: вход снизу по центру, выход вверху справа
a.open(3, 4, 53, 22); a.open(24, 22, 30, 27); a.open(48, 3, 55, 8); a.open(5, 4, 9, 8)
a.block(0, 0, 55, 3); a.block(10, 0, 47, 5); a.block(18, 0, 25, 7); a.block(34, 5, 37, 8); a.block(46, 0, 50, 6)
a.block(0, 0, 4, 7); a.block(9, 1, 15, 9); a.water(10, 8, 17, 11); a.block(15, 7, 19, 9)
a.water(19, 13, 27, 15); a.shallow(18, 10, 23, 12); a.block(24, 11, 28, 15); a.block(28, 5, 31, 6)
a.block(28, 7, 35, 12); a.block(40, 4, 47, 7); a.block(37, 10, 42, 13); a.block(0, 8, 6, 27)
a.block(10, 14, 15, 17); a.block(29, 14, 34, 19); a.block(42, 16, 46, 18)
a.block(39, 16, 41, 18); a.block(47, 14, 55, 22); a.block(0, 22, 23, 27); a.block(8, 22, 12, 23)
a.block(17, 19, 20, 22); a.block(18, 21, 23, 27); a.block(31, 21, 39, 27); a.block(39, 21, 43, 24)
a.block(40, 23, 55, 27); a.block(52, 9, 55, 27); a.block(51, 9, 55, 13)
a.E((26, 27), (27, 27), (28, 27), (55, 5), (55, 6)); a.A(27, 23)
a.boss['spiderQueen'] = (51, 5)

# разметка Димы, когда появится: красное - непроходимо поверх прямоугольников выше
MASKS = {k: f'assets/source/walk/{k}.png' for k in A}


def main():
    path = os.path.join(ROOT, 'shared/areas.ts')
    src = open(path).read()
    for k, a in A.items():
        m = os.path.join(ROOT, MASKS[k])
        if os.path.exists(m):
            f = red_fraction(m)
            for y in range(a.h):
                for x in range(a.w):
                    if f[y, x] > 0.5 and a.g[y][x] in '.=~': a.g[y][x] = 'X'
        rows = a.build()
        i = src.index(f'\n  {k}: {{\n')
        j = src.index('\n  },\n', i) + len('\n  },')
        old = src[i:j]
        sp = re.findall(r"\{kind: '(\w+)', count: (\d+)(?:, needFlag: '(\w+)')?, zone: \{[^}]*\}(?:, needFlag: '(\w+)')?\}", old)
        lines = []
        for kind, n, f1, f2 in sp:
            x, y = a.boss.get(kind, (None, None))
            zone = f'{{x: {x}, y: {y}, w: 1, h: 1}}' if x is not None else f'{{x: 0, y: 0, w: {a.w}, h: {a.h}}}'
            nf = f1 or f2
            lines.append(f"      {{kind: '{kind}', count: {n}, zone: {zone}{f', needFlag: {chr(39)}{nf}{chr(39)}' if nf else ''}}},")
        assert len(lines) == old.count('kind:'), k
        bd = ', '.join(f"'{b}'" for b in a.backdrop)
        flag = f", backdropFlag: '{a.flag}'" if a.flag else ''
        new = (f"\n  {k}: {{\n    // фон {a.bg}.jpg, временная разметка tools/backdrop_maps.py\n"
               f"    backdrop: [{bd}]{flag},\n    map: [\n"
               + ''.join(f"      '{r}',\n" for r in rows) + "    ],\n    spawns: [\n" + '\n'.join(lines) + "\n    ],\n  },")
        src = src[:i] + new + src[j:]
        if len(sys.argv) > 1:
            check_image(os.path.join(ROOT, f'client/public/assets/{a.bg}.jpg'), rows, os.path.join(sys.argv[1], f'{k}_proverka.png'))
    if BAD: sys.exit(f'не дойти: {BAD}')
    open(path, 'w').write(src)


if __name__ == '__main__':
    main()
