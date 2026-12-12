// Контент мира: карты, объекты, задания. Логика движка сюда не лезет.
import type { MonsterKind } from './config.ts';

export type LocId = 'edge' | 'village' | 'house' | 'forest' | 'lake';

/*
 Легенда карт:
  . трава   , трава с цветами   : тропинка   _ пол дома
  T дерево  R камень  B куст  ~ вода  = причал  F забор  # стена/здание  X непроходимо
  E туманный переход на карту мира   A точка прихода с карты мира
  P старт новой игры   o точка у двери   x выход из дома в деревню
  Объекты: t мусор  m стройматериал  C костёр  S указатель  D дверь дома  g калитка
           b кровать игрока 1  n кровать игрока 2  K сундук рыцаря  M сундук волшебника
           c общий сундук  L стол  p растение в горшке  N рыбак  f место рыбалки (берег)
           q место рыбалки (причал)
*/

export interface Rect { x: number; y: number; w: number; h: number }

export interface SpawnDef { kind: MonsterKind; count: number; zone: Rect }

export interface LocationDef {
  id: LocId;
  name: string;
  indoor: boolean;
  map: string[];
  spawns: SpawnDef[];
  /** daily: обновляется после сна. untilFreed: обновляется после сна, пока не освобождена. */
  respawn: 'none' | 'daily' | 'untilFreed';
  freedFlag?: string;
  /** Нарисованный фон вместо тайлов: [до восстановления, после]. Карта тогда только задаёт проходимость. */
  backdrop?: [string, string];
}

export const LOCATIONS: Record<LocId, LocationDef> = {
  edge: {
    id: 'edge', name: 'Лесная опушка', indoor: false, spawns: [], respawn: 'none',
    backdrop: ['forest/forest_edge', 'forest/forest_edge'],
    // Сетка под фон assets/forest/forest_edge.jpg (1920x832), генератор: tools/forest_edge_map.py.
    map: [
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXEEEEEXXXXXXXXXXXXXXXXX',
      'XXXXXXX...................XXXX.............XXXX.............',
      'XXXXXXX...................XXXX...............X..............',
      'XXXXXXX...................XXXX..............................',
      'XXXXXXX...................XXXX..............................',
      'XXXXXXX....XXX............XXXX...XXXX.......................',
      'XXXXXXX....XXX....XXXX...........XXXX.............XXXX......',
      'XXXXXXX...XXXXX...XXXX.XXX........................XXXX......',
      'X.........XXXXX...................................XXXX......',
      'X......XXXXXXXX...................................XXXX..XXXX',
      'X......XXXX.............................XXXXX.....XXXX..XXXX',
      'X.......................................XXXXX.....XXXX..XXXX',
      'X.......................................XXXXX...........XXXX',
      'X.......................................XXXXX...............',
      'X...........................................................',
      'X................XXXXXX................................XXXXX',
      'X................XXXXXX.X..............................XXXXX',
      'X......................................................XXXXX',
      'X........................................XX............XXXXX',
      'XXXXXX.................................................XXXXX',
      'XXXXXX.XXXXXXXX....................................XXXXXXXXX',
      'XXXXXX.XXXXXXXX..XX............................XXX.XXXXXXXXX',
      'XXXXXX.XXXXXXXX..................XX............XXX.XXXXXXXXX',
      'XXXXXXXXXXXXXXX.............P.........XXXXXXXX.XXX.XXXXXXXXX',
      'XXXXXXXXXXXXXXX.......................XXXXXXXX..XX.XXXXXXXXX',
      'XXXXXXXXX.............................XXXXXXXX..XX.XXXXXXXXX',
    ],
  },
  village: {
    id: 'village', name: 'Заброшенная деревня', indoor: false, spawns: [], respawn: 'none',
    backdrop: ['village/village_ruined', 'village/village_restored'],
    // Сетка под фон assets/village/*.jpg (1280x960), генератор: tools/village_map.py.
    map: [
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############......XXXXXXXXXXXXXXXX',
      'XXXXX#############......XXXXXXXX...XXXXX',
      'XXXXX#############......XXXXXXXX...XXXXX',
      'XXXXX#############......XXXXXXXX.XXXXXXX',
      'XXXXX#############..X...XXXXXXX..XXXXXXX',
      'XXXXX#############..X...XXXXXXX..XXXXXXX',
      'XX.XX#############....t...XXXXX......XXX',
      'XXXXX#############XX........X........XXX',
      'XX.XX#########D###......t...............',
      'XX............o..S...........m..........',
      'X.....X.t...............................',
      'X.....................XXX..........m....',
      'XX.........t...XX.XCXXXXX...X.........X.',
      'XX..X..........XX.XXXX..................',
      'X.XXXXXXXXXX......XXX.............t.....',
      'X.XXXXXXXXXX.t....XXX.....m....t........',
      'X.XXXXXXXXXX........................XXXX',
      'X.XXXXXXXXXX.......P..t........XXX..XXXX',
      'XXXXXXXXXXXX...................XXX..XXXX',
      'XXXX........m...X.......X..t........XXXX',
      'XXXXXX..........X.......X...m......XXXXX',
      'XXXXXXXXXXX..t..X.......X......XXXXXXXXX',
      'XXXXXXXXXXXXXXXXX.......XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX:::::::XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX:::::::XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX...A...XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX:::::::XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXEEEEEEEXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXEEEEEEEXXXXXXXXXXXXXXXX',
    ],
  },
  house: {
    id: 'house', name: 'Дом', indoor: true, spawns: [], respawn: 'none',
    backdrop: ['house/house', 'house/house'],
    // Сетка под фон assets/house/house.jpg (1447x1087, клетка ~90 px фона), генератор фона и спящих: tools/house_assets.py.
    // Кровати, сундук, камин и стол уже на картинке. Сундук один: снаряжение по сюжету, потом общий.
    map: [
      '################',
      '################',
      '################',
      '#XXXX###########',
      '#XXXX___XcXXXXX#',
      '#XXXb_____XXXXX#',
      '#XX_______XXX__#',
      '#XXXn_____XXX__#',
      '#XXXX__o_______#',
      '#######__#######',
      '#######xx#######',
      '################',
    ],
  },
  forest: {
    id: 'forest', name: 'Лесная поляна', indoor: false, respawn: 'daily',
    spawns: [
      { kind: 'rat', count: 9, zone: { x: 8, y: 2, w: 30, h: 24 } },
      { kind: 'deer', count: 5, zone: { x: 6, y: 2, w: 32, h: 24 } },
    ],
    map: [
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
      'TTT....,....TT.......TTT....,.....TTTTTT',
      'TT...B...........,.......R........,..TTT',
      'T...TT.....R.........TT..............BTT',
      'T...TT..........,....TT.....TT.........T',
      'T..........B..............,.TT...R.....T',
      'T.....,.........TTT...................TT',
      'T..R...........TTTT.......B.......,...TT',
      'TT.........,....TT..........TTT........T',
      'T.......TT............R.....TTT........T',
      'T.......TT.....,...................B...T',
      'T..............................,.......T',
      'E:.......B.........TT......R...........T',
      'E::::::::::::::....TT.........,........T',
      'E:A...........::::::::::::.............T',
      'E..........,.............::::..TT......T',
      'T.....R..................,....:TT......T',
      'TT.........TTT.................:.....R.T',
      'T..,.......TTT.....B.....R.....:.......T',
      'T................................,.....T',
      'T...TT......,.........TT...............T',
      'T...TT................TT......B........T',
      'T.........R....,...............TT..,...T',
      'TT..............................TT.....T',
      'T.....,....B.......TT.....,............T',
      'TTT................TT.............R..TTT',
      'TTTTTT.....TTT............TTT.....TTTTTT',
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
  },
  lake: {
    id: 'lake', name: 'Тихое озеро', indoor: false, respawn: 'untilFreed', freedFlag: 'lakeFreed',
    spawns: [
      { kind: 'toad', count: 6, zone: { x: 6, y: 9, w: 32, h: 17 } },
      { kind: 'slime', count: 4, zone: { x: 2, y: 16, w: 30, h: 10 } },
    ],
    map: [
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
      'TT....,.....TTT......,.......TTTTTTTTTTT',
      'T.....................~~~~~~~~~~~~~~~TTT',
      'T...TT....R.......~~~~~~~~~~~~~~~~~~~~TT',
      'T...TT..........~~~~~~~~~~~~~~~~~~~~~~~T',
      'T..........,...~~~~~~~~~~~~~~~~~~~~~~~~T',
      'T....####.....f~~~~~~~~~~~~~~~~~~~~~~~~T',
      'T....####....~~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'T....####...f~~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'T......N.....~~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'T...........======q~~~~~~~~~~~~~~~~~~~~T',
      'T..B.........~~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'E:...........f~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'E:A..,........~~~~~~~~~~~~~~~~~~~~~~~~~T',
      'E::::..........~~~~~~~~~~~~~~~~~~~~~~~~T',
      'E....::::.......f~~~~~~~~~~~~~~~~~~~~~~T',
      'T........::::.....~~~~~~~~~~~~~~~~~~~~TT',
      'T..R.........:::.....~~~~~~~~~~~~~~~~~TT',
      'T......,........::.....~~~~~~~~~~~~~TTTT',
      'TT....TT..........:.....f~~~~~~~~~~TTTTT',
      'T.....TT...B.......:.........,......TTTT',
      'T......................R.............TTT',
      'T..,.......TT..............,..........TT',
      'T..........TT.......B..................T',
      'TT.....R...........................TT..T',
      'T..........,.........TT......R.....TT..T',
      'TTT..................TT...............TT',
      'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
  },
};

/** Точки на карте мира. Новые места добавляются сюда. */
// Карта мира - картинки Димы (assets/world/*.jpg), показываем ту, где видны все открытые места.
// Пещера на последней картинке есть, в игре её пока нет: флаг unlock_cave никто не ставит.
export const WORLD_MAP_IMAGES: { img: string; flag?: string }[] = [
  { img: 'world/map_3_cave', flag: 'unlock_cave' },
  { img: 'world/map_2_lake', flag: 'unlock_lake' },
  { img: 'world/map_1_forest' },
];
/** Места на карте: x, y - подпись места на картинке, в процентах. */
export interface MapNode { id: string; name: string; x: number; y: number; loc: LocId; unlockFlag?: string }
export const WORLD_MAP: MapNode[] = [
  { id: 'village', name: 'Деревня', x: 40.9, y: 57.7, loc: 'village' },
  { id: 'forest', name: 'Лесная поляна', x: 26.8, y: 39.9, loc: 'forest', unlockFlag: 'unlock_forest' },
  { id: 'lake', name: 'Тихое озеро', x: 57.6, y: 34.7, loc: 'lake', unlockFlag: 'unlock_lake' },
];

// ---------- Задания ----------

export type StepDef =
  | { type: 'interact'; target: string; text: string }
  | { type: 'collect'; tag: string; text: string }
  | { type: 'chest'; text: string }
  | { type: 'visit'; loc: LocId; text: string }
  | { type: 'clear'; loc: LocId; text: string }
  | { type: 'flag'; flag: string; text: string }
  | { type: 'sleep'; text: string };

export interface QuestDef {
  id: string;
  title: string;
  intro?: string;
  steps: StepDef[];
  rewardXp: number;
  onComplete: { setFlags: string[]; next?: string; message: string };
}

export const QUESTS: QuestDef[] = [
  {
    id: 'prologue',
    title: 'Пролог. Новый дом',
    intro: 'Двое путников долго шли по пустым дорогам. Города опустели, в лесах бродят звери, а старые тропы заросли. ' +
      'Под вечер лесная тропа вывела их на опушку. За деревьями виднеются крыши заброшенной деревушки. Может, там и будет их новый дом?',
    steps: [
      { type: 'visit', loc: 'village', text: 'Пройдите по лесной тропе к деревне' },
      { type: 'collect', tag: 'trash', text: 'Соберите мусор в деревне' },
      { type: 'interact', target: 'campfire', text: 'Разожгите костёр и сожгите мусор' },
      { type: 'collect', tag: 'material', text: 'Соберите стройматериалы: доски, брёвна и камни' },
      { type: 'interact', target: 'house', text: 'Постройте дом из стройматериалов' },
      { type: 'chest', text: 'Зайдите в дом и откройте сундук' },
      { type: 'sleep', text: 'Лягте спать в своей кровати' },
    ],
    rewardXp: 30,
    onComplete: { setFlags: ['unlock_forest'], next: 'forest', message: 'Дом восстановлен! На карте мира открылась Лесная поляна.' },
  },
  {
    id: 'forest',
    title: 'Миссия 1. Лесная поляна',
    steps: [
      { type: 'visit', loc: 'forest', text: 'Выйдите через туман за калиткой и отправьтесь на Лесную поляну' },
      { type: 'clear', loc: 'forest', text: 'Очистите поляну от крыс' },
      { type: 'flag', flag: 'cooked', text: 'Вернитесь домой и пожарьте мясо на костре' },
      { type: 'sleep', text: 'Отдохните: лягте спать дома' },
    ],
    rewardXp: 60,
    onComplete: { setFlags: ['unlock_lake'], next: 'lake', message: 'Поляна спокойна. На карте мира появилось Тихое озеро.' },
  },
  {
    id: 'lake',
    title: 'Миссия 2. Тихое озеро',
    steps: [
      { type: 'visit', loc: 'lake', text: 'Отправьтесь к Тихому озеру' },
      { type: 'clear', loc: 'lake', text: 'Освободите озеро от жаб и слизней' },
      { type: 'interact', target: 'fisherman', text: 'Поговорите с рыбаком' },
    ],
    rewardXp: 100,
    onComplete: { setFlags: ['lakeFreed', 'fishing'], message: 'Рыбак научил вас рыбачить! Озеро теперь безопасно навсегда.' },
  },
];

export const FISHERMAN_LINES = {
  before: ['Осторожно! Жабы и слизни захватили берег, я тут неделю из хижины не выхожу...'],
  thanks: [
    'Вы их прогнали? Спасибо, добрые люди!',
    'Я старый рыбак, всю жизнь на этом озере. Держите удочки, у меня их много.',
    'Встаньте на берегу или на причале, закиньте и ждите поклёвку. Как поплавок дёрнется - подсекайте!',
  ],
  idle: ['Клюёт сегодня хорошо. Щука редко попадается, но бывает.', 'Заходите почаще, вдвоём рыбачить веселее.'],
};
