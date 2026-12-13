// Контент мира: карты, объекты, задания. Логика движка сюда не лезет.
import type { MonsterKind } from './config.ts';
import { CAVE_FLOORS, caveFlag, generateArea, generateCave } from './caves.ts';
import { campFlag, REGIONS, type RegionId } from './regions.ts';

export type CaveFloorId = `cave${2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`;
export type LocId = 'edge' | 'village' | 'house' | 'forest' | 'lake' | 'cave' | CaveFloorId | RegionId;

/*
 Легенда карт:
  . трава   , трава с цветами   : тропинка   _ пол дома
  T дерево  R камень  B куст  ~ вода  = причал  F забор  # стена/здание  X непроходимо
  E туманный переход на карту мира   A точка прихода с карты мира
  P старт новой игры   o точка у двери   x выход из дома в деревню
  Объекты: t мусор  m стройматериал  C костёр  S указатель  D дверь дома  g калитка
           b кровать игрока 1  n кровать игрока 2
           c общий сундук  L стол  p растение в горшке  N рыбак  f место рыбалки (берег)
           q место рыбалки (причал)   v лестница вниз (пещера)   J клетка с кузнецом
           k кузнец у кузницы (виден после спасения)   G грядка огорода
           u ворота в следующий участок лагеря   h склад гоблинов   l надгробие в склепе
           1 2 3 двери склепов на кладбище
  Пещера (временная графика): Q кристалл  I факел  W деревянная опора  U вагонетка (все непроходимы)
  Лагерь, лес, кладбище: Y палатка  O бочка  H ящики  K костёр гоблинов  Z могила  V мёртвое дерево (непроходимы)
           w паутина (проходима, украшение)
*/

export interface Rect { x: number; y: number; w: number; h: number }

/** needFlag: появляется, только когда в мире стоит флаг. Боссы (MONSTERS[kind].boss) после победы не появляются. */
export interface SpawnDef { kind: MonsterKind; count: number; zone: Rect; needFlag?: string }

export interface LocationDef {
  id: LocId;
  name: string;
  indoor: boolean;
  map: string[];
  spawns: SpawnDef[];
  /** daily: обновляется после сна. untilFreed: обновляется после сна, пока не освобождена. */
  respawn: 'none' | 'daily' | 'untilFreed';
  freedFlag?: string;
  /** Нарисованный фон вместо тайлов: [до восстановления, после, после с кузнецом]. Карта тогда только задаёт проходимость. */
  backdrop?: [string, string, string?];
  /** Флаг мира, без которого сюда нельзя попасть с карты мира. */
  unlockFlag?: string;
  /** Рекомендуемый уровень (для карты мира и выбора этажа). */
  lvl?: string;
  /** Цвета временной графики (области без картинок). outdoor: стены рисуются чащей, а не скалой. */
  theme?: { floor: number; wall: number; accent: number; outdoor?: boolean };
  /** Склеп: выход ведёт к своей двери на этой локации, на карте мира места нет. */
  parent?: LocId;
  /** Полумрак: затемнение экрана, 0-1. */
  dark?: number;
  /** Ключ фоновой музыки из MUSIC (client/public/assets/music). Нет файла - тишина. */
  music?: string;
}

export const LOCATIONS: Record<LocId, LocationDef> = <Record<LocId, LocationDef>><unknown>{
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
    id: 'village', name: 'Заброшенная деревня', indoor: false, spawns: [], respawn: 'none', lvl: '1', music: 'village',
    backdrop: ['village/village_ruined', 'village/village_restored', 'village/village_smith'],
    // Сетка под фон assets/village/*.jpg (1280x960), генератор: tools/village_map.py.
    // Фоны: разрушенная, после ремонта дома, после ремонта с освобождённым кузнецом (флаг smithFreed).
    map: [
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXX#############............XXXXXXXXXX',
      'XXXXX#############..X...............XXXX',
      'XXXXX#############..X........m..........',
      'XXXXX##########D##................t.....',
      'XX.XXXXXX...XX.o.S..t...................',
      'X..........................t........m...',
      'X.....m...t....XXX....XXX...............',
      'X.X.X..........XXXXXXXXXX...............',
      'X.XXXXXXXXXXX.....XCXX.........k.....t..',
      'X.XXXGXXXGXXX.....XXXX.........t........',
      'X.XXXXXXXXXXX.....XXXX....m.............',
      'X...XXXXXXXXX.t....................XXXXX',
      'X...XXXGXXXXX.......P..t...........XXXXX',
      'X...XXXXXXXXX...................m..XXXXX',
      'XX..............X.......X..........XXXXX',
      'XXXXX........t..X.......X.t...........XX',
      'XXXXXXXXX......XX.......X..........XXXXX',
      'XXXXXXXXXXXX...XX.....X.X.......XXXXXXXX',
      'XXXXXXXXXXXXXXXXX.....X.XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXX...XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX......XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX...A...XXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXEEEEEEXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXEEEEEEXXXXXXXXXXXXXXXX',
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
    id: 'forest', name: 'Лесная поляна', indoor: false, respawn: 'daily', unlockFlag: 'unlock_forest', lvl: '1-3', music: 'forest',
    backdrop: ['forest/forest', 'forest/forest'],
    // Сетка под фон assets/forest/forest.jpg (1792x896), генератор: tools/wild_maps.py.
    spawns: [
      { kind: 'rat', count: 10, zone: { x: 3, y: 2, w: 48, h: 22 } },
      { kind: 'deer', count: 5, zone: { x: 3, y: 2, w: 48, h: 22 } },
    ],
    map: [
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXX....XXXXXXXXXXX....................XXXXXX.......',
      'XXXXXXXX....XXXXXXXX.......XX....XXXXX.....XXXXXX.......',
      'XXXXXXXX....XXXXXXXX.......XXXXXXXXXXX.....XXXXXXXXXXXX.',
      'XXXXX.......XXXXXXXX....XX.XXXXXXXXXXX...........XXXXXX.',
      'XX..........XXXXXXX........XX....XXXXX...........XXXXXX.',
      'XX..........XXXXXXX..............XXXXX...........XXXXXX.',
      'XX..........XXXXXXX..............XXXXXXX................',
      'XX..........XXXXXXX...................XX............XXXX',
      'XX..XXXXX...XX.......XXXXX...........XXXXXXXX.......XXXX',
      'XX..XXXXXX..XX.......XXXXX...........XXXXXXXX....XXXXXXX',
      'XXXXXXXXXX...........XXXXX..X........XXXXXXXX....XXXXXXX',
      'XXXXXX.........XXXXX.XXXXXXX...................XXXXXXXXX',
      'XXXXXX.........XXXXX......XX............XXX....XXXXXXXXX',
      'XX........XXXXXXXXXX...........................XXXXXXXXX',
      'XX........XXXXXXXX.........................XXXXXXXXXXXXX',
      'XX........XXXXXXXX.........................XXXX...XXXXXX',
      'XX........XXXXXXXX...........XXXXXXX.......XXXX.....XXXX',
      'XXXXXXXX..XXXXXXXX....XXXXXX.XXXXXXXXXX.............XXXX',
      'XXXXXXXX..............XXXXXX...XXXXXXXX.............XXXX',
      'XXXXXXXX...........XXXXXXXXX...XXXXXX...............XXXX',
      'XXXXXXXXXX........XXXXXXXXXX......XXX...........XXXXXXXX',
      'XXXXXXXXXXXXXXXX..XXXXXXXXXX...........XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXX..XXXXXXXXXX...........XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXX..A.XXXXXXXXX.XXXXXX....XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXX....XXXXXXXXX.XXXXXX....XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXEEEEXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
    ],
  },
  lake: {
    id: 'lake', name: 'Тихое озеро', indoor: false, respawn: 'untilFreed', freedFlag: 'lakeFreed', unlockFlag: 'unlock_lake', lvl: '2-4', music: 'lake',
    backdrop: ['lake/lake', 'lake/lake'],
    // Сетка под фон assets/lake/lake.jpg (1792x896), генератор: tools/wild_maps.py. Хижина и рыбак нарисованы на фоне.
    spawns: [
      { kind: 'slime', count: 10, zone: { x: 7, y: 14, w: 42, h: 12 } },
      { kind: 'crab', count: 5, zone: { x: 18, y: 10, w: 34, h: 12 } },
      // мини-босс у пирса (решение Димы 2026-12-13)
      { kind: 'bigCrab', count: 1, zone: { x: 39, y: 8, w: 5, h: 2 } },
    ],
    map: [
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXX....XXXXXXXXXXXXXXXX~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXX....XXXXXX~~X~~~~~~~~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXX....XXXXXXX~~~~~~~~~~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXX......XXXXX~~~~~~~~~~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXXX.....XXXXX~~~~~~~~~~~.~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXXX.....XXXXX.~~~.~.......f.~~~~~~~~~~~',
      'XXXXXXXXXXXXXXXXXXXX.....XXXXX...f..........q~~~~~~~~~~~',
      'XXXXXXXXXXXXX.........................f~~~~~~~~~~~~~~~~~',
      'XXXXXXXXXXXXX...N.............XXX~~~~~~~~~~~~~~~~~~~~~~~',
      'XXXXXXXX.XXXX.................XXX~~~~~~~~~~~~~~~~~~~~~~X',
      'XXXXXXXX.XXXX.................XXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXX...........................XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXX......XX...................XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXX............................................XXXXX',
      'XXXXX........XXX.....XXX...........................XXXXX',
      'XXXXX....XX..XXX.....XXX...........................XXXXX',
      'XXXXX....XX..XXX.XXX.....................XX.....XXXXXXXX',
      'XXXXX........XXX.XXX.....................XX.....XXXXXXXX',
      'XXXXXXXXX....XXX...............XXXXXXX.......XXXXXXXXXXX',
      'XXXXXXXXX..XXXX................XXXXXXX.......XXXXXXXXXXX',
      'XXXXXXXXX..XXXX................XXXXXXX.......XXXXXXXXXXX',
      'XXXXXXXXX..XXXX.XXXX..............XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXX..XXXX.XXXX......A.......XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXX..XXXX.XXXX..............XXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXEEEEEXXXXXXXXXXXXXXXXXXXXXXXXXXX',
    ],
  },
  cave: {
    id: 'cave', name: 'Пещера. Этаж 1: Верхние пещеры', indoor: false, respawn: 'daily', unlockFlag: caveFlag(1), lvl: '3-5', music: 'cave',
    backdrop: ['cave/cave', 'cave/cave'],
    // Сетка под фон assets/cave/cave.jpg (1792x896), генератор: tools/wild_maps.py.
    spawns: [
      { kind: 'caveRat', count: 10, zone: { x: 8, y: 9, w: 40, h: 15 } },
    ],
    map: [
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX.EEEE.XXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX......XXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX......XXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX...A..XXXXX',
      'XXXXXXXXXXXXXXXXX.....XXXXXXXXXXXXXXXXXXXXXXX......XXXXX',
      'XXXXXXXXXXXXXXXXX.....XXXXXXXXXXXXXXXXXXXXXXX......XXXXX',
      'XXXXXXXXXXXXXXXXX.....XXXXXXXXXXXXXXXXXXXXXXX.XX...XXXXX',
      'XXXXXXXX..............XXXXXXXXXXXXXXXXXXXXXXX.XX...XXXXX',
      'XXXXXXXX...........XXXXXXXXXXXXX........XXXXX.XX...XXXXX',
      'XXXXXXXX...........XXXXXXXXXXXXX...................XXXXX',
      'XXXXXXXX...........XXXXXXXXXXXXX.....XXXXXX........XXXXX',
      'XXXXXXXX....................XXXX.....XXXXXX........XXXXX',
      'XXXXXXXX...XXXX......................XXXXXX........XXXXX',
      'XXXXXXXXX..XXXX................XXXX..XXXXXX....XXXXXXXXX',
      'XXXXXXXXXXXXX..................XXXX............XXXXXXXXX',
      'XXXXXXXXXXXXX............XX....XXXX..........XXXXXXXXXXX',
      'XXXXXXXXXXXXX............XX..................XXXXXXXXXXX',
      'XXXXXXXXX................XX..................XXXXXXXXXXX',
      'XXXXXXXX.........XXX.XXXXXXXXXX................XXXXXXXXX',
      'XXXXXXXX.........XXX.XXXXXXXXXX..............XXXXXXXXXXX',
      'XXXXXXXXXX..v........XXXXXXXXXX.....XX.......XXXXXXXXXXX',
      'XXXXXXXXXXXXXX.......XXXXXXXXXX..............XXXXXXXXXXX',
      'XXXXXXXXXXXXXX..............XXX......XXXXXX....XXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX',
    ],
  },
};

// Этажи пещеры 2-10: карты из генератора (shared/caves.ts), графика временная.
for (const f of CAVE_FLOORS) {
  const gen = generateCave(f);
  const id = `cave${f.n}` as CaveFloorId;
  LOCATIONS[id] = {
    id, name: `Пещера. Этаж ${f.n}: ${f.name}`, indoor: false, respawn: 'daily', map: gen.map, spawns: gen.spawns,
    unlockFlag: caveFlag(f.n), lvl: f.lvl, theme: f.theme, music: f.boss ? 'boss' : 'cave',
  };
}

// Области версии 0.3: лагерь, тёмный лес, кладбище, склепы (shared/regions.ts).
for (const r of REGIONS) {
  const gen = generateArea(r, r.name);
  LOCATIONS[r.id] = {
    id: r.id, name: r.name, indoor: false, respawn: 'daily', map: gen.map, spawns: gen.spawns,
    unlockFlag: r.unlockFlag, lvl: r.lvl, theme: r.theme, music: r.music, parent: r.parent, dark: r.dark,
  };
}

/** Точки на карте мира. Новые места добавляются сюда. */
// Карта мира - картинки Димы (assets/world/*.jpg), показываем ту, где видны все открытые места.
export const WORLD_MAP_IMAGES: { img: string; flag?: string }[] = [
  { img: 'world/map_3_cave', flag: 'unlock_cave' },
  { img: 'world/map_2_lake', flag: 'unlock_lake' },
  { img: 'world/map_1_forest' },
];
/** Места на карте: x, y - подпись места на картинке, в процентах. */
export interface MapNode { id: string; name: string; x: number; y: number; loc: LocId; unlockFlag?: string; lvl?: string;
  /** Подписи нет на картинке карты: клиент пишет название сам (пока нет новой картинки карты). */
  label?: boolean }
export const WORLD_MAP: MapNode[] = [
  { id: 'village', name: 'Деревня', x: 40.9, y: 57.7, loc: 'village', lvl: '1' },
  { id: 'forest', name: 'Лесная поляна', x: 26.8, y: 39.9, loc: 'forest', unlockFlag: 'unlock_forest', lvl: '1-3' },
  { id: 'lake', name: 'Тихое озеро', x: 57.6, y: 34.7, loc: 'lake', unlockFlag: 'unlock_lake', lvl: '2-4' },
  { id: 'cave', name: 'Пещера', x: 67.7, y: 51.4, loc: 'cave', unlockFlag: 'unlock_cave', lvl: '3-10' },
  { id: 'camp', name: 'Лагерь гоблинов', x: 82, y: 30, loc: 'camp', unlockFlag: 'unlock_camp', lvl: '10-12', label: true },
  { id: 'darkForest', name: 'Тёмный лес', x: 13, y: 24, loc: 'darkForest', unlockFlag: 'unlock_darkForest', lvl: '12-14', label: true },
  { id: 'cemetery', name: 'Старое кладбище', x: 64, y: 80, loc: 'cemetery', unlockFlag: 'unlock_cemetery', lvl: '14-16', label: true },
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
      { type: 'clear', loc: 'lake', text: 'Освободите озеро от слизней и крабов' },
      { type: 'interact', target: 'fisherman', text: 'Поговорите с рыбаком' },
    ],
    rewardXp: 100,
    onComplete: { setFlags: ['lakeFreed', 'fishing', 'unlock_cave', caveFlag(1)], next: 'cave', message: 'Рыбак научил вас рыбачить! Озеро теперь безопасно навсегда. На карте мира появилась Пещера.' },
  },
  {
    id: 'cave',
    title: 'Миссия 3. Спасение кузнеца',
    intro: 'Рыбак рассказал, что гоблины утащили в пещеру деревенского кузнеца. Говорят, его держат на самом дне, у Короля гоблинов.',
    steps: [
      { type: 'visit', loc: 'cave', text: 'Спуститесь в пещеру' },
      { type: 'flag', flag: caveFlag(5), text: 'Пробейтесь до логова пещерной крысы (этаж 5)' },
      { type: 'flag', flag: 'boss_bigCaveRat', text: 'Победите Большую пещерную крысу' },
      { type: 'flag', flag: caveFlag(10), text: 'Спуститесь в тронный зал (этаж 10)' },
      { type: 'flag', flag: 'boss_goblinKing', text: 'Победите Короля гоблинов' },
      { type: 'interact', target: 'cage', text: 'Откройте клетку и освободите кузнеца' },
      { type: 'interact', target: 'smith', text: 'Навестите кузнеца в деревне' },
    ],
    rewardXp: 400,
    onComplete: { setFlags: ['forge', 'unlock_camp', campFlag(1)], next: 'camp',
      message: 'Кузнец обжился в деревне и открыл кузницу! Теперь он может улучшить ваше снаряжение. На карте мира появился лагерь гоблинов.' },
  },
  {
    id: 'camp',
    title: 'Миссия 4. Заброшенный лагерь',
    intro: 'Кузнец вспомнил: гоблины растащили всё, что было в деревне, и свезли в свой старый лагерь за пещерой. ' +
      'Там должны быть садовые инструменты и семена. Без них огород у дома так и останется заросшим.',
    steps: [
      { type: 'visit', loc: 'camp', text: 'Отправьтесь в заброшенный лагерь гоблинов' },
      { type: 'flag', flag: campFlag(2), text: 'Очистите внешний частокол, чтобы открыть ворота' },
      { type: 'flag', flag: campFlag(3), text: 'Пробейтесь через палаточный двор к складу' },
      { type: 'interact', target: 'supplies', text: 'Обыщите склад вождя' },
      { type: 'interact', target: 'garden', text: 'Посадите семена на огороде в деревне' },
    ],
    rewardXp: 800,
    onComplete: { setFlags: ['unlock_darkForest'], next: 'darkForest',
      message: 'Огород снова растит урожай! Из лагеря видна тропа на запад: на карте мира появился Тёмный лес.' },
  },
  {
    id: 'darkForest',
    title: 'Миссия 5. Тёмный лес',
    intro: 'На стене склада нацарапана карта: за Тёмным лесом старое кладбище и древний храм. Но в лесу завелись волки, а в чаще плетёт сети что-то огромное.',
    steps: [
      { type: 'visit', loc: 'darkForest', text: 'Войдите в Тёмный лес' },
      { type: 'flag', flag: 'boss_spiderQueen', text: 'Найдите логово в чаще и победите Королеву пауков' },
    ],
    rewardXp: 1200,
    onComplete: { setFlags: ['unlock_cemetery'], next: 'cemetery',
      message: 'Паутина больше не преграждает тропу. На карте мира появилось Старое кладбище.' },
  },
  {
    id: 'cemetery',
    title: 'Миссия 6. Старое кладбище',
    intro: 'Говорят, ключ от древнего храма похоронен вместе с последним рыцарем ордена. Но рыцарь не спит спокойно.',
    steps: [
      { type: 'visit', loc: 'cemetery', text: 'Отправьтесь на Старое кладбище' },
      { type: 'flag', flag: 'crypt1_read', text: 'Осмотрите Северный склеп' },
      { type: 'flag', flag: 'crypt2_read', text: 'Осмотрите Восточный склеп' },
      { type: 'flag', flag: 'boss_risenKnight', text: 'Откройте склеп рыцаря и победите Восставшего рыцаря' },
    ],
    rewardXp: 2000,
    onComplete: { setFlags: ['templeKey'],
      message: 'Ключ от древнего храма у вас! Дорога к храму откроется в следующей главе.' },
  },
];

export const CAMP_LINES = {
  supplies: ['Среди ящиков с награбленным - садовые грабли, лопата, лейка и мешочки с семенами.', 'Морковь, лук, капуста. Пора домой, к огороду!'],
  guarded: 'Часовые не дадут спокойно обыскать склад',
  empty: 'Склад пуст: всё полезное вы уже забрали',
};

export const CRYPT_LINES: Record<string, string[]> = {
  crypt1: ['На плите выбито: «Здесь покоится оруженосец ордена. Его господин спит под третьей печатью».'],
  crypt2: ['Надпись на саркофаге: «Ключ от храма унёс с собой последний рыцарь. Две печати сняты - третья откроется».'],
  locked: ['Тяжёлая плита с тремя печатями. Две из них, похоже, связаны с другими склепами.'],
  guarded: ['Мертвецы не дадут прочитать надпись'],
};

export const SMITH_LINES = {
  freed: [
    'Неужто люди? Я уж думал, сгнию в этой клетке...',
    'Спасибо вам! Гоблины заставляли меня ковать им ножи день и ночь.',
    'Я слышал, вы отстроили деревню у ручья. Пустите старого кузнеца? Я поставлю там кузницу.',
  ],
  welcome: [
    'Ну вот, горн снова горит! Тут мне и место.',
    'Приносите снаряжение: металл у меня добрый, сделаю вдвое крепче.',
  ],
  idle: ['Заходите, подправлю снаряжение.', 'Гоблины говорили про старую кузницу глубоко под землёй. Адский огонь... Сказки, наверное.'],
};

export const FISHERMAN_LINES = {
  before: ['Осторожно! Слизни и крабы захватили берег, я тут неделю из хижины не выхожу...'],
  thanks: [
    'Вы их прогнали? Спасибо, добрые люди!',
    'Я старый рыбак, всю жизнь на этом озере. Держите удочки, у меня их много.',
    'Встаньте на причале, закиньте и ждите. Повезёт - рыба сама попадётся, а не повезёт - закиньте ещё раз.',
  ],
  idle: ['Клюёт сегодня хорошо. Щука редко попадается, но бывает.', 'Заходите почаще, вдвоём рыбачить веселее.'],
};
