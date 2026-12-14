# Деревья, заборы и крыши поверх героев. На картинках локаций предметы нарисованы вместе с землёй,
# поэтому герой, зашедший за дерево, оказывался поверх кроны. Здесь кроны, ели, заборы и крыши
# обведены руками (эллипсы и многоугольники в пикселях фона, чуть внутри предмета), вырезаются из фона
# и рисуются отдельными кусками с глубиной = низ ствола/столба. Герой выше этой линии - ЗА предметом.
#   выход: client/public/assets/<фон>_fg.png (куски, сложенные полками)
#          и client/src/game/occluders.gen.ts ([x в атласе, y в атласе, ш, в, x на фоне, y на фоне, глубина]).
# Деревья и ели (эллипс кроны, треугольник ели) обведены примерно: точный край вместе со стволом находит GrabCut.
# Проходимость у деревьев (решение Димы): комель - нижняя пятая часть дерева - непроходим, за всем остальным
# деревом герой ходит и скрывается. Клетки пишутся в shared/trees.gen.ts и применяются поверх карты (shared/maps.ts).
# Запуск: python3 tools/occluders.py [--preview папка] - с --preview кладёт картинки с подсвеченными кусками.
import json, sys
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent


def e(cx, cy, rx, ry, base):            # крона: эллипс
    return ('e', (cx, cy, rx, ry), base)


def t(x, y, half, base, y1=None):       # ель: треугольник от верхушки (x, y) до основания шириной 2*half
    return ('p', [(x, y), (x + half, y1 or base), (x - half, y1 or base)], base)


def p(pts, base):                       # забор, крыша, стена: многоугольник
    return ('p', pts, base)


def painted(path, base):                 # кусок по синей заливке Димы (#0000FF) на картинке-разметке
    return ('m', path, base)


def sam(path):                          # деревья, найденные Segment Anything (tools/sam_trees.py): номер дерева в пикселе
    return ('s', path, 0)


def rect(x0, y0, x1, y1, base=None):     # столб, балка, ворота
    return p([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], base or y1)


SHAPES = {
    # разметка Димы: арка и створки ворот целой деревни (синее), под ними герой проходит
    'village/village_restored': [painted('assets/source/walk/village_restored.png', 840)],
    # с кузнецом: та же раскладка, плюс кузница (на этой картинке её не размечали, она проходима)
    'village/village_smith': [painted('assets/source/walk/village_restored.png', 840),
        p([(790, 230), (900, 175), (1045, 140), (1100, 140), (1100, 175), (1236, 280), (1236, 300), (1226, 440),
           (1100, 445), (1040, 470), (985, 470), (940, 425), (860, 415), (845, 320), (795, 318)], 440)],  # кузница
    # разметка Димы: передний план только там, где синее (арка над воротами), под ней герой проходит
    'village/village_ruined': [painted('assets/source/walk/village_ruined.png', 840)],
    'forest/forest_edge': [
        e(400, 95, 182, 98, 330), e(135, 485, 138, 108, 730), e(860, 30, 98, 55, 185), e(1665, 120, 208, 112, 375),
    ],
    'lake/lake': [
        p([(180, 250), (265, 190), (330, 145), (330, 100), (385, 100), (385, 115), (500, 140), (590, 210), (575, 215),
           (575, 330), (420, 345), (190, 330)], 340),                                     # хижина рыбака
        e(185, 70, 98, 68, 195), e(170, 395, 78, 52, 530), e(410, 680, 108, 72, 830),
        e(1760, 560, 88, 88, 700), e(1668, 700, 98, 66, 800), e(1270, 822, 98, 68, 896),
        t(495, 516, 40, 640, 625), t(445, 536, 34, 630, 615), t(95, 246, 48, 400, 385),
        t(190, 656, 40, 820, 800), t(265, 690, 40, 850, 830), t(100, 590, 52, 770, 750),
        t(1665, 506, 44, 690, 675), t(1590, 576, 44, 740, 725), t(1135, 622, 40, 790, 775), t(1185, 656, 34, 790, 775),
        rect(1072, 334, 1100, 372), rect(1182, 318, 1210, 360), rect(1305, 302, 1332, 342), rect(1420, 270, 1448, 318),  # столбы причала
    ],
    'cave/cave': [
        p([(705, 30), (900, 30), (880, 150), (860, 260), (900, 330), (890, 395), (700, 395), (705, 300), (740, 230), (730, 120)], 395),
        p([(712, 700), (760, 625), (800, 640), (830, 545), (860, 600), (890, 640), (895, 770), (700, 770)], 770),
        p([(1180, 490), (1215, 430), (1240, 400), (1262, 380), (1285, 420), (1310, 450), (1320, 495)], 500),
        p([(915, 390), (950, 300), (975, 330), (1000, 320), (1040, 390)], 400),
        p([(300, 800), (330, 760), (355, 715), (385, 760), (420, 800)], 800),
        rect(1415, 250, 1470, 355),                                                       # факел
        p([(1200, 800), (1240, 760), (1300, 740), (1400, 735), (1440, 770), (1460, 850), (1200, 850)], 850),
    ],
    'forest/forest': [
        e(195, 55, 92, 52, 150), e(200, 290, 98, 62, 410), e(160, 615, 140, 82, 780),
        e(470, 228, 72, 55, 290), e(735, 305, 102, 60, 405), e(440, 548, 58, 48, 615),
        e(700, 742, 82, 52, 840), e(880, 75, 105, 72, 205), e(1385, 262, 78, 60, 375),
        e(1680, 82, 118, 76, 240), e(1065, 525, 132, 82, 665), e(1610, 682, 118, 76, 840),
        t(515, 398, 48, 540), t(580, 430, 42, 545), t(375, 452, 48, 560),
        t(770, 572, 66, 740), t(852, 632, 42, 750), t(716, 626, 28, 700),
        t(365, 716, 52, 880), t(420, 782, 42, 890),
        t(1285, 112, 46, 250), t(1225, 150, 42, 265),
        t(1670, 382, 46, 510), t(1760, 322, 50, 490),
        t(1330, 690, 46, 840), t(1275, 746, 38, 850),
    ],
    'forest/dark_forest': [sam('assets/source/trees/dark_forest.png')],
}


def mask_of(shape, size):
    kind, geo, _ = shape
    m = np.zeros(size, np.uint8)
    if kind == 'm':
        a = cv2.imread(str(ROOT / geo)).astype(int)  # BGR
        return np.where((a[..., 0] > 190) & (a[..., 1] < 70) & (a[..., 2] < 70), 255, 0).astype(np.uint8)
    if kind == 'e':
        cx, cy, rx, ry = geo
        cv2.ellipse(m, (cx, cy), (rx, ry), 0, 0, 360, 255, -1, cv2.LINE_AA)
    else:
        cv2.fillPoly(m, [np.array(geo, np.int32)], 255, cv2.LINE_AA)
    return cv2.GaussianBlur(m, (3, 3), 0)  # мягкий край в пару пикселей


TILE = 32
ROOT_PART = 0.2   # комель: нижняя доля высоты дерева, сквозь неё не пройти
TREE_TILES = {}   # фон -> {'block': клетки комля, 'open': клетки под деревом выше комля}


def refine(img, m):
    """Точная маска предмета по примерной обводке: внутри обводки - предмет, далеко снаружи - фон, край решает GrabCut."""
    H, W = m.shape
    ys, xs = np.nonzero(m > 127); x0, y0, x1, y1 = xs.min(), ys.min(), xs.max(), ys.max()
    pad = int(max(x1 - x0, y1 - y0) * 0.25) + 8
    X0, Y0, X1, Y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    sub = img[Y0:Y1, X0:X1]; ms = (m[Y0:Y1, X0:X1] > 127).astype(np.uint8)
    k = max(3, int(min(x1 - x0, y1 - y0) * 0.12)) | 1
    core = cv2.erode(ms, np.ones((k, k), np.uint8))
    ring = cv2.dilate(ms, np.ones((k * 2 + 1, k * 2 + 1), np.uint8))
    gc = np.full(ms.shape, cv2.GC_BGD, np.uint8)
    gc[ring > 0] = cv2.GC_PR_BGD; gc[ms > 0] = cv2.GC_PR_FGD; gc[core > 0] = cv2.GC_FGD
    cv2.grabCut(sub, gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
    a = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    n, lab, _, _ = cv2.connectedComponentsWithStats(a)  # только куски, связанные с ядром, без крошек вокруг
    if n > 1: a = np.where(np.isin(lab, list(set(np.unique(lab[core > 0])) - {0})), 255, 0).astype(np.uint8)
    a = cv2.GaussianBlur(cv2.morphologyEx(a, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)), (3, 3), 0)
    full = np.zeros((H, W), np.uint8); full[Y0:Y1, X0:X1] = a
    return full


def tree_mask(img, s):
    """Дерево целиком: к эллипсу кроны добавляется ствол до основания, край уточняется по картинке."""
    H, W = img.shape[:2]
    m = mask_of(s, (H, W))
    if s[0] == 'e':
        cx, cy, rx, ry = s[1]
        cv2.rectangle(m, (int(cx - rx * 0.14), cy), (int(cx + rx * 0.14), s[2] - 4), 255, -1)
    else:  # ель: ствол от низа хвои до основания
        (ax, ay), (bx, by), _ = s[1]; half = bx - ax
        cv2.rectangle(m, (int(ax - half * 0.15), by - 10), (int(ax + half * 0.15), s[2] - 2), 255, -1)
    return refine(img, m)


def tree_tiles(key, m):
    """Клетки комля (непроходимы) и клетки под остальным деревом (проходимы, герой за деревом). Возвращает глубину."""
    ys = np.nonzero(m > 127)[0]; top, bot = ys.min(), ys.max()
    band = max(TILE * 0.75, (bot - top) * ROOT_PART)
    rootm = (m > 127) & (np.arange(m.shape[0])[:, None] >= bot - band)
    H, W = m.shape; th, tw = H // TILE, W // TILE
    cov = lambda b: b[:th * TILE, :tw * TILE].reshape(th, TILE, tw, TILE).mean(axis=(1, 3))
    r, body = cov(rootm), cov(m > 127)
    t = TREE_TILES.setdefault(key, {'block': set(), 'open': set()})
    for y, x in zip(*np.nonzero(r >= 0.25)): t['block'].add((int(x), int(y)))
    for y, x in zip(*np.nonzero(body >= 0.35)): t['open'].add((int(x), int(y)))
    return int(bot - band / 2)  # герой выше середины комля - за деревом


def build(key, shapes, preview):
    img = cv2.imread(str(ROOT / f'client/public/assets/{key}.jpg'))
    H, W = img.shape[:2]
    rgba = cv2.cvtColor(img, cv2.COLOR_BGR2BGRA)
    crops, meta = [], []
    masks = []
    expanded = []
    for s in shapes:  # карта деревьев Segment Anything - каждое дерево отдельным куском, край уже точный
        if s[0] != 's': expanded.append((s, None)); continue
        lab = cv2.imread(str(ROOT / s[1]), cv2.IMREAD_GRAYSCALE)
        expanded += [(s, cv2.GaussianBlur(np.where(lab == i, 255, 0).astype(np.uint8), (3, 3), 0)) for i in range(1, int(lab.max()) + 1)]
    for s, ready in expanded:
        tree = s[0] in 'es' or (s[0] == 'p' and len(s[1]) == 3)  # крона, ель или дерево Segment Anything
        m = ready if ready is not None else tree_mask(img, s) if tree else mask_of(s, (H, W))
        base = tree_tiles(key, m) if tree else int(s[2])
        ys, xs = np.nonzero(m)
        x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
        c = rgba[y0:y1, x0:x1].copy(); c[..., 3] = m[y0:y1, x0:x1]
        crops.append((c, int(x0), int(y0), base)); masks.append((m, base))
    # укладка полками в атлас шириной 2048
    AW, x, y, row = 2048, 0, 0, 0
    pos = []
    for c, *_ in crops:
        h, w = c.shape[:2]
        if x + w > AW: x, y, row = 0, y + row + 2, 0
        pos.append((x, y)); x += w + 2; row = max(row, h)
    atlas = np.zeros((y + row, AW, 4), np.uint8)
    for (c, wx, wy, base), (ax, ay) in zip(crops, pos):
        h, w = c.shape[:2]
        atlas[ay:ay + h, ax:ax + w] = c
        meta.append([ax, ay, w, h, wx, wy, base])
    cv2.imwrite(str(ROOT / f'client/public/assets/{key}_fg.png'), atlas)
    if preview:
        pv = img.copy()
        for m, cy in masks:
            m = m > 127
            pv[m] = (pv[m] * 0.55 + np.array([255, 0, 255]) * 0.45).astype(np.uint8)
            xs = np.nonzero(m)[1]
            cv2.line(pv, (int(xs.min()), cy), (int(xs.max()), cy), (0, 255, 255), 2)  # глубина
        cv2.imwrite(f'{preview}/occ_{key.replace("/", "_")}.jpg', pv)
    print(key, len(meta), 'кусков, атлас', atlas.shape[1], 'x', atlas.shape[0])
    return meta


def main():
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    meta = {key: build(key, shapes, preview) for key, shapes in SHAPES.items()}
    ts = ('// Сгенерировано tools/occluders.py, руками не править.\n'
          '// Куски переднего плана: [x, y в атласе, ширина, высота, x, y на фоне, глубина].\n'
          f'export const OCCLUDERS: Record<string, [number, number, number, number, number, number, number][]> = {json.dumps(meta)};\n')
    (ROOT / 'client/src/game/occluders.gen.ts').write_text(ts)
    trees = {k: {'block': sorted(v['block']), 'open': sorted(v['open'] - v['block'])} for k, v in TREE_TILES.items()}
    (ROOT / 'shared/trees.gen.ts').write_text(
        '// Сгенерировано tools/occluders.py, руками не править.\n'
        '// Деревья на фонах: block - клетки комля (непроходимы), open - клетки под деревом выше комля (проходимы,\n'
        '// герой за деревом). [x, y] в клетках карты; применяется поверх карты в shared/maps.ts.\n'
        f'export const TREE_TILES: Record<string, {{ block: [number, number][]; open: [number, number][] }}> = {json.dumps(trees)};\n')


main()
