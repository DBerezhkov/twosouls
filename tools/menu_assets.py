# Главное меню из картинки Димы assets/source/menu/menu.png (1448x1086):
#   menu.jpg  - главный экран как есть; поверх нарисованных поля имени, кнопок и поля кода
#               кладутся настоящие (координаты в client/src/style.css, блок «главное меню»);
#   lobby.jpg - та же рамка и пейзаж, но середина пустая (заголовок, поля и кнопки затёрты пергаментом),
#               на ней экран выбора героев.
import os
import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/menu/menu.png')
OUT = os.path.join(ROOT, 'client/public/assets/menu')
os.makedirs(OUT, exist_ok=True)

img = cv2.imread(SRC, cv2.IMREAD_COLOR)
cv2.imwrite(os.path.join(OUT, 'menu.jpg'), img, [cv2.IMWRITE_JPEG_QUALITY, 90])

# вся середина с заголовком, полями, кнопками и их тенями: лево, верх, право, низ
# (слева внизу середина ниже, чтобы не задеть замок на холме)
ITEMS = [(70, 340, 1372, 676), (700, 340, 1372, 748)]
mask = np.zeros(img.shape[:2], np.uint8)
for x0, y0, x1, y1 in ITEMS: mask[y0:y1, x0:x1] = 255

# гладкая основа: заливка с уменьшенной копии, чтобы большие пятна заполнились ровным цветом пергамента
q = 4
small = cv2.resize(img, None, fx=1 / q, fy=1 / q, interpolation=cv2.INTER_AREA)
msmall = cv2.dilate(cv2.resize(mask, (small.shape[1], small.shape[0]), interpolation=cv2.INTER_NEAREST), np.ones((3, 3), np.uint8))
fill = cv2.inpaint(small, msmall, 6, cv2.INPAINT_TELEA)
fill = cv2.GaussianBlur(fill, (0, 0), 3)
fill = cv2.resize(fill, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC).astype(np.float32)
# зерно бумаги: мелкие детали чистого куска пергамента, размноженные плиткой
clean = img[640:700, 300:700].astype(np.float32)
grain = clean - cv2.GaussianBlur(clean, (0, 0), 4)
reps = (img.shape[0] // grain.shape[0] + 1, img.shape[1] // grain.shape[1] + 1, 1)
grain = np.tile(grain, reps)[:img.shape[0], :img.shape[1]]
a = cv2.GaussianBlur(mask.astype(np.float32) / 255, (0, 0), 6)[..., None]  # мягкий переход к исходнику
out = img.astype(np.float32) * (1 - a) + (fill + grain) * a
cv2.imwrite(os.path.join(OUT, 'lobby.jpg'), np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
print('menu.jpg, lobby.jpg ->', OUT)
