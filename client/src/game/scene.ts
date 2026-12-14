// Игровая сцена: карта, персонажи, монстры, управление, эффекты.
import Phaser from 'phaser';
import { ABILITIES, CLASSES, CROPS, ITEMS, MONSTERS, TILE, TROPHIES, type ClassId, type Gender } from '../../../shared/config.ts';
import { LOCATIONS, type LocId } from '../../../shared/content.ts';
import { chainOf } from '../../../shared/regions.ts';
import { RUNES } from '../../../shared/temple.ts';
import { MONSTER_ART, MUSIC, type MonArt } from './assets.ts';
import {
  approachPoint, findPath, getMap, isExitPx, moveWithCollision, type MapObj, type ParsedMap,
} from '../../../shared/maps.ts';
import type { Fx, MonsterPub, PlayerPub } from '../../../shared/types.ts';
import { drawFisherman, drawGroundTile, drawObject, drawSleeper, OBJ_SIZE, type ObjArt } from './art.ts';
import { OCCLUDERS } from './occluders.gen.ts';
import { ATTACK_MS, HERO_K, HERO_SCALE, IDLE_FPS, RUN_FPS, heroAnim, heroKey, heroSit, heroTier, heroUrl, sheetOf } from './heroSprites.ts';
import { HOUSE } from './house.gen.ts';
import { LAKE } from './water.gen.ts';
import { BACKDROP_ANIMS } from './village.gen.ts';
import { GfxPainter } from './painter.ts';
import { S } from './state.ts';
import { musicVolume, onVolumeChange, sfx } from './sound.ts';
import { isTouch, stick } from './stick.ts';
import { pid } from '../../../shared/types.ts';

type Action =
  | { type: 'interact'; id: string }
  | { type: 'revive'; slot: number }
  | null;

interface View {
  id: string;
  g: Phaser.GameObjects.Graphics;
  p: GfxPainter;
  extra: Phaser.GameObjects.Graphics; // полоска здоровья, поплавок, тень героя
  spr?: Phaser.GameObjects.Sprite; // спрайт героя
  bed?: Phaser.GameObjects.Image; // кровать со спящим героем (дом)
  revive?: { at: number; ms: number }; // напарник поднимает этого героя (полоска прогресса)
  label?: Phaser.GameObjects.Text;
  x: number; y: number; tx: number; ty: number;
  dir: number; moving: boolean;
  attackAt: number;
  flashAt: number;
  deadAt: number;
  seen: number;
  enragedAt?: number;
}

export interface HudApi {
  setContext(label: string | null, fn?: () => void): void;
  openWorldMap(onChoose: (loc: LocId) => void, onCancel: () => void): void;
  hint(id: string): void;
  toast(text: string): void;
  isTyping(): boolean;
}

/** Оверлеи режима разработчика. */
export const DEBUG = { collisions: false, spawns: false, coords: false, objects: false };

const RADIUS = 8;
/** Наименьший зум на сенсорном экране: насколько крупно видно героя на телефоне и планшете. */
const TOUCH_MIN_ZOOM = 1.3;

/** Картинки Димы (client/public/assets). Мусор и стройматериалы хранятся в 2x, рисуются в половину. */
const TRASH_IMG = ['trash_tent_rag', 'trash_stone_ruin', 'trash_crate_sack', 'trash_overgrown_heap', 'trash_fence_wheel'];
const MATERIAL_IMG = ['material_planks', 'material_logs', 'material_stones', 'material_planks_rope', 'material_stakes_stones'];

const OBJ_ART: Partial<Record<MapObj['kind'], (o: MapObj) => ObjArt>> = {
  trash: o => (`trash${o.variant}` as ObjArt),
  material: o => (`material${o.variant}` as ObjArt),
  campfire: () => 'campfire',
  sign: () => 'sign',
  gate: () => 'gateBroken',
  bed: o => (o.slot ? 'bed1' : 'bed0'),
  sharedChest: () => 'sharedChest',
  table: () => 'table',
  plant: () => 'plant',
  stairs: o => (o.tag === 'gate' ? 'campGate' : o.tag === 'door' ? 'templeDoor' : 'stairs'),
  cage: () => 'cage',
  supplies: () => 'supplies',
  crypt: () => 'cryptDoor',
  tomb: () => 'tomb',
  plate: () => 'plate', lever: () => 'lever', crystal: () => 'orb', boulder: () => 'boulder', rune: () => 'runeStone',
  plaque: () => 'mirror', hellForge: () => 'hellForge',
};

/** Декорации-тайлы пещеры (непроходимые), временная графика. */
const CAVE_DECO: Record<string, ObjArt> = {
  R: 'stalagmite', Q: 'crystal', I: 'torch', W: 'support', U: 'cart',
  Y: 'tent', O: 'barrel', H: 'crate', K: 'bonfire', Z: 'grave', V: 'deadTree',
  '%': 'redCrystal', '&': 'statue',
};

export class GameScene extends Phaser.Scene {
  hud!: HudApi;
  map!: ParsedMap;
  loc: LocId = 'village';
  private layer: Phaser.GameObjects.GameObject[] = [];
  /** Туман на переходе дальше по цепочке: виден, когда участок зачищен. */
  private exitFogs: Phaser.GameObjects.Image[] = [];
  private objSprites = new Map<string, Phaser.GameObjects.Image>();
  private building?: Phaser.GameObjects.Image;
  private backdrop?: Phaser.GameObjects.Image;
  /** Живая вода поверх фона: ручей в отстроенной деревне, круги и рыбки на озере. */
  private water?: Phaser.GameObjects.Graphics;
  private bgAnims: Phaser.GameObjects.Sprite[] = []; // ручей и флаги поверх фона (tools/village_anim.py)
  private bgAnimKey = '';
  private occ: Phaser.GameObjects.Image[] = []; // деревья, заборы, крыши поверх героев (tools/occluders.py)
  private occKey = '';
  private flame?: Phaser.GameObjects.Graphics;
  /** Живой костёр из кадров Димы: стоит на фоне починенной деревни. */
  private campfire?: Phaser.GameObjects.Sprite;
  private music?: Phaser.Sound.BaseSound;
  private musicKey = '';
  private debugG?: Phaser.GameObjects.Graphics;
  private debugT?: Phaser.GameObjects.Text;
  private trophyLayer: Phaser.GameObjects.GameObject[] = [];
  /** Значки огорода над грядками: что растёт и сколько осталось. */
  private gardenTexts = new Map<string, Phaser.GameObjects.Text>();
  private fisherman?: { g: Phaser.GameObjects.Graphics; x: number; y: number };
  private views = new Map<string, View>();
  private camTarget!: Phaser.GameObjects.Zone;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private marker!: Phaser.GameObjects.Graphics;
  private targetRing!: Phaser.GameObjects.Graphics;

  // моё движение
  me = { x: 0, y: 0, dir: 0, moving: false };
  private path: { x: number; y: number }[] = [];
  private pending: Action = null;
  target: string | null = null; // монстр
  /** Игрок сейчас сам ведёт героя (клавиши или стик): ответный удар не перехватывает управление. */
  private manualMove = false;
  private chaseAt = 0;
  private lastSend = 0;
  private sentMoving = false;
  private exitLatch = true;
  private ready = false;
  private pendingEnter: { loc: LocId; x: number; y: number } | null = null;

  constructor() { super('game'); }

  private lazyTried = new Set<string>();
  /** Догрузка картинки, когда она понадобилась; true - уже в памяти. Второй раз не просим, даже если не загрузилась. */
  private lazySheet(key: string, url: string, w: number, h: number): boolean {
    if (this.textures.exists(key)) return true;
    if (!this.lazyTried.has(key)) {
      this.lazyTried.add(key);
      this.load.spritesheet(key, url, { frameWidth: w, frameHeight: h });
      this.load.start();
    }
    return false;
  }
  /** Атлас героя в нужном комплекте: грузится, когда понадобился (16 атласов сразу - это 18 МБ).
   *  Пока грузится, берём уже загруженный комплект этого героя; нет ни одного - null. */
  private heroTexture(cls: ClassId, g: Gender, tier: number): { key: string; tier: number } | null {
    const key = heroKey(cls, g, tier);
    const s = sheetOf(cls, g);
    if (this.lazySheet(key, heroUrl(cls, g, tier), s.w, s.h)) return { key, tier };
    for (let t = 0; t < 4; t++) if (this.textures.exists(heroKey(cls, g, t))) return { key: heroKey(cls, g, t), tier: t };
    return null;
  }

  preload() {
    for (const k of [...TRASH_IMG, ...MATERIAL_IMG]) this.load.image(k, `assets/props/${k}.png`);
    for (const g of ['m', 'f']) this.load.image(`sleep_${g}`, `assets/house/sleep_${g}.png`);
    this.load.spritesheet('fireplace', 'assets/house/fireplace.png', { frameWidth: HOUSE.fireplace.w, frameHeight: HOUSE.fireplace.h });
    this.load.image('fogRound', 'assets/props/fogRound.png');
    this.load.image('fogLong', 'assets/props/fogLong.png');
    this.load.spritesheet('fireAnim', 'assets/props/fire_anim.png', { frameWidth: 130, frameHeight: 153 });
    // фоны, передний план и музыка грузятся при входе в локацию (enter), листы монстров - при первом монстре
  }

  create() {
    this.makeTextures();
    this.anims.create({ key: 'fireAnim', frames: this.anims.generateFrameNumbers('fireAnim'), frameRate: 10, repeat: -1 });
    this.anims.create({ key: 'fireplace', frames: this.anims.generateFrameNumbers('fireplace'), frameRate: 8, repeat: -1 });
    this.camTarget = this.add.zone(0, 0, 1, 1);
    this.cameras.main.startFollow(this.camTarget, true, 0.15, 0.15);
    this.cameras.main.setBackgroundColor('#1b2a1b');
    this.marker = this.add.graphics().setDepth(5);
    this.debugG = this.add.graphics().setDepth(1e6 + 5);
    this.debugT = this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '11px', color: '#00ff88', stroke: '#000', strokeThickness: 3 }).setDepth(1e6 + 6).setScrollFactor(0);
    this.targetRing = this.add.graphics().setDepth(4);
    this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT', false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (ptr: Phaser.Input.Pointer) => this.onClick(ptr));
    this.scale.on('resize', () => this.fitZoom());
    this.ready = true;
    if (this.pendingEnter) { const e = this.pendingEnter; this.pendingEnter = null; this.enter(e.loc, e.x, e.y); }
  }

  // ---------------- текстуры ----------------

  private makeTextures() {
    const g = this.add.graphics();
    const p = new GfxPainter(g);
    for (const art of Object.keys(OBJ_SIZE) as ObjArt[]) {
      g.clear();
      drawObject(p, art);
      const [w, h] = OBJ_SIZE[art];
      g.generateTexture(art, w, h);
    }
    g.destroy();
  }

  private groundTexture(id: LocId) {
    const key = `ground_${id}`;
    if (this.textures.exists(key)) return key;
    const m = getMap(id);
    const g = this.add.graphics();
    const p = new GfxPainter(g);
    const raw = LOCATIONS[id].map;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const ch = m.ground[y][x];
      const nb = (dx: number, dy: number) => m.ground[y + dy]?.[x + dx] ?? (raw[y + dy]?.[x + dx] ?? 'T');
      drawGroundTile(p, ch, x * TILE, y * TILE, x, y, nb, LOCATIONS[id].theme);
    }
    g.generateTexture(key, m.w * TILE, m.h * TILE);
    g.destroy();
    return key;
  }

  // ---------------- локация ----------------

  /** Ставит в загрузку фоны, передний план и музыку локации, которых ещё нет; true - есть что ждать. */
  private loadLocation(loc: LocId): boolean {
    const L = LOCATIONS[loc];
    const want: [string, string, 'image' | 'audio'][] = [];
    for (const k of L.backdrop ?? []) if (k) want.push([k, `assets/${k}.jpg`, 'image']);
    const fg = L.backdrop?.[0];
    if (fg && OCCLUDERS[fg]) want.push([`${fg}_fg`, `assets/${fg}_fg.png`, 'image']);
    if (L.music && MUSIC[L.music]) want.push([`music_${L.music}`, `assets/${MUSIC[L.music]}`, 'audio']);
    let wait = false;
    for (const [key, url, type] of want) {
      if (type === 'image' ? this.textures.exists(key) : this.cache.audio.exists(key)) continue;
      if (this.lazyTried.has(key)) continue; // уже просили и не вышло - входим без неё
      this.lazyTried.add(key);
      if (type === 'image') this.load.image(key, url); else this.load.audio(key, url);
      wait = true;
    }
    if (wait) this.load.start();
    return wait;
  }

  enter(loc: LocId, x: number, y: number) {
    if (!this.ready) { this.pendingEnter = { loc, x, y }; return; }
    if (this.loadLocation(loc)) { // файлы локации ещё грузятся: экран гасим, войдём по окончании загрузки
      this.pendingEnter = { loc, x, y };
      this.cameras.main.setAlpha(0);
      this.load.once(Phaser.Loader.Events.COMPLETE, () => {
        const e = this.pendingEnter; this.pendingEnter = null;
        if (e) this.enter(e.loc, e.x, e.y);
      });
      return;
    }
    this.cameras.main.setAlpha(1);
    for (const o of this.layer) { this.tweens.killTweensOf(o); o.destroy(); }
    this.layer = []; this.exitFogs = [];
    this.objSprites.clear();
    this.gardenTexts.clear();
    for (const v of this.views.values()) this.destroyView(v);
    this.views.clear();
    this.showOccluders(LOCATIONS[loc].backdrop?.[0]);
    this.building = undefined; this.backdrop = undefined; this.water = undefined; this.bgAnims = []; this.bgAnimKey = ''; this.flame = undefined; this.campfire = undefined; this.fisherman = undefined;
    this.loc = loc;
    S.loc = loc;
    this.map = getMap(loc);
    this.me.x = x; this.me.y = y; this.me.moving = false;
    this.path = []; this.pending = null; this.target = null;
    this.exitLatch = true;
    const m = this.map;
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => { this.layer.push(o); return o; };

    const backdrop = LOCATIONS[loc].backdrop;
    if (backdrop) { // нарисованный фон: деревья, забор, дом уже на картинке
      this.backdrop = add(this.add.image(0, 0, backdrop[0]).setOrigin(0, 0).setDisplaySize(m.w * TILE, m.h * TILE).setDepth(-10000));
    } else add(this.add.image(0, 0, this.groundTexture(loc)).setOrigin(0, 0).setDepth(-10000));
    if (loc === 'lake') this.water = add(this.add.graphics().setDepth(-9990));
    if (loc === 'house') { // огонь в камине поверх нарисованного (кадры из tools/house_assets.py), сам камин с фона
      const k = (m.w * TILE) / HOUSE.w, f = HOUSE.fireplace;
      add(this.add.sprite(f.x * k, f.y * k, 'fireplace').setOrigin(0, 0).setScale(k).setDepth(-9999)).play('fireplace');
    }

    // декорации по тайлам
    const raw = LOCATIONS[loc].map;
    for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
      const ch = raw[ty][tx];
      if (backdrop && ch !== 'E') continue;
      const bx = tx * TILE + TILE / 2, by = ty * TILE + TILE;
      if (ch === 'w' || ch === '*' || ch === '^') add(this.add.image(bx, by, ch === 'w' ? 'web' : ch === '*' ? 'seal' : 'lava').setOrigin(0.5, 1).setDepth(-9000));
      else if (CAVE_DECO[ch] && (LOCATIONS[loc].theme || ch !== 'R')) {
        add(this.add.image(bx, by, CAVE_DECO[ch]).setOrigin(0.5, 1).setDepth(by));
      } else if (ch === 'T') {
        const art: ObjArt = (tx * 7 + ty * 3) % 4 === 0 ? 'tree2' : 'tree';
        add(this.add.image(bx + ((tx * 13 + ty * 7) % 9) - 4, by + 4, art).setOrigin(0.5, 1).setDepth(by));
      } else if (ch === 'R') add(this.add.image(bx, by, 'rock').setOrigin(0.5, 1).setDepth(by));
      else if (ch === 'B') add(this.add.image(bx, by, 'bush').setOrigin(0.5, 1).setDepth(by));
      else if (ch === 'F') {
        const horiz = raw[ty][tx - 1] === 'F' || raw[ty][tx + 1] === 'F' || raw[ty][tx - 1] === 'g' || raw[ty][tx + 1] === 'g';
        const img = add(this.add.image(bx, by - (horiz ? 4 : 0), horiz ? 'fenceH' : 'fenceV').setOrigin(0.5, 1).setDepth(by));
        img.setData('fence', horiz ? 'H' : 'V');
        img.setData('broken', (tx * 5 + ty * 11) % 4 === 0);
      }
    }
    // выходы на карту мира: связные клетки E одним клубом тумана
    const seen = new Set<string>();
    for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
      if (raw[ty][tx] !== 'E' || seen.has(`${tx},${ty}`)) continue;
      const cells: [number, number][] = [], stack: [number, number][] = [[tx, ty]];
      seen.add(`${tx},${ty}`);
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        cells.push([cx, cy]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${cx + dx},${cy + dy}`;
          if (raw[cy + dy]?.[cx + dx] === 'E' && !seen.has(k)) { seen.add(k); stack.push([cx + dx, cy + dy]); }
        }
      }
      this.fog(cells);
    }

    // здание
    if (m.building && !backdrop) {
      const b = m.building;
      const cx = (b.x + b.w / 2) * TILE, base = (b.y + b.h) * TILE;
      const art: ObjArt = loc === 'village' ? 'houseBroken' : 'hut';
      this.building = add(this.add.image(cx, base + 2, art).setOrigin(0.5, 1).setDepth(base));
    }

    // объекты
    const nth: Record<string, number> = {};
    for (const o of m.objects) {
      if (o.kind === 'fisherman') {
        if (backdrop) continue; // рыбак нарисован на картинке озера
        const g = add(this.add.graphics());
        this.fisherman = { g, x: o.x, y: o.y + 10 };
        continue;
      }
      if (o.kind === 'fishSpot') {
        const g = add(this.add.graphics().setDepth(-9000));
        const d = this.waterOffset(o);
        g.setData('spot', o.id);
        g.lineStyle(1.5, 0xffffff, 0.5).strokeEllipse(o.x + d.x, o.y + d.y, 18, 8);
        this.objSprites.set(o.id, g as unknown as Phaser.GameObjects.Image);
        continue;
      }
      if (o.kind === 'trash' || o.kind === 'material') {
        const i = nth[o.kind] = (nth[o.kind] ?? -1) + 1;
        const key = (o.kind === 'trash' ? TRASH_IMG : MATERIAL_IMG)[i % 5];
        const by = o.y + TILE / 2;
        const img = add(this.add.image(o.x, by, key).setOrigin(0.5, 0.92).setScale(0.5).setDepth(by));
        this.objSprites.set(o.id, img);
        continue;
      }
      if (o.kind === 'campfire' && backdrop) { // костёр нарисован на фоне, рисуем только огонь
        const by = o.y + TILE / 2;
        this.flame = add(this.add.graphics().setDepth(by + 1));
        this.flame.setData('x', o.x + 14); this.flame.setData('y', o.y - 20);
        // кадры собраны tools/fire_frames.py; origin = центр каменного кольца (641, 453 на фоне)
        this.campfire = add(this.add.sprite(o.x + 17, o.y - 11, 'fireAnim').setOrigin(0.501, 0.765).setDepth(by + 1).setVisible(false));
        this.campfire.play('fireAnim');
        continue;
      }
      if (o.kind === 'garden') { // грядки на картинке деревни, поверх - значок посадки
        this.gardenTexts.set(o.id, add(this.add.text(o.x, o.y - 6, '', { fontSize: '18px', stroke: '#000', strokeThickness: 3, align: 'center' })
          .setOrigin(0.5, 1).setDepth(o.y + 40)));
        continue;
      }
      if (backdrop && (o.kind === 'bed' || o.kind === 'sharedChest' || o.kind === 'smith' || o.kind === 'cage' || o.kind === 'supplies')) continue; // уже на картинке
      // на фонах туннель или ворота нарисованы, переход - туман по центру прохода
      if (backdrop && o.kind === 'stairs') { this.exitFogs.push(this.fog([[o.tx, o.ty]])); continue; }
      const artFn = OBJ_ART[o.kind];
      if (!artFn) continue;
      const by = o.kind === 'bed' ? o.y + TILE * 1.5 : o.y + TILE / 2;
      const flat = (o.kind === 'stairs' && !o.tag) || o.kind === 'plate';
      const img = add(this.add.image(o.x, by, artFn(o)).setOrigin(0.5, 1).setDepth(o.kind === 'bed' ? o.y : flat ? -9000 : by));
      this.objSprites.set(o.id, img);
      if (o.kind === 'rune') { // знак руны поверх камня
        const r = RUNES[Number(o.id.slice(4))];
        add(this.add.text(o.x, by - 22, r.icon, { fontSize: '18px', color: '#3a3020' }).setOrigin(0.5).setDepth(by + 1));
      }
      if (o.kind === 'campfire') {
        this.flame = add(this.add.graphics().setDepth(by + 1));
        this.flame.setData('x', o.x); this.flame.setData('y', o.y + 6);
      }
    }

    // вода блестит
    if (!LOCATIONS[loc].indoor) {
      for (let i = 0; i < 40; i++) {
        const tx = Math.floor(Math.random() * m.w), ty = Math.floor(Math.random() * m.h);
        if (m.ground[ty][tx] !== '~') continue;
        const s = add(this.add.rectangle(tx * TILE + Math.random() * 24, ty * TILE + Math.random() * 28, 6, 2, 0xcfe8ff).setAlpha(0).setDepth(-9500));
        this.tweens.add({ targets: s, alpha: 0.8, duration: 900 + Math.random() * 900, yoyo: true, repeat: -1, delay: Math.random() * 3000 });
      }
    }

    if (loc === 'house') this.showTrophies();
    const dark = LOCATIONS[loc].dark;
    if (dark) add(this.add.rectangle(0, 0, m.w * TILE, m.h * TILE, 0x050814, dark).setOrigin(0, 0).setDepth(1e6 - 10)); // полумрак
    const cam = this.cameras.main;
    if (LOCATIONS[loc].indoor) cam.removeBounds().setBackgroundColor('#000000'); // комната целиком посреди чёрного экрана
    else cam.setBounds(0, 0, m.w * TILE, m.h * TILE).setBackgroundColor('#1b2a1b');
    this.fitZoom();
    if (!LOCATIONS[loc].indoor) { this.camTarget.setPosition(x, y); cam.centerOn(x, y); }
    this.refreshObjects();
    if (LOCATIONS[loc].spawns.length) this.hud.hint('attack');
  }

  /** Туман на клетках перехода: у края карты длинная полоса вдоль края, внутри (вход и выход пещеры) круглый клуб. */
  private fog(cells: [number, number][]): Phaser.GameObjects.Image {
    const m = this.map;
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
    const cx = ((x0 + x1) / 2) * TILE, cy = ((y0 + y1) / 2) * TILE;
    const side = y0 === 0 ? 'top' : y1 === m.h ? 'bottom' : x0 === 0 ? 'left' : x1 === m.w ? 'right' : null;
    let img: Phaser.GameObjects.Image;
    if (side) {
      const vert = side === 'left' || side === 'right';
      const len = ((vert ? y1 - y0 : x1 - x0) + 3) * TILE;
      // полоса прижата к краю: половина уходит за карту
      const px = side === 'left' ? 0 : side === 'right' ? m.w * TILE : cx;
      const py = side === 'top' ? 0 : side === 'bottom' ? m.h * TILE : cy;
      img = this.add.image(px, py, 'fogLong').setAngle(vert ? 90 : 0).setDepth(1e6 - 20);
      img.setScale(len / img.width, (3.2 * TILE) / img.height);
    } else {
      img = this.add.image(cx, cy, 'fogRound').setDepth(cy + 60);
      img.setScale((Math.max(x1 - x0, y1 - y0, 2) + 1.5) * TILE / img.width);
    }
    img.setAlpha(0.85);
    this.layer.push(img);
    this.tweens.add({ targets: img, alpha: 0.6, scaleX: img.scaleX * 1.06, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    return img;
  }

  /** Куски фона (кроны, заборы, крыши) поверх героев: глубина = низ ствола, герой выше этой линии - за предметом. */
  private showOccluders(key?: string) {
    if (key === this.occKey) return;
    for (const o of this.occ) o.destroy();
    this.occ = []; this.occKey = key ?? '';
    const tex = key && OCCLUDERS[key] && this.textures.exists(`${key}_fg`) ? this.textures.get(`${key}_fg`) : null;
    if (!tex) return;
    if (!tex.has('o0')) OCCLUDERS[key!].forEach(([ax, ay, w, h], i) => tex.add(`o${i}`, 0, ax, ay, w, h));
    for (const [i, [, , , , x, y, base]] of (OCCLUDERS[key ?? ''] ?? []).entries())
      this.occ.push(this.add.image(x, y, `${key}_fg`, `o${i}`).setOrigin(0, 0).setDepth(base));
  }

  private waterOffset(o: MapObj) {
    const m = this.map;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) if (m.ground[o.ty + dy]?.[o.tx + dx] === '~') return { x: dx * 40, y: dy * 40 };
    return { x: 40, y: 0 };
  }

  fitZoom() {
    if (!this.map) return;
    const cam = this.cameras.main;
    const W = this.scale.width, H = this.scale.height;
    const mw = this.map.w * TILE, mh = this.map.h * TILE;
    // На телефоне и планшете экран меньше: карту не уменьшаем, чтобы влезла, видно меньше, но герой крупный (Дима)
    const minZoom = isTouch ? TOUCH_MIN_ZOOM : 0;
    const outdoorZoom = (w: number, h: number) => Math.max(minZoom, Math.max(W / w, H / h), Math.min(2.6, Math.sqrt((W * H) / (w * h * 0.5))));
    if (LOCATIONS[this.loc].indoor) { // в доме герой того же размера, что в деревне; комната посреди чёрного экрана
      const v = getMap('village');
      cam.setZoom(Math.min(outdoorZoom(v.w * TILE, v.h * TILE), (W / mw) * 0.96, (H / mh) * 0.96)); // комната целиком на экране
      this.camTarget.setPosition(mw / 2, mh / 2);
      cam.centerOn(mw / 2, mh / 2);
      return;
    }
    cam.setZoom(outdoorZoom(mw, mh));
  }

  /** Трофеи побеждённых боссов у стены дома (временные значки, позже - спрайты). */
  showTrophies() {
    for (const o of this.trophyLayer) o.destroy();
    this.trophyLayer = [];
    if (this.loc !== 'house') return;
    (S.world?.trophies ?? []).forEach((id, i) => {
      const t = TROPHIES[id];
      if (!t) return;
      const x = 405 + i * 26, y = 296;
      const stand = this.add.rectangle(x, y, 20, 6, 0x6b4423).setDepth(y - 1);
      const ico = this.add.text(x, y - 3, t.icon, { fontSize: '18px' }).setOrigin(0.5, 1).setDepth(y);
      this.trophyLayer.push(stand, ico);
      this.layer.push(stand, ico);
    });
  }

  /** Фоновая музыка локации (LocationDef.music, файлы в MUSIC). Деревня играет только отстроенная. Нет файла - тишина. */
  private updateMusic(key: string | null) {
    const k = key && this.cache.audio.exists(`music_${key}`) ? key : '';
    if (k !== this.musicKey) { this.music?.stop(); this.music?.destroy(); this.music = undefined; this.musicKey = k; }
    if (!k) return;
    if (!this.music) {
      this.music = this.sound.add(`music_${k}`, { loop: true });
      if (!this.volHooked) { this.volHooked = true; onVolumeChange(() => (this.music as Phaser.Sound.WebAudioSound | undefined)?.setVolume(musicVolume())); }
    }
    (this.music as Phaser.Sound.WebAudioSound).setVolume(musicVolume());
    if (!this.music.isPlaying) this.music.play();
  }
  private volHooked = false;

  /** Стоит ли кто-то из героев на плите храма. */
  private platePressed(o: MapObj) {
    if (Math.hypot(this.me.x - o.x, this.me.y - o.y) < 24) return true;
    const p = S.partner();
    return !!p && p.loc === this.loc && p.pose !== 'downed' && Math.hypot(p.x - o.x, p.y - o.y) < 24;
  }

  /** Состояние объектов (мусор убран, дом починен и т.п.). */
  refreshObjects() {
    const os = S.world?.objState ?? {};
    const ch = chainOf(this.loc), open = !ch?.nextFlag || !!S.world?.flags[ch.nextFlag];
    for (const f of this.exitFogs) f.setVisible(open);
    for (const [id, img] of this.objSprites) {
      const o = this.map.objects.find(o => o.id === id);
      if (!o) continue;
      if (o.kind === 'trash' || o.kind === 'material') img.setVisible(!debrisGone(o, os));
      if (o.kind === 'gate') img.setTexture(os.gate === 'repaired' ? 'gateFixed' : 'gateBroken');
      if (o.kind === 'fishSpot') img.setVisible(!!S.world?.flags.fishing);
      if (o.kind === 'cage') img.setTexture(os.cage === 'open' ? 'cageOpen' : 'cage');
      if (o.kind === 'supplies') img.setAlpha(S.world?.flags.gardenTools ? 0.6 : 1);
      const f = S.world?.flags ?? {};
      if (o.kind === 'stairs' && o.tag === 'door') {
        const ch = chainOf(this.loc);
        img.setTexture(ch?.nextFlag && (f[ch.nextFlag] || (this.loc === 'temple2' && os.leverHeld)) ? 'templeDoorOpen' : 'templeDoor');
      }
      if (o.kind === 'plate') img.setTexture(f.temple_2 || this.platePressed(o) ? 'plateOn' : 'plate');
      if (o.kind === 'lever') img.setTexture((this.loc === 'temple2' ? os.leverHeld || f.temple_3 : f.temple_3) ? 'leverOn' : 'lever');
      if (o.kind === 'boulder') img.setX(os.boulder === 'moved' ? o.x + 48 : o.x);
      if (o.kind === 'crystal') img.setTexture(f.temple_4 ? 'orbLit' : 'orb');
      if (o.kind === 'rune') img.setTexture(f.cata_1 || (os.runeLit ?? '').split(',').includes(o.id.slice(4)) ? 'runeStoneLit' : 'runeStone');
      if (o.kind === 'hellForge') img.setTexture(f.hellForgeLit ? 'hellForgeLit' : 'hellForge');
    }
    for (const [id, t] of this.gardenTexts) {
      const bed = S.world?.garden?.[id];
      if (!bed) { t.setText(''); continue; }
      const c = CROPS[bed.crop];
      const ripe = bed.stage >= c.stages;
      t.setText(ripe ? ITEMS[c.item].icon : `${bed.stage === 0 ? '🌱' : '🌿'}${bed.watered ? '💧' : ''}\n${bed.stage}/${c.stages}`).setFontSize(ripe ? 24 : 14);
    }
    const bd = LOCATIONS[this.loc].backdrop;
    if (this.backdrop && bd) {
      const flag = LOCATIONS[this.loc].backdropFlag;
      const key = flag ? (S.world?.flags[flag] ? bd[1] : bd[0])
        : os.house !== 'repaired' ? bd[0] : S.world?.flags.smithFreed && bd[2] ? bd[2] : bd[1];
      this.backdrop.setTexture(key).setDisplaySize(this.map.w * TILE, this.map.h * TILE);
      this.showOccluders(key);
    }
    // на обоих фонах деревни нарисованный огонь стёрт, горит анимация из кадров Димы
    this.campfire?.setVisible(os.campfire === 'lit' || os.house === 'repaired');
    this.updateMusic(this.loc === 'village' && os.house !== 'repaired' ? null : LOCATIONS[this.loc].music ?? null);
    if (this.loc === 'house' && this.trophyLayer.length !== (S.world?.trophies.length ?? 0) * 2) this.showTrophies();
    if (this.building && this.loc === 'village') this.building.setTexture(os.house === 'repaired' ? 'houseFixed' : 'houseBroken');
    const fixed = os.gate === 'repaired';
    for (const o of this.layer) {
      const f = (o as Phaser.GameObjects.Image).getData?.('fence');
      if (!f) continue;
      const img = o as Phaser.GameObjects.Image;
      img.setTexture(!fixed && img.getData('broken') ? (f === 'H' ? 'fenceHBroken' : 'fenceVBroken') : (f === 'H' ? 'fenceH' : 'fenceV'));
    }
  }

  // ---------------- ввод ----------------

  private onClick(ptr: Phaser.Input.Pointer) {
    if (!this.map) return;
    const mine = S.mine();
    if (!mine || mine.pose === 'downed' || mine.pose === 'sleep') return;
    const wx = ptr.worldX, wy = ptr.worldY;
    // монстр
    let best: MonsterPub | null = null, bd = 26;
    for (const m of S.snap?.monsters ?? []) {
      if (m.dead) continue;
      const v = this.views.get(m.id);
      const d = Math.hypot((v?.x ?? m.x) - wx, (v?.y ?? m.y) - 10 - wy);
      if (d < bd) { bd = d; best = m; }
    }
    if (best) { this.attack(best.id); return; }
    // игроки
    for (const pl of S.players()) {
      if (pl.loc !== this.loc || pl.status === 'offline') continue;
      const v = this.views.get(`p${pl.slot}`);
      const x = pl.slot === S.slot ? this.me.x : (v?.x ?? pl.x), y = pl.slot === S.slot ? this.me.y : (v?.y ?? pl.y);
      if (Math.hypot(x - wx, y - 18 - wy) > 20) continue;
      if (pl.slot !== S.slot && pl.pose === 'downed') { this.goDo({ type: 'revive', slot: pl.slot }, x, y); return; }
      if (mine.cls === 'mage' && mine.equip.staff !== undefined) { this.heal(pl.slot); return; }
    }
    // объекты
    const o = this.objectAt(wx, wy);
    if (o) {
      const pt = approachPoint(this.map, o, this.me.x, this.me.y);
      this.goDo({ type: 'interact', id: o.id }, pt.x, pt.y);
      return;
    }
    // земля; рядом с туманом - сразу в туман (на телефоне клетки тумана у края карты закрыты панелями)
    this.target = null;
    this.pending = null;
    socketEmit('attack', { target: null });
    const ex = this.exitNear(wx, wy);
    if (ex) this.walkTo(ex.x, ex.y);
    else this.walkTo(wx, wy);
    this.marker.clear().lineStyle(2, 0xffffff, 0.8).strokeEllipse(wx, wy, 16, 8);
    this.marker.setAlpha(1);
    this.tweens.add({ targets: this.marker, alpha: 0, duration: 600 });
  }

  /** Ближайшая клетка тумана не дальше 2 клеток от точки касания (центр клетки в пикселях). */
  private exitNear(wx: number, wy: number): { x: number; y: number } | null {
    const m = this.map, tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
    let best: { x: number; y: number } | null = null, bd = 1e9;
    for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) {
      if (!m.exits[y]?.[x]) continue;
      const p = { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 }, d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Монстр ударил героя: если герой ни с кем не дерётся, никуда не идёт и игрок его не ведёт - бьёт в ответ. */
  private retaliate(monId: string) {
    const mine = S.mine();
    if (!mine || this.target || this.path.length || this.pending || this.manualMove) return;
    if (mine.pose === 'downed' || mine.pose === 'sleep') return;
    if ((mine.cls === 'knight' ? mine.equip.sword : mine.equip.staff) === undefined) return;
    if (!S.snap?.monsters.some(m => m.id === monId && !m.dead)) return;
    this.attack(monId);
  }

  private objectAt(wx: number, wy: number): MapObj | null {
    const os = S.world?.objState ?? {};
    // здание целиком = дверь
    const b = this.map.building;
    if (b && this.loc === 'village' && wx > b.x * TILE && wx < (b.x + b.w) * TILE && wy > b.y * TILE - 90 && wy < (b.y + b.h) * TILE) {
      return this.map.objects.find(o => o.id === 'house') ?? null;
    }
    let best: MapObj | null = null, bd = 1e9;
    for (const o of this.map.objects) {
      if ((o.kind === 'trash' || o.kind === 'material') && debrisGone(o, os)) continue;
      if (o.kind === 'table' || o.kind === 'plant') continue;
      if (o.flag && !S.world?.flags[o.flag]) continue;
      if (o.kind === 'fishSpot' && !S.world?.flags.fishing) continue;
      let cx = o.x, cy = o.y, rx = 20, ry = 22;
      if (o.kind === 'fisherman' || o.kind === 'smith') { cy = o.y - 8; ry = 26; }
      if (o.kind === 'cage') { cy = o.y - 20; rx = 36; ry = 40; }
      if (o.kind === 'trash' || o.kind === 'material') { cy = o.y - 4; rx = 36; ry = 28; }
      if (o.kind === 'sharedChest') { cx = o.x - 10; cy = o.y - 14; rx = 26; ry = 26; } // сундук на картинке дома
      if (o.kind === 'bed') { cx = o.x - 48; cy = o.slot ? o.y : o.y - 32; rx = 64; ry = 44; } // вся кровать на картинке дома
      if (o.kind === 'fishSpot') { const d = this.waterOffset(o); cx = o.x + d.x / 2; cy = o.y + d.y / 2; rx = 30; ry = 30; }
      const dx = Math.abs(wx - cx), dy = Math.abs(wy - cy);
      if (dx < rx && dy < ry && dx + dy < bd) { bd = dx + dy; best = o; }
    }
    return best;
  }

  useObject(id: string) {
    const o = this.map.objects.find(o => o.id === id);
    if (!o) return;
    const pt = approachPoint(this.map, o, this.me.x, this.me.y);
    this.goDo({ type: 'interact', id }, pt.x, pt.y);
  }

  private goDo(a: Action, x: number, y: number) {
    this.pending = a;
    this.target = null;
    if (Math.hypot(this.me.x - x, this.me.y - y) < 6) { this.path = []; this.runPending(); return; }
    this.walkTo(x, y);
  }

  private runPending() {
    const a = this.pending;
    this.pending = null;
    if (!a) return;
    // сначала точная позиция, потом действие: иначе догоняющая позиция приходит после начала рыбалки
    socketEmit('pos', { x: Math.round(this.me.x * 10) / 10, y: Math.round(this.me.y * 10) / 10, dir: this.me.dir, moving: false });
    this.lastSend = performance.now(); this.sentMoving = false;
    if (a.type === 'interact') socketEmit('interact', { id: a.id });
    if (a.type === 'revive') socketEmit('revive', { slot: a.slot });
  }

  walkTo(x: number, y: number) {
    const path = findPath(this.map, this.me.x, this.me.y, x, y);
    this.path = path ?? [];
    if (!path) this.pending = null;
  }

  attack(id: string) {
    const mine = S.mine();
    if (!mine) return;
    const weapon = mine.cls === 'knight' ? mine.equip.sword : mine.equip.staff;
    if (weapon === undefined) { this.hud.toast(mine.cls === 'knight' ? 'Сначала найдите меч' : 'Сначала найдите посох'); return; }
    this.target = id;
    this.pending = null;
    this.chaseAt = 0;
    socketEmit('attack', { target: id });
  }

  attackNearest() {
    const list = (S.snap?.monsters ?? []).filter(m => !m.dead);
    if (this.target && list.some(m => m.id === this.target)) { this.attack(this.target); return; }
    let best: MonsterPub | null = null, bd = 320;
    for (const m of list) {
      const d = Math.hypot(m.x - this.me.x, m.y - this.me.y);
      if (d < bd) { bd = d; best = m; }
    }
    if (best) this.attack(best.id); else this.hud.toast('Рядом нет врагов');
  }

  heal(slot?: number) {
    socketEmit('skill', { skill: 'heal', target: slot });
  }

  bash() {
    socketEmit('skill', { skill: 'shieldBash', target: this.target ?? undefined });
  }

  // ---------------- кадр ----------------

  update(time: number, deltaMs: number) {
    if (!this.map) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    const t = time / 1000;
    this.updateMe(dt);
    this.updateViews(t);
    this.updateFlame(t);
    this.updateWater(t);
    this.updateBackdropAnims();
    if (this.loc === 'temple' && !S.world?.flags.temple_2) { // плиты нажимаются под ногами
      for (const o of this.map.objects) if (o.kind === 'plate') this.objSprites.get(o.id)?.setTexture(this.platePressed(o) ? 'plateOn' : 'plate');
    }
    if (this.fisherman) {
      const f = this.fisherman;
      f.g.clear(); drawFisherman(new GfxPainter(f.g), t); f.g.setPosition(f.x, f.y).setDepth(f.y);
    }
    this.updateContext();
    this.drawDebug();
  }

  /** Живая вода. Всё считается от времени: частица i каждые period секунд берёт новую точку воды (tools/water_fx.py). */
  private updateWater(t: number) {
    const g = this.water;
    if (!g) return;
    g.clear();
    const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    const slot = (i: number, period: number) => { const u = t / period + rnd(i + 0.5); const c = Math.floor(u); return { p: u - c, seed: i * 131 + c * 977 }; };
    if (this.loc === 'lake' && LAKE.length) {
      const at = (seed: number) => LAKE[Math.floor(rnd(seed) * LAKE.length)];
      const ring = (x: number, y: number, q: number, r0: number, r1: number, a: number) =>
        g.lineStyle(1.3, 0xeefaff, (1 - q) * a).strokeEllipse(x, y, (r0 + q * r1) * 2, (r0 + q * r1) * 0.9);
      const drops = (x: number, y: number, q: number, seed: number, n: number, h: number, spread: number) => {
        for (let d = 0; d < n; d++) { // капли летят по дуге и падают обратно
          const vx = (rnd(seed + d * 3) - 0.5) * spread, hh = h * (0.5 + rnd(seed + d * 7) * 0.7);
          g.fillStyle(0xffffff, 0.9 * (1 - q)).fillCircle(x + vx * q, y - hh * 4 * q * (1 - q), 1.3);
        }
      };
      for (let i = 0; i < 5; i++) { // круги на воде
        const { p, seed } = slot(i, 5);
        const [x, y] = at(seed);
        ring(x, y, p, 3, 16, 0.35);
      }
      for (let i = 0; i < 4; i++) { // пузырьки: всплывают и лопаются
        const { p, seed } = slot(100 + i, 3.6);
        if (p > 0.5) continue;
        const [x, y] = at(seed);
        for (let b = 0; b < 3; b++) {
          const q = p * 2 - b * 0.15;
          if (q < 0 || q > 1) continue;
          g.lineStyle(1, 0xffffff, (1 - q) * 0.6).strokeCircle(x + (rnd(seed + b) - 0.5) * 10, y + (rnd(seed + b + 9) - 0.5) * 6, 1.2 + q * 1.5);
        }
      }
      for (let i = 0; i < 3; i++) { // тень рыбки проплывает и уходит в глубину
        const { p, seed } = slot(200 + i, 9);
        if (p > 0.6) continue;
        const q = p / 0.6, [x0, y0] = at(seed);
        const ang = rnd(seed + 3) * Math.PI * 2, ux = Math.cos(ang), uy = Math.sin(ang) * 0.5;
        const x = x0 + ux * 50 * (q - 0.5), y = y0 + uy * 50 * (q - 0.5), a = Math.sin(q * Math.PI) * 0.32;
        const wig = Math.sin(t * 9 + i) * 1.5;
        g.fillStyle(0x0b2c3c, a).fillEllipse(x, y, 5 + 6 * Math.abs(ux), 4 + 2 * Math.abs(uy) * 2).fillEllipse(x - ux * 7 - uy * wig, y - uy * 7 + ux * wig * 0.5, 5, 3);
      }
      for (let i = 0; i < 2; i++) { // рыбка выпрыгивает: всплеск, дуга над водой, плюх и круги
        const { p, seed } = slot(300 + i, 6.5);
        const [x0, y0] = at(seed), dir = rnd(seed + 1) < 0.5 ? -1 : 1, D = 26 + rnd(seed + 2) * 18, H = 16 + rnd(seed + 4) * 12;
        const J = 0.16; // доля цикла в прыжке
        if (p < J) {
          const q = p / J, x = x0 + dir * D * q, y = y0 - H * 4 * q * (1 - q);
          const ang = Math.atan2(-H * 4 * (1 - 2 * q), dir * D); // нос по касательной к дуге
          const c = Math.cos(ang), sn = Math.sin(ang), bend = Math.sin(t * 30) * 0.25;
          const pt = (u: number, v: number) => ({ x: x + u * c - v * dir * sn, y: y + u * sn + v * dir * c }); // влево - отражена, спинкой вверх
          const body = [pt(7, 0), pt(4, -2.6), pt(-2, -2.4), pt(-6, -0.8), pt(-6, 0.8), pt(-2, 2.4), pt(4, 2.6)];
          g.fillStyle(0xb9c6cc, 1).fillPoints(body, true);
          g.fillStyle(0x5d7280, 1).fillPoints([pt(4, -2.6), pt(-2, -2.4), pt(-6, -0.8), pt(-1, -0.6), pt(5, -1)], true); // тёмная спинка
          g.fillStyle(0x8fa2ad, 1).fillPoints([pt(-5.5, 0), pt(-10, -3.5 + bend * 6), pt(-10, 3.5 + bend * 6)], true); // хвост
          g.fillStyle(0x10181c, 1).fillCircle(pt(4.6, -0.6).x, pt(4.6, -0.6).y, 0.7);
          if (q < 0.35) drops(x0, y0, q / 0.35, seed + 11, 4, 9, 14);
          if (q < 0.5) ring(x0, y0, q * 2, 2, 7, 0.6);
        } else if (p < J + 0.22) {
          const q = (p - J) / 0.22, x = x0 + dir * D;
          drops(x, y0, Math.min(1, q * 2.2), seed + 21, 7, 12, 20);
          ring(x, y0, q, 3, 14, 0.7);
          ring(x, y0, Math.max(0, q - 0.25) / 0.75, 2, 22, 0.45);
        }
      }
      for (let i = 0; i < 3; i++) { // плеск: рыба бьёт хвостом у поверхности
        const { p, seed } = slot(400 + i, 4.2);
        if (p > 0.22) continue;
        const q = p / 0.22, [x, y] = at(seed);
        drops(x, y, q, seed + 5, 5, 7, 16);
        ring(x, y, q, 2, 10, 0.6);
      }
    }
  }

  /** Ручей и флаги отстроенной деревни: листы кадров поверх фона, свои у каждого варианта фона. Флаг под куском
   *  переднего плана (ворота) рисуется сразу над этим куском, чтобы его не закрыло неподвижной картинкой. */
  private updateBackdropAnims() {
    const key = this.backdrop?.texture.key ?? '';
    if (key !== this.bgAnimKey) { for (const s of this.bgAnims) s.destroy(); this.bgAnims = []; this.bgAnimKey = key; }
    const list = BACKDROP_ANIMS[key];
    if (!list || this.bgAnims.length === list.length || !this.backdrop) return;
    if (!list.every(a => this.lazySheet(a.key, `assets/village/${a.key}.png`, a.w, a.h))) return;
    const k = this.backdrop.displayWidth / this.backdrop.width;
    for (const a of list) {
      if (!this.anims.exists(a.key)) this.anims.create({ key: a.key, frames: this.anims.generateFrameNumbers(a.key, { start: 0, end: a.frames - 1 }), frameRate: a.fps, repeat: -1 });
      const occ = (OCCLUDERS[key] ?? []).find(([, , w, h, x, y]) => x < a.x + a.w && x + w > a.x && y < a.y + a.h && y + h > a.y);
      const spr = this.add.sprite(a.x * k, a.y * k, a.key).setOrigin(0, 0).setScale(k).setDepth(occ ? occ[6] + 0.5 : -9995).play(a.key);
      this.bgAnims.push(spr); this.layer.push(spr);
    }
  }

  /** Режим разработчика: коллизии, зоны появления, точки взаимодействия, координаты. */
  private drawDebug() {
    const g = this.debugG;
    if (!g) return;
    g.clear();
    const any = DEBUG.collisions || DEBUG.spawns || DEBUG.objects;
    if (any) {
      const m = this.map;
      if (DEBUG.collisions) for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
        if (m.blocked[y][x]) g.fillStyle(0xff0000, 0.25).fillRect(x * TILE, y * TILE, TILE, TILE);
        else if (m.exits[y][x]) g.fillStyle(0x00aaff, 0.3).fillRect(x * TILE, y * TILE, TILE, TILE);
      }
      if (DEBUG.spawns) for (const sp of LOCATIONS[this.loc].spawns) {
        g.lineStyle(2, 0xffff00, 0.8).strokeRect(sp.zone.x * TILE, sp.zone.y * TILE, sp.zone.w * TILE, sp.zone.h * TILE);
      }
      if (DEBUG.objects) for (const o of m.objects) g.lineStyle(2, 0x00ff88, 0.9).strokeCircle(o.x, o.y, 10);
    }
    if (this.debugT) {
      const on = DEBUG.coords;
      this.debugT.setVisible(on).setPosition(8, this.scale.height - 40);
      if (on) this.debugT.setText(`${this.loc}  x=${Math.round(this.me.x)} y=${Math.round(this.me.y)}  тайл ${Math.floor(this.me.x / TILE)},${Math.floor(this.me.y / TILE)}`);
    }
  }

  private updateMe(dt: number) {
    const mine = S.mine();
    if (!mine) return;
    const busy = mine.pose === 'downed' || mine.pose === 'sleep';
    const slow = S.me?.slow && S.me.slow.until > Date.now() + S.serverOffset ? S.me.slow.mult : 1; // паутина
    const speed = CLASSES[mine.cls].speed * slow;
    let dx = 0, dy = 0;
    if (!busy && !this.hud.isTyping()) {
      const k = this.keys;
      if (k.A.isDown || k.LEFT.isDown) dx -= 1;
      if (k.D.isDown || k.RIGHT.isDown) dx += 1;
      if (k.W.isDown || k.UP.isDown) dy -= 1;
      if (k.S.isDown || k.DOWN.isDown) dy += 1;
      if (!dx && !dy) { dx = stick.x; dy = stick.y; }
    }
    this.manualMove = !!(dx || dy);
    if (dx || dy) { this.path = []; this.pending = null; if (this.target) { this.target = null; socketEmit('attack', { target: null }); } }

    // преследование цели
    if (this.target && !busy && !dx && !dy) {
      const mon = S.snap?.monsters.find(m => m.id === this.target);
      if (!mon || mon.dead) { this.target = null; }
      else {
        const range = mine.cls === 'knight' ? ABILITIES.sword.range * 0.8 : ABILITIES.fireball.range * 0.85;
        const d = Math.hypot(mon.x - this.me.x, mon.y - this.me.y);
        if (d > range) {
          const now = performance.now();
          if (now - this.chaseAt > 350 || !this.path.length) {
            this.chaseAt = now;
            this.path = findPath(this.map, this.me.x, this.me.y, mon.x, mon.y) ?? [];
          }
        } else {
          this.path = [];
          this.me.dir = dirOf(mon.x - this.me.x, mon.y - this.me.y, this.me.dir);
        }
      }
    }

    let moving = false;
    if (!busy) {
      if (dx || dy) {
        const l = Math.hypot(dx, dy);
        const np = moveWithCollision(this.map, this.me.x, this.me.y, (dx / l) * speed * dt, (dy / l) * speed * dt, RADIUS);
        moving = np.x !== this.me.x || np.y !== this.me.y;
        this.me.dir = dirOf(dx, dy, this.me.dir);
        this.me.x = np.x; this.me.y = np.y;
      } else if (this.path.length) {
        const pt = this.path[0];
        const ddx = pt.x - this.me.x, ddy = pt.y - this.me.y, d = Math.hypot(ddx, ddy);
        const step = speed * dt;
        if (d <= step) {
          this.me.x = pt.x; this.me.y = pt.y; this.path.shift();
          if (!this.path.length) { this.me.moving = false; this.runPending(); }
        } else {
          const np = moveWithCollision(this.map, this.me.x, this.me.y, (ddx / d) * step, (ddy / d) * step, RADIUS);
          if (np.x === this.me.x && np.y === this.me.y) { this.path = []; this.pending = null; }
          this.me.x = np.x; this.me.y = np.y;
        }
        moving = true;
        this.me.dir = dirOf(ddx, ddy, this.me.dir);
      }
    } else {
      // в позе сна/без сознания позицию задаёт сервер
      this.me.x = mine.x; this.me.y = mine.y;
    }
    this.me.moving = moving;
    if (!LOCATIONS[this.loc].indoor) this.camTarget.setPosition(this.me.x, this.me.y - 16);

    // отправка позиции
    const now = performance.now();
    if (!busy && ((moving && now - this.lastSend > 90) || (this.sentMoving && !moving))) {
      this.lastSend = now;
      this.sentMoving = moving;
      socketEmit('pos', { x: Math.round(this.me.x * 10) / 10, y: Math.round(this.me.y * 10) / 10, dir: this.me.dir, moving });
    }

    // туман-переход
    const onExit = isExitPx(this.map, this.me.x, this.me.y);
    if (onExit && !this.exitLatch && !busy) {
      this.exitLatch = true;
      this.path = []; this.pending = null;
      socketEmit('pos', { x: this.me.x, y: this.me.y, dir: this.me.dir, moving: false });
      if (this.loc === 'house' || this.loc === 'edge') socketEmit('travel', { loc: 'village' });
      else if (LOCATIONS[this.loc].parent) socketEmit('travel', { loc: LOCATIONS[this.loc].parent }); // из склепа наверх
      else {
        this.hud.openWorldMap(
          loc => socketEmit('travel', { loc }),
          () => { this.walkTo(this.map.arrival.x, this.map.arrival.y); },
        );
      }
    }
    if (!onExit) this.exitLatch = false;
  }

  /** Сервер поправил позицию. */
  correct(x: number, y: number) {
    this.me.x = x; this.me.y = y; this.path = []; this.pending = null;
  }

  private updateFlame(t: number) {
    if (!this.flame) return;
    const lit = S.world?.objState.campfire === 'lit';
    const g = this.flame;
    g.clear();
    if (!lit || this.campfire?.visible) return;
    const x = g.getData('x'), y = g.getData('y');
    g.fillStyle(0xffa030, 0.12).fillCircle(x, y - 8, 40 + Math.sin(t * 7) * 3);
    for (let i = 0; i < 5; i++) {
      const fx = x + Math.sin(t * 9 + i * 1.7) * 4 + (i - 2) * 3;
      const h = 12 + Math.sin(t * 11 + i) * 4 + (i === 2 ? 6 : 0);
      g.fillStyle(i % 2 ? 0xff7a1a : 0xffc23a, 0.9).fillTriangle(fx - 4, y - 4, fx + 4, y - 4, fx, y - 4 - h);
    }
    g.fillStyle(0xfff2a0, 0.9).fillCircle(x, y - 7, 3);
  }

  // ---------------- сущности ----------------

  private viewFor(id: string, x: number, y: number, label?: string): View {
    let v = this.views.get(id);
    if (!v) {
      const g = this.add.graphics();
      const extra = this.add.graphics();
      v = { id, g, p: new GfxPainter(g), extra, x, y, tx: x, ty: y, dir: 0, moving: false, attackAt: -1e9, flashAt: -1e9, deadAt: 0, seen: 0 };
      if (label) {
        v.label = this.add.text(x, y, label, { fontFamily: 'Trebuchet MS, sans-serif', fontSize: '11px', color: '#ffffff', stroke: '#000000', strokeThickness: 3 })
          .setOrigin(0.5, 1).setResolution(2);
      }
      this.views.set(id, v);
    }
    return v;
  }

  private destroyView(v: View) { v.g.destroy(); v.extra.destroy(); v.label?.destroy(); v.spr?.destroy(); v.bed?.destroy(); }

  private updateViews(t: number) {
    const snap = S.snap;
    if (!snap) return;
    const stamp = performance.now();
    const now = stamp;
    // игроки
    for (const pl of snap.players) {
      if (pl.loc !== this.loc) continue;
      const id = `p${pl.slot}`;
      const isMe = pl.slot === S.slot;
      const v = this.viewFor(id, pl.x, pl.y, pl.name);
      v.seen = stamp;
      if (isMe) { v.x = this.me.x; v.y = this.me.y; v.dir = this.me.dir; v.moving = this.me.moving; }
      else {
        v.tx = pl.x; v.ty = pl.y;
        v.x += (v.tx - v.x) * 0.25; v.y += (v.ty - v.y) * 0.25;
        if (Math.hypot(v.tx - v.x, v.ty - v.y) > 200) { v.x = v.tx; v.y = v.ty; }
        v.dir = pl.dir; v.moving = pl.moving;
      }
      this.drawPlayer(v, pl, t, now);
    }
    // монстры
    for (const m of snap.monsters) {
      const v = this.viewFor(m.id, m.x, m.y);
      v.seen = stamp;
      v.tx = m.x; v.ty = m.y;
      v.x += (v.tx - v.x) * 0.3; v.y += (v.ty - v.y) * 0.3;
      if (m.dir === 1 || m.dir === 2) v.dir = m.dir;
      if (m.dead && !v.deadAt) v.deadAt = now;
      if (!m.dead) v.deadAt = 0;
      this.drawMon(v, m, t, now);
    }
    for (const [id, v] of this.views) if (v.seen !== stamp) { this.destroyView(v); this.views.delete(id); }

    // кольцо цели
    this.targetRing.clear();
    const tv = this.target ? this.views.get(this.target) : null;
    if (tv) this.targetRing.lineStyle(2, 0xff5040, 0.9).strokeEllipse(tv.x, tv.y, 34, 13);
  }

  private drawPlayer(v: View, pl: PlayerPub, t: number, now: number) {
    const g = v.g;
    g.clear(); v.extra.clear();
    g.setRotation(0).setAlpha(1).setScale(1, 1).setPosition(v.x, v.y);
    const sh = sheetOf(pl.cls, pl.gender);
    const tex = this.heroTexture(pl.cls, pl.gender, heroTier(pl.cls, pl.equip));
    if (!tex) { v.spr?.setVisible(false); v.label?.setPosition(v.x, v.y - 46 * HERO_K).setDepth(1e6).setText(pl.name); return; }
    if (!v.spr) v.spr = this.add.sprite(v.x, v.y, tex.key).setScale(HERO_SCALE);
    const spr = v.spr;
    const tier = tex.tier;
    const anim = (dir: number) => heroAnim(pl.cls, pl.gender, tier, dir);
    const idle = (dir: number) => { const [a, n] = anim(dir).idle; return a + (n > 1 ? Math.floor(t * IDLE_FPS) % n : 0); };
    if (spr.texture.key !== tex.key) spr.setTexture(tex.key);
    spr.setOrigin(0.5, (sh.h - sh.foot) / sh.h).setRotation(0).setAlpha(1).setVisible(true).setCrop();
    spr.setPosition(v.x, v.y).setDepth(v.y);

    v.bed?.setVisible(false);
    if (pl.pose === 'sleep' && this.loc === 'house') { // кровать со спящим из картинки Димы поверх кровати на фоне
      const k = (this.map.w * TILE) / HOUSE.w, s = HOUSE.sleep[pl.gender];
      const key = `sleep_${pl.gender}`;
      if (!v.bed) v.bed = this.add.image(0, 0, key).setOrigin(0, 0);
      v.bed.setTexture(key).setScale(k).setPosition(s.x * k, (s.y + (pl.slot ? HOUSE.bedDy : 0)) * k).setDepth(-5000).setVisible(true);
      spr.setVisible(false);
      v.label?.setPosition(v.bed.x + v.bed.displayWidth * 0.3, v.bed.y).setDepth(1e6).setText(`${pl.name} 💤`).setAlpha(0.8);
      return;
    }
    if (pl.pose === 'sleep') { // не дома: одеяло кодом, сверху голова героя
      drawSleeper(v.p, t, false);
      g.setPosition(v.x, v.y + 10).setScale(HERO_K).setDepth(v.y + 40);
      spr.setFrame(anim(0).idle[0]).setCrop(0, 0, sh.w, sh.h - sh.foot - 62);
      spr.setPosition(v.x, v.y + 10 - 42 * HERO_K + 80 * HERO_SCALE).setDepth(v.y + 41); // голова там, где была подушка
      v.label?.setPosition(v.x, v.y - 30 * HERO_K).setDepth(1e6).setText(`${pl.name} 💤`).setAlpha(0.8);
      return;
    }

    v.extra.fillStyle(0x000000, 0.28).fillEllipse(v.x, v.y, 26 * HERO_K, 9 * HERO_K).setDepth(-8000); // тень
    const atk = (now - v.attackAt) / ATTACK_MS;
    if (pl.pose === 'fish') {
      const fd = v.dir === 1 ? 1 : 2; // удочка в сторону взгляда
      spr.setFrame(anim(fd).idle[0]);
      g.lineStyle(1.5, 0x8a5a2b).lineBetween(8, -20, 30, -44);
      g.lineStyle(0.7, 0xeeeeee, 0.8).lineBetween(30, -44, 40, -10);
      g.setScale((fd === 1 ? -1 : 1) * HERO_K, HERO_K).setDepth(v.y + 1);
    } else if (pl.pose === 'sit') {
      // у костра в деревне: поза на лавке с той стороны от огня, где сидит герой; иначе стойка без ног чуть ниже
      const fire = this.map.objects.find(o => o.kind === 'campfire');
      const dx = fire ? v.x - fire.x : 0, dy = fire ? v.y - fire.y : 0;
      const side = dy > Math.abs(dx) * 0.6 ? 'bottom' : dx < 0 ? 'left' : 'right';
      const sf = fire ? heroSit(pl.cls, pl.gender, tier, side) : undefined;
      if (sf !== undefined) spr.setFrame(sf);
      else {
        spr.setFrame(anim(0).idle[0]).setCrop(0, 0, sh.w, sh.h - sh.foot - 22);
        spr.setY(v.y + 22 * HERO_SCALE - 4 * HERO_K);
      }
    } else if (atk >= 0 && atk <= 1 && anim(v.dir).attack[1] > 0) { // удар мечом или заклинание: кадры удара PixelLab
      const [a, n] = anim(v.dir).attack;
      spr.setFrame(a + Math.min(n - 1, Math.floor(atk * n)));
    } else if (v.moving && pl.pose !== 'downed') {
      const [a, n] = anim(v.dir).run;
      spr.setFrame(a + Math.floor(t * RUN_FPS) % n);
    } else spr.setFrame(idle(pl.pose === 'downed' ? 0 : v.dir));
    if (pl.pose === 'downed') { spr.setRotation(-Math.PI / 2).setAlpha(0.75).setPosition(v.x - 14 * HERO_K, v.y - 4 * HERO_K); }
    if (now - v.flashAt < 160) spr.setAlpha(0.45);
    if (pl.status === 'reconnecting') spr.setAlpha(0.5);
    const label = pl.status === 'reconnecting' ? `${pl.name} (нет связи)` : pl.pose === 'downed' ? `${pl.name} - без сознания` : pl.name;
    v.label?.setPosition(v.x, v.y - 46 * HERO_K).setDepth(1e6).setText(label).setAlpha(1).setColor(pl.slot === S.slot ? '#fff6c0' : '#ffffff');
    // полоска подъёма напарником
    if (pl.pose === 'downed' && v.revive) {
      const k = Math.min(1, 1 - (v.revive.at - performance.now()) / v.revive.ms);
      if (k >= 1) v.revive = undefined;
      else {
        v.extra.fillStyle(0x000000, 0.6).fillRect(v.x - 21, v.y - 40 * HERO_K, 42, 6);
        v.extra.fillStyle(0x90ffb0).fillRect(v.x - 20, v.y - 40 * HERO_K + 1, 40 * k, 4).setDepth(1e6 - 1);
      }
    } else v.revive = undefined;
    // поплавок
    if (pl.pose === 'fish' && pl.fishSpot && pl.fishPhase === 'wait') {
      const o = this.map.objects.find(o => o.id === pl.fishSpot);
      if (o) {
        const d = this.waterOffset(o);
        const bx = o.x + d.x, by = o.y + d.y;
        const off = Math.sin(t * 2.5) * 1;
        v.extra.fillStyle(0xffffff).fillCircle(bx, by + off - 2, 3);
        v.extra.fillStyle(0xe03030).fillCircle(bx, by + off - 4, 3);
        v.extra.setDepth(-8000);
      }
    }
  }

  /** Кадр монстра. Старые листы: кадр = направление. Анимированные: удар 0.5 с после атаки, шаг при движении, иначе стойка. */
  private monFrame(s: MonArt, v: View, m: MonsterPub, t: number, now: number): number {
    if (!s.anim || !s.cols) return m.dead ? 1 : v.dir;
    const row = v.dir * s.cols;
    if (m.dead) return row + s.anim.idle[0];
    const since = now - v.attackAt;
    if (since >= 0 && since < 500) return row + s.anim.attack[Math.min(s.anim.attack.length - 1, Math.floor(since / 500 * s.anim.attack.length))];
    const seq = m.moving ? s.anim.walk : s.anim.idle;
    return row + seq[Math.floor(t * (m.moving ? 8 : 2)) % seq.length];
  }

  private drawMon(v: View, m: MonsterPub, t: number, now: number) {
    const g = v.g;
    g.clear(); v.extra.clear();
    if (m.dead) {
      const a = Math.max(0, 1 - (now - v.deadAt) / 1500);
      g.setAlpha(a).setVisible(a > 0);
      if (a <= 0) { v.spr?.setVisible(false); return; }
    } else g.setAlpha(now - v.flashAt < 140 ? 0.5 : 1).setVisible(true);
    // спрайт из листа Димы (tools/monster_sheet.py): кадр по направлению, при ходьбе подпрыгивает, мёртвый лежит на боку
    // единый каталог (assets.ts): лист, оттенок и масштаб; новые монстры пока перекрашенные старые
    const s = MONSTER_ART[m.kind];
    if (!this.lazySheet(`mon_${s.sheet}`, `assets/monsters/${s.sheet}.png`, s.w, s.h)) { g.setVisible(false); v.spr?.setVisible(false); return; }
    if (!v.spr) v.spr = this.add.sprite(v.x, v.y, `mon_${s.sheet}`).setScale(s.scale).setOrigin(0.5, (s.h - s.foot) / s.h);
    const hop = m.moving && !m.dead && !s.anim ? Math.abs(Math.sin((t + v.id.length) * 12)) * 2 : 0;
    const enraged = v.enragedAt && !m.dead;
    v.spr.setFrame(this.monFrame(s, v, m, t, now)).setPosition(v.x, v.y - hop).setDepth(v.y).setAlpha(g.alpha).setVisible(g.visible)
      .setRotation(m.dead ? -Math.PI / 2 : 0).setTint(m.dead ? 0x888888 : enraged ? 0xff7070 : s.tint ?? 0xffffff);
    const bw = (s.bw ?? s.w * 0.7) * s.scale, bh = (s.bh ?? s.h - s.foot) * s.scale; // тело без вспышек удара
    v.extra.fillStyle(0x000000, 0.25).fillEllipse(v.x, v.y, bw, 8).setDepth(-8000); // тень
    if (MONSTERS[m.kind].boss && !m.dead) v.extra.lineStyle(2, 0xffc040, 0.6).strokeEllipse(v.x, v.y, bw * 1.15, 14);
    if (!m.dead && (m.hp < m.maxHp || this.target === m.id) && !MONSTERS[m.kind].boss) {
      const w = 26, y = v.y - bh - 6;
      v.extra.fillStyle(0x000000, 0.6).fillRect(v.x - w / 2 - 1, y - 1, w + 2, 5);
      v.extra.fillStyle(0xd83a3a).fillRect(v.x - w / 2, y, (w * m.hp) / m.maxHp, 3);
      v.extra.setDepth(1e6 - 1);
    }
    if (m.shielded && !m.dead) { // паутинный щит: белый кокон, сжигается огнём
      const r = bw * 0.7;
      v.extra.lineStyle(2, 0xf0f0ff, 0.8).strokeEllipse(v.x, v.y - r * 0.6, r * 2.2, r * 1.8);
      v.extra.lineStyle(1, 0xf0f0ff, 0.5).strokeEllipse(v.x, v.y - r * 0.6, r * 1.6, r * 1.3);
      v.extra.setDepth(1e6 - 1);
    }
    if (m.stunned && !m.dead) {
      for (let i = 0; i < 3; i++) {
        const a = t * 5 + (i * Math.PI * 2) / 3;
        v.extra.fillStyle(0xffe14a).fillCircle(v.x + Math.cos(a) * 9, v.y - 26 + Math.sin(a) * 3, 2);
      }
      v.extra.setDepth(1e6 - 1);
    }
  }

  // ---------------- эффекты ----------------

  private posOf(id: string): { x: number; y: number } | null {
    if (id === `p${S.slot}`) return { x: this.me.x, y: this.me.y };
    const v = this.views.get(id);
    return v ? { x: v.x, y: v.y } : null;
  }

  floatText(x: number, y: number, text: string, color: string, size = 14, delay = 0) {
    const tx = this.add.text(x, y, text, { fontFamily: 'Trebuchet MS, sans-serif', fontSize: `${size}px`, color, stroke: '#000000', strokeThickness: 3, fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(1e6 + 1).setResolution(2).setAlpha(delay ? 0 : 1);
    this.tweens.add({ targets: tx, y: y - 30, alpha: { from: 1, to: 0 }, duration: 1100, delay, ease: 'Cubic.out', onComplete: () => tx.destroy() });
  }

  private puff(x: number, y: number, color = 0xd8c8a0, n = 10) {
    for (let i = 0; i < n; i++) {
      const c = this.add.circle(x, y, 3 + Math.random() * 4, color, 0.8).setDepth(1e5);
      this.tweens.add({ targets: c, x: x + (Math.random() - 0.5) * 50, y: y - Math.random() * 40, alpha: 0, scale: 0.3, duration: 600 + Math.random() * 400, onComplete: () => c.destroy() });
    }
  }

  fx(f: Fx) {
    switch (f.type) {
      case 'hit': {
        const tp = this.posOf(f.target);
        const fromView = f.from ? this.views.get(f.from) : undefined;
        if (fromView) fromView.attackAt = performance.now();
        const tv = this.views.get(f.target);
        if (tv) tv.flashAt = performance.now();
        if (!tp) return;
        const isPlayer = f.target.startsWith('p');
        if (f.kind === 'monster' && f.from && f.target === pid(S.slot)) this.retaliate(f.from);
        if (f.kind === 'fireball' && f.from) {
          const fp = this.posOf(f.from);
          if (fp) {
            const ball = this.add.circle(fp.x, fp.y - 40, 5, 0xff8a20).setDepth(1e5);
            const glow = this.add.circle(fp.x, fp.y - 40, 10, 0xffc040, 0.35).setDepth(1e5);
            this.tweens.add({ targets: [ball, glow], x: tp.x, y: tp.y - 12, duration: 220, onComplete: () => { ball.destroy(); glow.destroy(); this.puff(tp.x, tp.y - 12, 0xff7a20, 6); } });
            this.floatText(tp.x, tp.y - 30, `-${f.amount}`, '#ffe0a0', 14, 220);
            sfx('fire');
            return;
          }
        }
        if (f.kind === 'bash') { this.puff(tp.x, tp.y - 10, 0xffffff, 6); sfx('bash'); }
        else sfx(isPlayer ? 'hurt' : 'hit');
        this.floatText(tp.x, tp.y - 30, `-${f.amount}`, isPlayer ? '#ff6060' : '#ffffff');
        return;
      }
      case 'heal': {
        const tp = this.posOf(f.target);
        if (!tp) return;
        const ring = this.add.circle(tp.x, tp.y - 16, 8, 0x60ff90, 0.5).setDepth(1e5);
        this.tweens.add({ targets: ring, scale: 3.5, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
        const fv = this.views.get(f.from); if (fv) fv.attackAt = performance.now();
        this.floatText(tp.x, tp.y - 40, `+${f.amount}`, '#70ff90');
        sfx('heal');
        return;
      }
      case 'levelup': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) {
          this.floatText(tp.x, tp.y - 60, `Уровень ${f.level}!`, '#ffd84a', 18);
          for (let i = 0; i < 2; i++) {
            const r = this.add.circle(tp.x, tp.y - 16, 10, 0xffd84a, 0.4).setDepth(1e5);
            this.tweens.add({ targets: r, scale: 5, alpha: 0, duration: 900, delay: i * 250, onComplete: () => r.destroy() });
          }
        }
        sfx('level');
        return;
      }
      case 'xp': {
        if (f.slot !== S.slot) return;
        this.floatText(this.me.x, this.me.y - 58, `+${f.amount} опыта`, '#9ad0ff', 12, 150);
        return;
      }
      case 'loot': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) this.floatText(tp.x, tp.y - 70, f.text, '#ffe9a0', 12, 300);
        return;
      }
      case 'collect': {
        const o = this.map.objects.find(o => o.id === f.id);
        if (o) this.puff(o.x, o.y);
        sfx('collect');
        return;
      }
      case 'campfireLit': {
        const o = this.map?.objects.find(o => o.id === 'campfire');
        if (o && this.loc === 'village') { this.puff(o.x, o.y - 10, 0xffa030, 16); this.cameras.main.flash(250, 255, 180, 80); }
        sfx('fire');
        return;
      }
      case 'repair': {
        if (this.loc !== 'village') return;
        const o = this.map.objects.find(o => o.id === f.id);
        if (o) for (let i = 0; i < 3; i++) this.time.delayedCall(i * 150, () => this.puff(o.x + (i - 1) * 50, o.y - 20, 0xd8c8a0, 12));
        this.cameras.main.shake(200, 0.004);
        sfx('collect');
        return;
      }
      case 'catch': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) this.floatText(tp.x, tp.y - 60, `Поймал: ${f.name}!`, '#a0e8ff', 14);
        if (f.slot === S.slot) sfx('catch');
        return;
      }
      case 'miss': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) this.floatText(tp.x, tp.y - 60, 'Рыба ушла...', '#cccccc', 12);
        return;
      }
      case 'eat': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) this.floatText(tp.x, tp.y - 60, 'Ням!', '#ffcf80', 13);
        return;
      }
      case 'revive': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) { this.puff(tp.x, tp.y - 10, 0x90ffb0, 12); this.floatText(tp.x, tp.y - 60, 'На ногах!', '#90ffb0', 14); }
        sfx('heal');
        return;
      }
      case 'cook': {
        const o = this.map?.objects.find(o => o.id === 'campfire');
        if (o && this.loc === 'village') { this.puff(o.x, o.y - 20, 0xbbbbbb, 8); this.floatText(o.x, o.y - 40, `Пожарено: ${f.n}`, '#ffcf80', 13); }
        sfx('collect');
        return;
      }
      case 'telegraph': { // опасная область: заливка растёт до удара
        const ring = this.add.ellipse(f.x, f.y, f.r * 2, f.r * 1.2).setStrokeStyle(2, 0xff3020, 0.9).setFillStyle(0xff2010, 0.12).setDepth(-7000);
        const fill = this.add.ellipse(f.x, f.y, 2, 1.2, 0xff4020, 0.35).setDepth(-6999);
        this.tweens.add({ targets: fill, width: f.r * 2, height: f.r * 1.2, duration: f.ms, onComplete: () => { ring.destroy(); fill.destroy(); } });
        sfx('warn');
        return;
      }
      case 'slam': {
        this.puff(f.x, f.y, 0xbba080, 14);
        const ring = this.add.ellipse(f.x, f.y, f.r * 2, f.r * 1.2, 0xffd080, 0.5).setDepth(-6998);
        this.tweens.add({ targets: ring, alpha: 0, scale: 1.2, duration: 400, onComplete: () => ring.destroy() });
        this.cameras.main.shake(150, 0.005);
        sfx('slam');
        return;
      }
      case 'proj': { // стрела гоблина-лучника
        const fp = this.posOf(f.from), tp = this.posOf(f.target);
        if (!fp || !tp) return;
        const ang = Math.atan2(tp.y - fp.y, tp.x - fp.x);
        const arrow = this.add.rectangle(fp.x, fp.y - 20, 14, 2, 0xe8d8b0).setRotation(ang).setDepth(1e5);
        this.tweens.add({ targets: arrow, x: tp.x, y: tp.y - 18, duration: 200, onComplete: () => arrow.destroy() });
        sfx('arrow');
        return;
      }
      case 'summon': {
        const tp = this.posOf(f.target) ?? this.views.get(f.target);
        if (tp) this.puff(tp.x, tp.y, 0x806040, 10);
        return;
      }
      case 'enrage': {
        const v = this.views.get(f.target);
        if (v) { v.enragedAt = performance.now(); this.floatText(v.x, v.y - 70, 'В ярости!', '#ff6040', 16); }
        this.cameras.main.flash(200, 255, 60, 40);
        return;
      }
      case 'trophy': sfx('quest'); return;
      case 'upgrade': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) { this.floatText(tp.x, tp.y - 70, `${f.item}: ступень ${f.tier + 1}!`, '#ffe9a0', 14); this.puff(tp.x, tp.y - 20, 0xffe0a0, 12); }
        sfx('forge');
        return;
      }
      case 'give': {
        const tp = this.posOf(`p${f.to}`);
        if (tp) this.floatText(tp.x, tp.y - 70, f.text, '#ffe9a0', 12);
        sfx('collect');
        return;
      }
      case 'reviveStart': {
        const v = this.views.get(`p${f.slot}`);
        if (v) v.revive = { at: performance.now() + f.ms, ms: f.ms };
        return;
      }
      case 'reviveCancel': {
        const v = this.views.get(`p${f.slot}`);
        if (v) { v.revive = undefined; this.floatText(v.x, v.y - 60, 'Подъём сорван', '#ff9090', 12); }
        return;
      }
      case 'slowed': {
        const tp = this.posOf(`p${f.slot}`);
        if (tp) this.floatText(tp.x, tp.y - 60, 'Паутина!', '#e0e0ff', 13);
        return;
      }
      case 'shield': {
        const v = this.views.get(f.target);
        if (v) this.floatText(v.x, v.y - 70, f.on ? 'Паутинный щит! Нужен огонь' : 'Паутина сгорела!', f.on ? '#f0f0ff' : '#ffb060', 15);
        if (f.on) this.hud.hint('web');
        return;
      }
      case 'garden': {
        const o = this.map.objects.find(o => o.id === f.id);
        if (o) {
          const text = f.what === 'water' ? 'Полито 💧' : f.what === 'plant' ? `Посажено: ${f.text}` : f.text ?? '';
          this.floatText(o.x, o.y - 40, text, f.what === 'water' ? '#9ad0ff' : '#b8ff9a', 13);
          this.puff(o.x, o.y - 10, f.what === 'water' ? 0x9ad0ff : 0x90e070, 8);
        }
        sfx('collect');
        return;
      }
      case 'puzzle': {
        const o = this.map.objects.find(o => o.id === f.id) ?? this.map.objects.find(o => o.kind === 'stairs');
        if (o) this.puff(o.x, o.y - 14, f.what === 'reset' ? 0x8080a0 : f.what === 'solved' ? 0xffe080 : 0xc0d8ff, f.what === 'solved' ? 16 : 8);
        if (f.what === 'solved') this.cameras.main.shake(250, 0.004);
        sfx(f.what === 'reset' ? 'hit' : 'collect');
        this.refreshObjects();
        return;
      }
    }
  }

  // ---------------- контекстное действие ----------------

  private updateContext() {
    const mine = S.mine();
    if (!mine) return this.hud.setContext(null);
    if (mine.pose === 'sleep') return this.hud.setContext('Встать', () => socketEmit('wake'));
    if (mine.pose === 'downed') return this.hud.setContext(null);
    if (mine.pose === 'fish') {
      if (mine.fishPhase === 'wait') return this.hud.setContext('Смотать удочку', () => socketEmit('fish', { action: 'stop' }));
      return this.hud.setContext('Забросить', () => socketEmit('fish', { action: 'cast' }));
    }
    if (mine.pose === 'sit') return this.hud.setContext('Встать', () => socketEmit('sit'));
    // напарник без сознания
    const partner = S.partner();
    if (partner && partner.loc === this.loc && partner.pose === 'downed' && Math.hypot(partner.x - this.me.x, partner.y - this.me.y) < 120) {
      return this.hud.setContext('Поднять напарника', () => this.goDo({ type: 'revive', slot: partner.slot }, partner.x, partner.y));
    }
    const os = S.world?.objState ?? {};
    let best: MapObj | null = null, bd = 64;
    for (const o of this.map.objects) {
      if ((o.kind === 'trash' || o.kind === 'material') && debrisGone(o, os)) continue;
      if (o.kind === 'table' || o.kind === 'plant') continue;
      if (o.flag && !S.world?.flags[o.flag]) continue;
      if (o.kind === 'fishSpot' && !S.world?.flags.fishing) continue;
      if (o.kind === 'bed' && o.slot !== S.slot) continue;
      const d = Math.hypot(o.x - this.me.x, o.y - this.me.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) return this.hud.setContext(null);
    const o = best;
    const label = ({
      trash: 'Собрать мусор', material: 'Собрать', sign: 'Осмотреть', gate: os.gate === 'repaired' ? null : 'Починить калитку',
      campfire: os.campfire === 'lit' ? 'Костёр' : 'Разжечь костёр', house: os.house === 'repaired' ? 'Войти в дом' : 'Починить дом',
      bed: 'Лечь спать', sharedChest: 'Открыть сундук',
      fisherman: 'Поговорить', fishSpot: 'Рыбачить', table: null, plant: null, houseExit: null,
      stairs: o.tag === 'gate' ? 'Пройти в ворота' : o.tag === 'door' ? 'Пройти в дверь' : 'Спуститься ниже', cage: os.cage === 'open' ? null : 'Открыть клетку',
      smith: S.world?.flags.forge ? 'Кузница' : 'Поговорить',
      garden: gardenLabel(o.id), supplies: S.world?.flags.gardenTools ? null : 'Обыскать склад',
      crypt: 'Войти в склеп', tomb: 'Прочитать надпись',
      plate: null, lever: 'Потянуть рычаг', crystal: 'Пробудить кристалл', boulder: os.boulder === 'moved' ? null : 'Сдвинуть камень',
      rune: 'Нажать руну', plaque: 'Посмотреть в зеркало', hellForge: S.world?.flags.hellForgeLit ? null : 'Разжечь горн',
    } as Record<string, string | null>)[o.kind];
    if (!label) return this.hud.setContext(null);
    this.hud.setContext(label, () => { const pt = approachPoint(this.map, o, this.me.x, this.me.y); this.goDo({ type: 'interact', id: o.id }, pt.x, pt.y); });
  }
}

function dirOf(dx: number, dy: number, prev: number) {
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return prev;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
}

let emitFn: (ev: string, d?: unknown) => void = () => {};
export function setEmitter(fn: (ev: string, d?: unknown) => void) { emitFn = fn; }
function socketEmit(ev: string, d?: unknown) { emitFn(ev, d); }

/** Что сделать с грядкой сейчас. */
function gardenLabel(id: string): string {
  if (!S.world?.flags.gardenTools) return 'Грядка';
  const bed = S.world.garden?.[id];
  if (!bed) return 'Посадить';
  if (bed.stage >= CROPS[bed.crop].stages) return 'Собрать урожай';
  return bed.watered ? 'Грядка' : 'Полить';
}

/** Мусор убран. В старых сохранениях мусор лежал в других клетках: после костра (мусор) и ремонта дома (материалы) его нет. */
function debrisGone(o: MapObj, os: Record<string, string>) {
  return os[o.id] === 'removed' || (o.kind === 'trash' ? !!os.campfire : os.house === 'repaired');
}
