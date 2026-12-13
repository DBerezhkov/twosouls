# Фоны из картинок Димы (ChatGPT) для пещеры 2-10, лагеря и тёмного леса.
# Исходники: assets/source/backdrops/<ключ>.png. Фон игры: client/public/assets/<ключ>.jpg, размер кратен клетке 32 px.
# С ключом --grid кладёт копии с сеткой в ~/Downloads/razmetka/ для разметки проходимости красным.
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
# ключ -> размер фона в клетках (пещера 1672x941 -> 53x30, лагерь и лес 1774x887 -> 56x28)
BACKDROPS = {
    'cave/cave2': (53, 30), 'cave/cave3': (53, 30), 'cave/cave4': (53, 30), 'cave/cave5': (53, 30),
    'cave/cave6': (53, 30), 'cave/cave7': (53, 30), 'cave/cave8': (53, 30), 'cave/cave9': (53, 30),
    'cave/cave10': (53, 30), 'cave/cave10_free': (53, 30),
    'camp/camp1': (56, 28), 'camp/camp2': (56, 28), 'camp/camp3': (56, 28),
    'forest/dark_forest': (56, 28),
}

def grid(im):
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    W, H = im.size
    for x in range(0, W + 1, 32):
        d.line([(x, 0), (x, H)], fill=(255, 255, 255, 200) if x % 160 == 0 else (0, 0, 0, 110), width=2 if x % 160 == 0 else 1)
    for y in range(0, H + 1, 32):
        d.line([(0, y), (W, y)], fill=(255, 255, 255, 200) if y % 160 == 0 else (0, 0, 0, 110), width=2 if y % 160 == 0 else 1)
    return Image.alpha_composite(im.convert('RGBA'), ov).convert('RGB')

for n, (key, (w, h)) in enumerate(BACKDROPS.items(), 7):
    im = Image.open(ROOT / f'assets/source/backdrops/{key.replace("/", "_")}.png').convert('RGB').resize((w * 32, h * 32), Image.LANCZOS)
    out = ROOT / f'client/public/assets/{key}.jpg'
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, quality=90)
    if '--grid' in sys.argv:
        grid(im).save(Path.home() / f'Downloads/razmetka/{n:02d}_{key.split("/")[1]}_2.png')
    print(key, im.size)
