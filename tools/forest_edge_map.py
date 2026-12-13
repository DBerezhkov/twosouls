# Генератор ASCII-карты «Лесной опушки» под фон assets/forest/forest_edge.jpg (1920x832 = 60x26 клеток по 32 px).
# Запуск: python3 tools/forest_edge_map.py [проверка.png]
# Проходимость - по разметке Димы assets/source/walk/forest_edge.png (красные клетки), см. tools/walk_mask.py.
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from walk_mask import grid, check_image
W, H = 60, 26
g = grid('assets/source/walk/forest_edge.png')
assert len(g) == H and len(g[0]) == W
def put(x, y, ch='X'): g[y][x] = ch
for x in range(38, 43): put(x, 0, 'E')  # тропа уходит наверх, к деревне
put(28, 23, 'P')
for row in g: print(f"      '{''.join(row)}',")
if len(sys.argv) > 1: check_image('client/public/assets/forest/forest_edge.jpg', g, sys.argv[1])  # картинка-проверка
