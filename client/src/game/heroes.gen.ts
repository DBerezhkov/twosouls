// Сгенерировано tools/hero_sheets.py, руками не править.
// Атлас героя: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.
// Комплект 0 - до сундука, 1 - со снаряжением. walk: комплект -> сколько кадров шага из PixelLab после 7 обычных.
export const HERO_SHEETS: Record<string, { w: number; h: number; cols: number; foot: number; walk?: Record<number, number> }> = {"knight_m": {"w": 112, "h": 106, "cols": 22, "foot": 4, "walk": {"0": 6, "1": 15}}, "knight_f": {"w": 102, "h": 103, "cols": 13, "foot": 4, "walk": {"0": 6}}, "mage_m": {"w": 104, "h": 105, "cols": 13, "foot": 4, "walk": {"0": 6}}, "mage_f": {"w": 116, "h": 107, "cols": 13, "foot": 4, "walk": {"0": 6}}};
