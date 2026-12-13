// Сгенерировано tools/hero_sheets.py, руками не править.
// Атлас героя: строка = комплект*4 + направление (0 вниз, 1 вправо, 2 вверх, 3 влево), столбец = кадр.
// Комплект 0 - до сундука, 1 - со снаряжением. walkTiers: у этих комплектов шаг из PixelLab, 6 кадров после 7 обычных.
export const HERO_SHEETS: Record<string, { w: number; h: number; cols: number; foot: number; walkTiers?: number[] }> = {"knight_m": {"w": 112, "h": 106, "cols": 13, "foot": 4, "walkTiers": [0, 1]}, "knight_f": {"w": 102, "h": 103, "cols": 13, "foot": 4, "walkTiers": [0]}, "mage_m": {"w": 104, "h": 105, "cols": 13, "foot": 4, "walkTiers": [0]}, "mage_f": {"w": 116, "h": 107, "cols": 13, "foot": 4, "walkTiers": [0]}};
