# Деревья на фонах без ручных обводок: Segment Anything (Meta, модель vit_b) находит на картинке предметы,
# из них берутся деревья: высокая маска (от 120 px), узкий низ (ствол уже кроны) и зелёная верхушка (листва).
# Выход: assets/source/trees/<фон>.png - номер дерева в каждом пикселе (0 - не дерево), его читает tools/occluders.py.
# Нужны: pip install segment-anything torchvision, веса ~/.cache/sam/sam_vit_b.pth
#   (https://dl.fbaipublicfiles.com/segment_anything/sam_vit_b_01ec64.pth). Около 4 минут на фон на CPU.
# Запуск: python3 tools/sam_trees.py [фон ...]   например: python3 tools/sam_trees.py forest/dark_forest
import pickle, sys
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/source/trees'
CACHE = Path.home() / '.cache/sam'
BACKDROPS = ['forest/dark_forest', 'camp/camp1', 'camp/camp2', 'camp/camp3']


def masks(key):
    """Маски Segment Anything для фона (кэшируются: прогон долгий)."""
    cache = CACHE / (key.replace('/', '_') + '.pkl')
    if cache.exists(): return pickle.load(open(cache, 'rb'))
    import torch
    from segment_anything import sam_model_registry, SamAutomaticMaskGenerator
    torch.set_num_threads(8)
    sam = sam_model_registry['vit_b'](checkpoint=str(CACHE / 'sam_vit_b.pth'))
    gen = SamAutomaticMaskGenerator(sam, points_per_side=32, pred_iou_thresh=0.86, stability_score_thresh=0.9, min_mask_region_area=300)
    img = cv2.cvtColor(cv2.imread(str(ROOT / f'client/public/assets/{key}.jpg')), cv2.COLOR_BGR2RGB)
    ms = [(m['segmentation'], m['bbox'], m['area'], m['predicted_iou']) for m in gen.generate(img)]
    pickle.dump(ms, open(cache, 'wb'))
    return ms


def is_tree(seg, hsv):
    ys, _ = np.nonzero(seg); h = ys.max() - ys.min() + 1
    if seg.sum() < 3500 or h < 120: return False
    rows = seg[ys.min():ys.max() + 1].sum(axis=1)
    if rows[int(h * 0.85):].mean() > rows[:int(h * 0.6)].max() * 0.45: return False  # низ не уже кроны - камень, куст
    up = seg.copy(); up[ys.min() + h // 2:] = 0; px = hsv[up]
    return ((px[:, 0] >= 40) & (px[:, 0] <= 110) & (px[:, 1] > 80)).mean() >= 0.25  # верхушка - листва


def trees(key):
    img = cv2.imread(str(ROOT / f'client/public/assets/{key}.jpg')); hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    out = []
    for seg, *_ in sorted(masks(key), key=lambda m: -m[2]):  # от больших к малым: целое дерево, а не его часть
        if is_tree(seg, hsv) and not any((seg & o).sum() > seg.sum() * 0.3 for o in out): out.append(seg)
    lab = np.zeros(img.shape[:2], np.uint8)
    for i, s in enumerate(out, 1): lab[s & (lab == 0)] = i
    return lab, len(out)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for key in sys.argv[1:] or BACKDROPS:
        lab, n = trees(key)
        cv2.imwrite(str(OUT / (key.split('/')[1] + '.png')), lab)
        print(key, n, 'деревьев')
