# Собирает атласы героев из кадров PixelLab (assets/source/heroes/pixellab/<папка>/) в
# client/public/assets/heroes/<герой>_<комплект>.png и пишет раскладку кадров в client/src/game/heroes.gen.ts.
# Комплекты: 0 - льняная рубаха (до сундука), 1 - снаряжение из сундука, 2 - улучшенное, 3 - адское.
# В папке: idle_south_0..3 (дыхание), ref_<сторона> (стойка остальных сторон), run_<сторона>_<i> (цикл бега),
# attack_<сторона>_<i> (удар, у рубахи нет), sit_bench_<left|right|bottom> (сидит на лавке).
# Кадры анимаций 192x192, стойки 160x160 по центру того же холста: ноги на одной точке ANCHOR.
# Атлас: кадры одного размера сеткой по COLS в ряд; раскладка: комплект -> направление -> {idle, run, attack}: [первый кадр, сколько].
# Направления в порядке игры: 0 вниз, 1 влево, 2 вправо, 3 вверх.
import json, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/source/heroes/pixellab')
OUT = os.path.join(ROOT, 'client/public/assets/heroes')
FOLDERS = {
    'knight_m': ['knight_m_v2_plain', 'knight_m_v2', 'knight_m_v2_a2', 'knight_m_v2_a3'],
    'knight_f': ['knight_f_v2_shirt', 'knight_f_v2_a1', 'knight_f_v2_a2', 'knight_f_v2_a3'],
    'mage_m': ['mage_m_v2_shirt', 'mage_m_v2_a1', 'mage_m_v2_a2', 'mage_m_v2_a3'],
    'mage_f': ['mage_f_v2_shirt', 'mage_f_v2_a1', 'mage_f_v2_a2', 'mage_f_v2_a3'],
}
SIDES = ['south', 'west', 'east', 'north']  # направление игры -> сторона PixelLab
ANCHOR = (96, 163)  # ноги на холсте 192x192
STAND_H = 90  # рост в стойке в пикселях атласа (как у прежних листов)
COLS = 16
PAD = 2
SITS = ['left', 'right', 'bottom']

def rgba(p, off=0):
    a = np.array(Image.open(p).convert('RGBA'))
    if off:  # стойка 160x160 -> холст 192x192
        c = np.zeros((192, 192, 4), np.uint8); c[off:off + a.shape[0], off:off + a.shape[1]] = a; a = c
    return a

def frames(d):
    """Кадры комплекта: {направление: {'idle': [...], 'run': [...], 'attack': [...]}}, сидения {сторона: картинка}."""
    f = lambda pre: [rgba(os.path.join(d, n)) for n in sorted((n for n in os.listdir(d) if n.startswith(pre) and n[len(pre):-4].isdigit()),
                                                               key=lambda n: int(n[len(pre):-4]))]
    out = {}
    for g, s in enumerate(SIDES):
        idle = f('idle_south_') if s == 'south' else [rgba(os.path.join(d, f'ref_{s}.png'), 16)]
        out[g] = {'idle': idle, 'run': f(f'run_{s}_'), 'attack': f(f'attack_{s}_')}
    sits = {s: rgba(os.path.join(d, f'sit_bench_{s}.png'), 16) for s in SITS if os.path.exists(os.path.join(d, f'sit_bench_{s}.png'))}
    return out, sits

def bbox(a):
    ys, xs = np.nonzero(a[:, :, 3] > 0)
    return xs.min(), xs.max() + 1, ys.min(), ys.max() + 1

meta = {}
for hero, folders in FOLDERS.items():
    tiers = [frames(os.path.join(SRC, d)) for d in folders]
    ys = np.nonzero(tiers[1][0][0]['idle'][0][:, :, 3] > 0)[0]
    k = STAND_H / float(ANCHOR[1] - ys.min())  # одинаковый масштаб для всех комплектов: рост по снаряжению из сундука
    L = R = U = D = 0
    for fr, sits in tiers:
        for a in [x for g in fr.values() for seq in g.values() for x in seq] + list(sits.values()):
            x0, x1, y0, y1 = bbox(a)
            L = max(L, ANCHOR[0] - x0); R = max(R, x1 - ANCHOR[0]); U = max(U, ANCHOR[1] - y0); D = max(D, y1 - ANCHOR[1])
    half = int(np.ceil(max(L, R) * k)) + PAD
    up, down = int(np.ceil(U * k)) + PAD, int(np.ceil(D * k)) + PAD
    w, h = half * 2, up + down
    layout = []
    for t, (fr, sits) in enumerate(tiers):
        seq = []
        dirs = []
        for g in range(4):
            e = {}
            for kind in ('idle', 'run', 'attack'):
                e[kind] = [len(seq), len(fr[g][kind])]; seq += fr[g][kind]
            dirs.append(e)
        sit = {}
        for s, a in sits.items(): sit[s] = len(seq); seq.append(a)
        rows = (len(seq) + COLS - 1) // COLS
        atlas = Image.new('RGBA', (w * COLS, h * rows), (0, 0, 0, 0))
        for i, a in enumerate(seq):
            im = Image.fromarray(a).resize((round(192 * k), round(192 * k)), Image.LANCZOS)
            atlas.alpha_composite(im, (int((i % COLS) * w + half - ANCHOR[0] * k), int((i // COLS) * h + up - ANCHOR[1] * k)))
        atlas.save(os.path.join(OUT, f'{hero}_{t}.png'), optimize=True)
        layout.append({'dirs': dirs, 'sit': sit, 'n': len(seq)})
        print(hero, t, 'кадров', len(seq), 'атлас', atlas.size)
    meta[hero] = {'w': w, 'h': h, 'foot': down, 'cols': COLS, 'tiers': layout}
    print(hero, 'кадр', w, 'x', h)
for f in ('knight_m.png', 'knight_f.png', 'mage_m.png', 'mage_f.png'):  # прежние атласы одним файлом на героя
    if os.path.exists(os.path.join(OUT, f)): os.remove(os.path.join(OUT, f))

ts = ('// Сгенерировано tools/hero_sheets.py, руками не править.\n'
      '// Атлас героя на комплект: assets/heroes/<герой>_<комплект>.png, кадры w x h по cols в ряд, ноги в foot px от низа кадра.\n'
      '// Комплект 0 - рубаха, 1 - из сундука, 2 - улучшенный, 3 - адский. dirs по направлениям игры (0 вниз, 1 влево, 2 вправо, 3 вверх):\n'
      '// [первый кадр, сколько]; sit - кадр героя на лавке (left, right, bottom), есть не у всех комплектов.\n'
      'export interface HeroAnim { idle: [number, number]; run: [number, number]; attack: [number, number] }\n'
      'export interface HeroTierSheet { dirs: HeroAnim[]; sit: Partial<Record<\'left\' | \'right\' | \'bottom\', number>>; n: number }\n'
      f'export const HERO_SHEETS: Record<string, {{ w: number; h: number; foot: number; cols: number; tiers: HeroTierSheet[] }}> = {json.dumps(meta)};\n')
open(os.path.join(ROOT, 'client/src/game/heroes.gen.ts'), 'w').write(ts)
