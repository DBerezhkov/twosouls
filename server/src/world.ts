// Живой мир одной пары игроков. Сервер - единственный источник правды по бою, опыту, луту и заданиям.
import type { Server, Socket } from 'socket.io';
import {
  ABILITIES, AUTOSAVE_MS, CAMP_SEEDS, CLASSES, CLASS_SLOTS, COOK_RECIPES, CROPS, EQUIPMENT, FISH_BITE_MAX, FISH_BITE_MIN, FISH_CATCH_CHANCE,
  FISH_TABLE, FISH_XP, FOOD_ORDER, FORGE_TIERS, ITEMS, KO_HOME_HP_PCT, MAX_LEVEL, MEAT_COOLDOWN, MONSTERS,
  RECONNECT_GRACE_MS, REVIVE_HP_PCT, SNAPSHOT_MS, TICK_MS, TIER_MULT, TILE, TROPHIES, reviveDelay, xpLevelFactor, xpToNext,
  type CropId, type ItemId, type MonsterDef, type MonsterKind, type SlotId,
} from '../../shared/config.ts';
import { chainOf } from '../../shared/regions.ts';
import {
  CAMP_LINES, CRYPT_LINES, FISHERMAN_LINES, HELL_FORGE_LINES, LOCATIONS, QUESTS, SMITH_LINES, TEMPLE_LINES, WORLD_MAP, type LocId, type StepDef,
} from '../../shared/content.ts';
import { RUNES, RUNE_SEQ_LEN } from '../../shared/temple.ts';
import { approachPoint, circleBlocked, reachOf, findPath, getMap, isExitPx, lineClear, moveWithCollision, type ParsedMap } from '../../shared/maps.ts';
import type {
  Fx, MePriv, MonsterPub, PlayerPub, PlayerSave, Pose, Snapshot, WorldFile, WorldPub, WorldSave, WorldStats,
} from '../../shared/types.ts';
import { pid, SAVE_VERSION } from '../../shared/types.ts';
import { writeWorld } from './store.ts';

interface PState extends PlayerSave {
  loc: LocId;
  x: number; y: number; dir: number; moving: boolean;
  pose: Pose;
  socket: Socket | null;
  disconnectedAt: number;
  lastPosAt: number;
  attackTarget: string | null;
  cds: Record<string, number>;
  sleepReady: boolean;
  fishing: null | { spot: string; phase: 'idle' | 'wait'; biteAt: number };
  downedAt: number;
  /** Где герой сел или начал рыбачить: мелкие поправки позиции позу не сбрасывают. */
  anchor: { x: number; y: number } | null;
  /** Этот герой поднимает напарника. */
  reviving: { target: number; at: number } | null;
  /** Сколько раз героя поднимали за игровой день (задержка растёт, сон сбрасывает). */
  revived: number;
  /** Замедление паутиной: до когда и во сколько раз. Скорость считает клиент, сервер лишь сообщает. */
  slowUntil: number; slowMult: number;
  /** Держит рычаг храма (id зала) с места holdAt: отошёл - отпустил. */
  holding: string | null; holdAt: { x: number; y: number } | null;
}

interface Mon {
  id: string; kind: MonsterKind; def: MonsterDef; loc: LocId;
  x: number; y: number; homeX: number; homeY: number;
  hp: number; state: 'idle' | 'chase' | 'return' | 'flee' | 'tired' | 'dead';
  target: number | null; threat: number[];
  tauntSlot: number; tauntUntil: number; stunUntil: number; nextAttack: number;
  wanderAt: number; goal: { x: number; y: number } | null;
  path: { x: number; y: number }[]; pathAt: number;
  fleeUntil: number; tiredUntil: number; dir: number; moving: boolean;
  summoned: boolean;
  /** Объявленный опасный удар: бьёт по кругу в момент at. */
  cast: { x: number; y: number; r: number; mult: number; at: number } | null;
  engagedAt: number; nextSlam: number; nextAoe: number; nextSummon: number; enraged: boolean;
  /** Паутинный щит босса до этого времени; следующий щит. */
  shieldUntil: number; nextShield: number;
}

const NO_SPEED_CHECK = process.env.TEST_NO_SPEED === '1'; // только для автотестов
const SPAWNABLE = new Set(['.', ',', ':']);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const WORLD_LOCS: LocId[] = (Object.keys(LOCATIONS) as LocId[]).filter(l => l !== 'edge' && l !== 'house');
/** Режим разработчика: только при DEV_MODE=1 у сервера, обычным игрокам недоступен. */
export const DEV_MODE = process.env.DEV_MODE === '1';
/** Тестовый режим (TEST_MODE=1): все места открыты для перехода, новую игру можно начать одному.
 *  Флаги в сохранение не пишутся: выключили - мир снова идёт по сюжету. */
export const TEST_MODE = process.env.TEST_MODE === '1';
/** Старт одному для всех, без тестового режима (решение Димы 2026-12-13, пока идёт тестирование). */
export const SOLO_START = true;
/** Плиты первого зала храма. */
const PLATES = getMap('temple').objects.filter(o => o.kind === 'plate');
/** objState для клиентов: без ответа загадки рун. */
const pubObjState = (os: Record<string, string>) => { const { runeSeq: _hidden, ...rest } = os; return rest; };
const emptyStats = (startedAt: number): WorldStats => ({ startedAt, kills: 0, fish: 0, veggies: 0, bosses: 0, rescued: 0, cooked: 0 });

export class WorldRuntime {
  readonly room: string;
  w: WorldSave; // живое состояние мира (поле players не используется, игроки в this.players)
  players = new Map<number, PState>();
  monsters = new Map<LocId, Mon[]>();
  private monSeq = 0;
  private tickTimer: NodeJS.Timeout;
  private snapTimer: NodeJS.Timeout;
  private lastTick = Date.now();
  private saveTimer: NodeJS.Timeout;
  /** Есть несохранённые изменения: автосохранение запишет их в течение AUTOSAVE_MS. */
  private dirty = false;

  constructor(private io: Server, public wf: WorldFile, private onUnload: (rt: WorldRuntime) => void) {
    this.room = `w:${wf.meta.id}`;
    this.w = structuredClone(wf.save!);
    this.w.stats ??= emptyStats(wf.meta.createdAt);
    this.w.trophies ??= [];
    this.w.garden ??= {};
    for (const loc of WORLD_LOCS) {
      const saved = this.w.mobs?.[loc];
      if (saved && LOCATIONS[loc].respawn !== 'none') this.restoreMobs(loc, saved);
      else this.respawn(loc, true);
    }
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.snapTimer = setInterval(() => this.safe(() => this.sendSnapshots()), SNAPSHOT_MS);
    this.saveTimer = setInterval(() => { if (this.dirty) this.safe(() => this.save()); }, AUTOSAVE_MS);
  }

  private get journal() { return this.w.stats!; }
  private touch() { this.dirty = true; }

  // ---------------- подключение ----------------

  attach(slot: number, socket: Socket) {
    let p = this.players.get(slot);
    if (p) {
      if (p.socket && p.socket.id !== socket.id) {
        p.socket.emit('kicked', 'Вы зашли в этот мир с другой вкладки.');
        p.socket.disconnect(true);
      }
      p.socket = socket;
      p.disconnectedAt = 0;
    } else {
      const saved = structuredClone(this.wf.save!.players[slot]);
      p = {
        ...saved, loc: 'village', x: 0, y: 0, dir: 0, moving: false, pose: 'idle', socket, disconnectedAt: 0,
        lastPosAt: Date.now(), attackTarget: null, cds: {}, sleepReady: false, fishing: null, downedAt: 0,
        anchor: null, reviving: null, revived: 0, slowUntil: 0, slowMult: 1, holding: null, holdAt: null,
      };
      p.hp = Math.min(Math.max(1, p.hp), this.stats(p).maxHp);
      this.placeAtHome(p);
      this.players.set(slot, p);
    }
    socket.join(this.room);
    p.lastPosAt = Date.now();
    socket.emit('init', {
      slot, worldId: this.wf.meta.id, code: this.wf.meta.code, loc: p.loc, x: p.x, y: p.y,
      chat: this.wf.meta.chat.slice(-50), iceServers: iceServers(),
    });
    this.sendWorld(socket);
    this.sendMe(p);
    this.toastAll(`${p.name} в игре`, slot);
    this.broadcastPresence();
  }

  detach(slot: number, socket: Socket) {
    const p = this.players.get(slot);
    if (!p || p.socket?.id !== socket.id) return;
    p.socket = null;
    p.disconnectedAt = Date.now();
    p.moving = false;
    p.attackTarget = null;
    p.sleepReady = false;
    this.cancelRevive(p);
    this.releaseLever(p); // отключился - загадка с рычагом сбрасывается
    this.broadcastPresence();
    this.checkSleep();
  }

  /** Окончательный выход игрока: прогресс сохраняется сразу, герой уходит спать домой. */
  remove(slot: number) {
    const p = this.players.get(slot);
    if (!p) return;
    this.safe(() => this.save());
    if (p.socket) p.socket.leave(this.room);
    this.players.delete(slot);
    for (const list of this.monsters.values()) for (const m of list) if (m.target === slot) m.target = null;
    this.toastAll(`${p.name} вышел из игры`);
    this.broadcastPresence();
    this.checkSleep();
    if (this.players.size === 0) this.unload();
  }

  private unload() {
    clearInterval(this.tickTimer);
    clearInterval(this.snapTimer);
    clearInterval(this.saveTimer);
    this.safe(() => this.save());
    this.onUnload(this);
  }

  private broadcastPresence() {
    this.io.to(this.room).emit('presence', [0, 1].map(s => ({ slot: s, status: this.statusOf(s) })));
  }

  private statusOf(slot: number): PlayerPub['status'] {
    const p = this.players.get(slot);
    if (!p) return 'offline';
    return p.socket ? 'online' : 'reconnecting';
  }

  private placeAtHome(p: PState) {
    if (this.w.objState.house === 'repaired') {
      const m = getMap('house');
      const bed = m.objects.find(o => o.kind === 'bed' && o.slot === p.slot)!;
      const pt = approachPoint(m, bed, bed.x + TILE, bed.y);
      p.loc = 'house'; p.x = pt.x; p.y = pt.y;
    } else { // дома ещё нет: герои приходят из леса на опушку
      const m = getMap('edge');
      p.loc = 'edge'; p.x = m.start!.x; p.y = m.start!.y + (p.slot ? 20 : -20);
    }
    p.lastPosAt = Date.now();
  }

  // ---------------- состояние для клиента ----------------

  stats(p: PlayerSave) {
    const c = CLASSES[p.cls];
    const lv = p.level - 1;
    let atk = c.atk + c.atkPerLevel * lv, def = c.def + c.defPerLevel * lv;
    for (const e of p.equipment) if (e.equipped) {
      atk += EQUIPMENT[e.slot].atk * TIER_MULT[e.tier];
      def += EQUIPMENT[e.slot].def * TIER_MULT[e.tier];
    }
    return { maxHp: p.maxHp ?? c.hp + c.hpPerLevel * lv, atk: Math.round(atk), def: Math.round(def) };
  }

  private hasEquipped(p: PlayerSave, slot: SlotId) {
    return p.equipment.some(e => e.slot === slot && e.equipped);
  }

  private pub(slot: number): PlayerPub | null {
    const p = this.players.get(slot);
    const src: PlayerSave | undefined = p ?? this.wf.save!.players[slot];
    if (!src) return null;
    const st = this.stats(src);
    const equip: PlayerPub['equip'] = {};
    for (const e of src.equipment) if (e.equipped) equip[e.slot] = e.tier;
    if (p) {
      return {
        slot, name: p.name, cls: p.cls, gender: p.gender, level: p.level, hp: Math.round(p.hp), maxHp: st.maxHp,
        xp: p.xp, xpNext: xpToNext(p.level), loc: p.loc, x: Math.round(p.x), y: Math.round(p.y), dir: p.dir,
        moving: p.moving, pose: p.pose, status: this.statusOf(slot), equip,
        fishPhase: p.fishing?.phase, fishSpot: p.fishing?.spot, sleepReady: p.sleepReady,
        reviveAt: [...this.players.values()].find(q => q.reviving?.target === slot)?.reviving?.at,
      };
    }
    // офлайн: спит дома в своей кровати
    let loc: LocId = 'edge', x = 0, y = 0;
    if (this.w.objState.house === 'repaired') {
      const bed = getMap('house').objects.find(o => o.kind === 'bed' && o.slot === slot)!;
      loc = 'house'; x = bed.x; y = bed.y;
    } else {
      const m = getMap('edge');
      x = m.start!.x; y = m.start!.y + (slot ? 20 : -20);
    }
    return {
      slot, name: src.name, cls: src.cls, gender: src.gender, level: src.level, hp: st.maxHp, maxHp: st.maxHp,
      xp: src.xp, xpNext: xpToNext(src.level), loc, x, y, dir: 0, moving: false, pose: 'sleep', status: 'offline',
      equip, sleepReady: false,
    };
  }

  private worldPub(): WorldPub {
    let questTotal = 0;
    const st = this.currentStep();
    if (st?.type === 'collect') questTotal = this.countTag(st.tag);
    const monstersLeft: WorldPub['monstersLeft'] = {};
    for (const loc of WORLD_LOCS) monstersLeft[loc] = this.aggressiveAlive(loc);
    return {
      day: this.w.day, flags: this.w.flags, quest: this.w.quest, questTotal, questsDone: this.w.questsDone,
      objState: { ...pubObjState(this.w.objState), ...(this.leverHeld() ? { leverHeld: '1' } : {}) }, monstersLeft, stats: this.journal, trophies: this.w.trophies!, garden: this.w.garden!,
      dev: DEV_MODE || undefined, test: TEST_MODE || undefined,
    };
  }

  sendWorld(target?: Socket) {
    const wp = this.worldPub();
    if (target) target.emit('world', wp); else this.io.to(this.room).emit('world', wp);
  }

  sendMe(p: PState) {
    if (!p.socket) return;
    const st = this.stats(p);
    const me: MePriv = {
      slot: p.slot, inventory: p.inventory, equipment: p.equipment, atk: st.atk, def: st.def,
      cooldowns: p.cds, serverNow: Date.now(),
      slow: p.slowUntil > Date.now() ? { until: p.slowUntil, mult: p.slowMult } : undefined,
    };
    p.socket.emit('me', me);
  }

  private fx(f: Fx, loc?: LocId) {
    for (const p of this.players.values()) if (p.socket && (!loc || p.loc === loc)) p.socket.emit('fx', f);
  }

  private toast(p: PState, text: string) { p.socket?.emit('toast', text); }
  private toastAll(text: string, exceptSlot = -1) {
    for (const p of this.players.values()) if (p.slot !== exceptSlot) this.toast(p, text);
  }

  private sendSnapshots() {
    const players = [0, 1].map(s => this.pub(s)).filter(Boolean) as PlayerPub[];
    const t = Date.now();
    for (const p of this.players.values()) {
      if (!p.socket) continue;
      const mons: MonsterPub[] = (this.monsters.get(p.loc) ?? []).map(m => ({
        id: m.id, kind: m.kind, x: Math.round(m.x), y: Math.round(m.y), hp: Math.max(0, Math.round(m.hp)), maxHp: m.def.hp,
        dir: m.dir, moving: m.moving, dead: m.state === 'dead', stunned: m.stunUntil > t, level: m.def.level,
        shielded: m.shieldUntil > t || undefined,
      }));
      const snap: Snapshot = { t, players, monsters: mons };
      p.socket.volatile.emit('snap', snap);
    }
  }

  // ---------------- команды игроков ----------------

  onPos(slot: number, d: { x: number; y: number; dir: number; moving: boolean }) {
    const p = this.players.get(slot);
    if (!p || !p.socket) return;
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) return;
    if (p.pose === 'downed' || p.pose === 'sleep') return;
    const now = Date.now();
    const dt = Math.min(1, (now - p.lastPosAt) / 1000);
    const maxD = CLASSES[p.cls].speed * dt * 1.6 + 24;
    const m = getMap(p.loc);
    if ((!NO_SPEED_CHECK && dist(p.x, p.y, d.x, d.y) > maxD) || circleBlocked(m, d.x, d.y, 5)) {
      p.socket.emit('correct', { x: p.x, y: p.y });
      p.lastPosAt = now;
      return;
    }
    p.x = d.x; p.y = d.y; p.lastPosAt = now;
    if (p.holding && p.holdAt && dist(p.holdAt.x, p.holdAt.y, d.x, d.y) > 24) this.releaseLever(p);
    // сидит или рыбачит: последняя догоняющая позиция после подхода позу не сбрасывает, уход с места - сбрасывает
    if ((p.pose === 'sit' || p.pose === 'fish') && p.anchor) {
      if (dist(p.anchor.x, p.anchor.y, d.x, d.y) > 24) { p.pose = 'idle'; p.fishing = null; p.anchor = null; }
      else { p.moving = false; return; }
    }
    p.dir = d.dir | 0; p.moving = !!d.moving;
  }

  private objOf(p: PState, id: string) {
    const m = getMap(p.loc);
    const o = m.objects.find(o => o.id === id);
    if (!o || (o.flag && !this.w.flags[o.flag])) return null;
    if (dist(p.x, p.y, o.x, o.y) > reachOf(o)) return null;
    return o;
  }

  onInteract(slot: number, id: string) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed') return;
    const o = this.objOf(p, id);
    if (!o) return;
    this.touch();
    const os = this.w.objState;
    const step = this.currentStep();
    const notYet = () => this.toast(p, step ? `Сначала: ${step.text.toLowerCase()}` : 'Здесь пока нечего делать');
    switch (o.kind) {
      case 'sign':
        this.say(p, 'Указатель', ['«Деревня Тихий Ручей». Буквы почти стёрлись. Похоже, здесь давно никто не живёт.']);
        this.questEvent({ type: 'interact', target: 'sign' });
        return;
      case 'trash':
      case 'material': {
        if (os[o.id] === 'removed') return;
        if (!(step?.type === 'collect' && step.tag === o.tag)) return notYet();
        os[o.id] = 'removed';
        this.fx({ type: 'collect', id: o.id, by: slot }, p.loc);
        this.questEvent({ type: 'collect', tag: o.tag! });
        this.sendWorld();
        return;
      }
      case 'campfire':
        if (os.campfire === 'lit') { p.socket?.emit('open', { ui: 'campfire' }); return; }
        if (!(step?.type === 'interact' && step.target === 'campfire')) return notYet();
        os.campfire = 'lit';
        this.fx({ type: 'campfireLit' });
        this.questEvent({ type: 'interact', target: 'campfire' });
        this.sendWorld();
        return;
      case 'house':
        if (os.house === 'repaired') {
          const hm = getMap('house');
          this.moveTo(p, 'house', hm.doorPoint!.x, hm.doorPoint!.y);
          return;
        }
        if (!(step?.type === 'interact' && step.target === 'house')) return this.toast(p, 'Дом разрушен. ' + (step ? `Сначала: ${step.text.toLowerCase()}` : ''));
        os.house = 'repaired';
        os.gate = 'repaired'; // деревня восстанавливается целиком: дом, калитка, забор
        this.fx({ type: 'repair', id: 'house' });
        this.questEvent({ type: 'interact', target: 'house' });
        this.sendWorld();
        return;
      case 'gate':
        if (os.gate === 'repaired') return;
        if (!(step?.type === 'interact' && step.target === 'gate')) return notYet();
        os.gate = 'repaired';
        this.fx({ type: 'repair', id: 'gate' });
        this.questEvent({ type: 'interact', target: 'gate' });
        this.sendWorld();
        return;
      case 'sharedChest': { // один сундук в доме: сначала по сюжету снаряжение класса, потом общий сундук
        const cls = p.cls;
        const gearKey = cls === 'knight' ? 'chestKnight' : 'chestMage'; // ключи прежних сундуков, чтобы старые сохранения не выдали снаряжение второй раз
        if (!this.questAtLeast('prologue', 5) || os[gearKey] === 'opened') {
          p.socket?.emit('open', { ui: 'chest', chest: this.w.sharedChest });
          return;
        }
        os[gearKey] = 'opened';
        p.equipment = CLASS_SLOTS[cls].map(s => ({ slot: s, tier: 0, equipped: true }));
        this.fx({ type: 'loot', slot, text: CLASS_SLOTS[cls].map(s => EQUIPMENT[s].name).join(', ') });
        p.socket?.emit('tutorial', 'equip');
        this.sendMe(p);
        this.questEvent({ type: 'chest' });
        this.sendWorld();
        return;
      }
      case 'bed':
        if (o.slot !== slot) return this.toast(p, 'Это кровать напарника');
        if (!this.questAtLeast('prologue', 6)) return notYet();
        p.pose = 'sleep'; p.sleepReady = true; p.x = o.x; p.y = o.y; p.moving = false; p.attackTarget = null;
        this.checkSleep();
        return;
      case 'fisherman': {
        const st = this.currentStep();
        if (st?.type === 'interact' && st.target === 'fisherman') {
          this.say(p, 'Рыбак', FISHERMAN_LINES.thanks);
          this.questEvent({ type: 'interact', target: 'fisherman' });
          return;
        }
        if (this.w.flags.fishing) return this.say(p, 'Рыбак', [FISHERMAN_LINES.idle[Math.floor(Math.random() * FISHERMAN_LINES.idle.length)]]);
        return this.say(p, 'Рыбак', FISHERMAN_LINES.before);
      }
      case 'fishSpot': {
        if (!this.w.flags.fishing) return this.toast(p, 'Сначала поговорите с рыбаком');
        for (const q of this.players.values()) if (q !== p && q.fishing?.spot === o.id) return this.toast(p, 'Это место занято');
        p.fishing = { spot: o.id, phase: 'idle', biteAt: 0 };
        p.pose = 'fish'; p.moving = false; p.attackTarget = null; // стоит там же, где начал, только смотрит на воду
        p.anchor = { x: p.x, y: p.y };
        p.dir = this.waterDir(getMap(p.loc), o.tx, o.ty);
        p.socket?.emit('tutorial', 'fishing');
        return;
      }
      case 'stairs': { // лестница вниз в пещере или ворота в следующий участок лагеря
        const ch = chainOf(p.loc);
        if (!ch?.next || !ch.nextFlag) return;
        // решётка зала рычага поднята, пока напарник держит рычаг
        const held = p.loc === 'temple2' && [...this.players.values()].some(q => q !== p && q.holding === 'temple2' && q.loc === 'temple2' && q.socket);
        if (!this.w.flags[ch.nextFlag] && !held) {
          if (LOCATIONS[p.loc].spawns.some(s => MONSTERS[s.kind].boss)) return this.toast(p, 'Путь вниз стережёт хозяин этажа');
          if (ch.chain === 'temple') return this.toast(p, p.loc === 'temple2' ? TEMPLE_LINES.grateClosed : TEMPLE_LINES.doorClosed);
          return this.toast(p, ch.chain === 'camp' ? 'Ворота заперты: сначала разгоните охрану участка' : 'Сначала очистите этаж от врагов');
        }
        const next = ch.next as LocId;
        const tm = getMap(next);
        this.moveTo(p, next, tm.arrival.x + (p.slot ? 14 : -14), tm.arrival.y);
        return;
      }
      case 'cage': {
        if (os.cage === 'open') return this.toast(p, 'Клетка пуста: кузнец ушёл в деревню');
        if (!this.w.flags.boss_goblinKing) return this.toast(p, 'Ключ от клетки на поясе у Короля гоблинов');
        os.cage = 'open';
        this.w.flags.smithFreed = true;
        this.journal.rescued++;
        for (const q of this.players.values()) if (q.loc === p.loc) this.say(q, 'Кузнец', SMITH_LINES.freed);
        this.questEvent({ type: 'interact', target: 'cage' });
        this.sendWorld();
        return;
      }
      case 'smith': {
        const st = this.currentStep();
        if (st?.type === 'interact' && st.target === 'smith') {
          this.say(p, 'Кузнец', this.w.quest?.id === 'catacombs' ? SMITH_LINES.hell : SMITH_LINES.welcome);
          this.questEvent({ type: 'interact', target: 'smith' });
          return;
        }
        if (this.w.flags.forge) { p.socket?.emit('open', { ui: 'forge' }); return; }
        return this.say(p, 'Кузнец', [SMITH_LINES.idle[Math.floor(Math.random() * SMITH_LINES.idle.length)]]);
      }
      case 'garden': {
        if (!this.w.flags.gardenTools) {
          return this.toast(p, 'Грядки заросли, а инструментов нет.' + (this.w.flags.unlock_camp ? ' Кузнец говорил, что гоблины свезли их в свой лагерь.' : ''));
        }
        const bed = this.w.garden![o.id];
        if (!bed) { p.socket?.emit('open', { ui: 'garden', bed: o.id }); return; }
        const crop = CROPS[bed.crop];
        if (bed.stage >= crop.stages) return this.harvest(p, o.id);
        if (bed.watered) return this.toast(p, `${crop.name} растёт (${bed.stage}/${crop.stages}), сегодня уже полито`);
        bed.watered = true;
        this.fx({ type: 'garden', id: o.id, what: 'water' }, p.loc);
        this.toast(p, `Полито. Политое растёт вдвое быстрее (${crop.name}: ${bed.stage}/${crop.stages})`);
        this.sendWorld();
        return;
      }
      case 'supplies': {
        if (this.w.flags.gardenTools) return this.toast(p, CAMP_LINES.empty);
        if (this.aggressiveAlive(p.loc) > 0) return this.toast(p, CAMP_LINES.guarded);
        this.w.flags.gardenTools = true;
        // семена каждому герою, в том числе тому, кто сейчас не в игре (его вещи лежат в сохранении)
        for (const s of [0, 1]) {
          const q = this.players.get(s);
          const inv = q ? q.inventory : this.wf.save!.players[s]?.inventory;
          if (!inv) continue;
          for (const [item, n] of Object.entries(CAMP_SEEDS)) inv[item as ItemId] = (inv[item as ItemId] ?? 0) + n!;
          if (q) { this.fx({ type: 'loot', slot: s, text: 'Садовые инструменты и семена' }, q.loc); this.sendMe(q); }
        }
        for (const q of this.players.values()) if (q.loc === p.loc) this.say(q, 'Склад гоблинов', CAMP_LINES.supplies);
        this.questEvent({ type: 'interact', target: 'supplies' });
        this.sendWorld();
        return;
      }
      case 'crypt': {
        const id = o.id as LocId;
        if (id === 'crypt3' && !TEST_MODE && !(this.w.flags.crypt1_read && this.w.flags.crypt2_read)) return this.say(p, 'Склеп', CRYPT_LINES.locked);
        const tm = getMap(id);
        this.moveTo(p, id, tm.arrival.x + (p.slot ? 14 : -14), tm.arrival.y);
        return;
      }
      case 'tomb': {
        if (this.aggressiveAlive(p.loc) > 0) return this.toast(p, CRYPT_LINES.guarded[0]);
        for (const q of this.players.values()) if (q.loc === p.loc) this.say(q, 'Надпись', CRYPT_LINES[p.loc] ?? []);
        const f = `${p.loc}_read`;
        if (!this.w.flags[f]) {
          this.w.flags[f] = true;
          if (this.w.flags.crypt1_read && this.w.flags.crypt2_read) this.toastAll('Где-то на кладбище с грохотом сдвинулась плита склепа рыцаря');
          this.questEvent({ type: 'flag', flag: f });
          this.sendWorld();
        }
        return;
      }
      // ---- храм: совместные загадки ----
      case 'plate': return this.toast(p, TEMPLE_LINES.plates);
      case 'lever': {
        if (p.loc === 'temple3') { // с той стороны решётки: поднять её навсегда
          if (this.w.flags.temple_3) return this.toast(p, 'Решётка уже поднята');
          this.puzzleSolved('temple_3', 'lever', TEMPLE_LINES.leverOther, p.loc);
          return;
        }
        if (this.w.flags.temple_3) return this.toast(p, 'Решётка поднята навсегда, рычаг больше не нужен');
        if (this.soloWorld()) { this.puzzleSolved('temple_3', 'lever', TEMPLE_LINES.leverOther, p.loc); return; }
        p.holding = p.loc; p.holdAt = { x: p.x, y: p.y }; p.moving = false; p.attackTarget = null;
        this.fx({ type: 'puzzle', id: 'lever', what: 'ok' }, p.loc);
        this.toast(p, TEMPLE_LINES.lever);
        this.sendWorld();
        return;
      }
      case 'boulder': {
        if (os.boulder === 'moved') return this.toast(p, TEMPLE_LINES.boulderMoved);
        if (p.cls !== 'knight' && !this.soloWorld()) return this.toast(p, TEMPLE_LINES.boulderHeavy);
        os.boulder = 'moved';
        this.fx({ type: 'puzzle', id: 'boulder', what: 'ok' }, p.loc);
        this.toast(p, TEMPLE_LINES.boulderMoved);
        this.sendWorld();
        return;
      }
      case 'crystal': {
        if (this.w.flags.temple_4) return this.toast(p, 'Кристалл сияет ровным светом');
        if (os.boulder !== 'moved') return this.toast(p, TEMPLE_LINES.crystalBlocked);
        if (p.cls !== 'mage' && !this.soloWorld()) return this.toast(p, TEMPLE_LINES.crystalMagic);
        this.puzzleSolved('temple_4', 'crystal', TEMPLE_LINES.crystalSolved, p.loc);
        return;
      }
      case 'plaque': return this.say(p, 'Зеркальная табличка', [this.runeHint(p)]);
      case 'rune': {
        if (this.w.flags.cata_1) return this.toast(p, 'Руны уже сияют');
        const seq = this.runeSeq();
        const step = Number(os.runeStep ?? 0);
        const idx = Number(o.id.slice(4));
        if (seq[step] !== idx) {
          os.runeStep = '0'; delete os.runeLit; delete os.runeSeq; // новый порядок: перебором не пройти, сверяйте подсказки заново
          this.fx({ type: 'puzzle', id: 'runes', what: 'reset' }, p.loc);
          for (const q of this.players.values()) if (q.loc === p.loc) this.toast(q, TEMPLE_LINES.runesWrong);
          this.sendWorld();
          return;
        }
        os.runeStep = String(step + 1);
        os.runeLit = os.runeLit ? `${os.runeLit},${idx}` : String(idx);
        this.fx({ type: 'puzzle', id: o.id, what: 'ok' }, p.loc);
        if (step + 1 >= RUNE_SEQ_LEN) { this.puzzleSolved('cata_1', 'runes', TEMPLE_LINES.runesSolved, p.loc); return; }
        this.sendWorld();
        return;
      }
      case 'hellForge': {
        if (!this.w.flags.boss_forgeGuardian) return this.toast(p, HELL_FORGE_LINES.locked);
        if (this.w.flags.hellForgeLit) return this.toast(p, HELL_FORGE_LINES.done);
        this.w.flags.hellForgeLit = true;
        this.fx({ type: 'puzzle', id: 'hellForge', what: 'solved' }, p.loc);
        for (const q of this.players.values()) if (q.loc === p.loc) this.say(q, 'Адская кузница', HELL_FORGE_LINES.lit);
        this.questEvent({ type: 'flag', flag: 'hellForgeLit' });
        this.sendWorld();
        return;
      }
      default:
        return;
    }
  }

  /** Кто-то держит рычаг зала решётки (держатель в зале и в игре). */
  private leverHeld() {
    return [...this.players.values()].some(q => q.holding === 'temple2' && q.loc === 'temple2' && q.socket);
  }

  /** В мире один герой (тестовый одиночный режим): загадки на двоих решаются в одиночку. */
  private soloWorld() { return this.wf.meta.members.length < 2; }

  /** Загадка решена: флаг мира открывает дверь зала, всем в зале - сообщение. */
  private puzzleSolved(flag: string, id: string, text: string, loc: LocId) {
    this.w.flags[flag] = true;
    this.touch();
    this.fx({ type: 'puzzle', id, what: 'solved' }, loc);
    for (const q of this.players.values()) if (q.loc === loc) this.toast(q, text);
    this.questEvent({ type: 'flag', flag });
    this.sendWorld();
  }

  private releaseLever(p: PState) {
    if (!p.holding) return;
    const loc = p.holding as LocId;
    p.holding = null; p.holdAt = null;
    if (!this.w.flags.temple_3) this.fx({ type: 'puzzle', id: 'lever', what: 'reset' }, loc);
    this.sendWorld();
  }

  /** Порядок рун мира: три разные руны, выбираются один раз. */
  private runeSeq(): number[] {
    const os = this.w.objState;
    if (!os.runeSeq) {
      const pool = RUNES.map((_, i) => i).sort(() => Math.random() - 0.5);
      os.runeSeq = pool.slice(0, RUNE_SEQ_LEN).join(',');
      this.touch();
    }
    return os.runeSeq.split(',').map(Number);
  }

  /** Зеркальная табличка: каждый видит свою половину подсказки (одному в мире - целиком). */
  private runeHint(p: PState): string {
    const seq = this.runeSeq().map(i => RUNES[i].name);
    if (this.soloWorld()) return `Порядок рун: ${seq.join(', ')}.`;
    if (p.slot === 0) return `В зеркале проступают знаки: первая руна - ${seq[0]}, третья - ${seq[2]}. Вторую видит напарник.`;
    return `В зеркале проступает знак: вторая руна - ${seq[1]}. Первую и третью видит напарник.`;
  }

  /** Две плиты: дверь первого зала открывается, когда на обеих плитах стоят герои (в одиночном мире хватает одной). */
  private tickPlates() {
    if (this.w.flags.temple_2 || !this.w.flags.temple_1) return;
    const here = [...this.players.values()].filter(p => p.loc === 'temple' && p.socket && p.pose !== 'downed');
    if (!here.length) return;
    const [a, b] = PLATES;
    if (!a || !b) return;
    const onA = here.some(p => dist(p.x, p.y, a.x, a.y) < 24), onB = here.some(p => dist(p.x, p.y, b.x, b.y) < 24);
    if (this.soloWorld() ? onA || onB : onA && onB) this.puzzleSolved('temple_2', 'plates', TEMPLE_LINES.platesSolved, 'temple');
  }

  /** Посадить на пустую грядку: нужны садовые инструменты и семя. */
  onPlant(slot: number, bedId: string, crop: CropId) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed' || typeof crop !== 'string' || !Object.hasOwn(CROPS, crop)) return;
    const o = this.objOf(p, String(bedId));
    if (!o || o.kind !== 'garden') return this.toast(p, 'Подойдите к грядке');
    if (!this.w.flags.gardenTools || this.w.garden![o.id]) return;
    const seed = CROPS[crop].seed;
    if (!(p.inventory[seed] ?? 0)) return this.toast(p, `Нет: ${ITEMS[seed].name.toLowerCase()}`);
    this.take(p.inventory, seed, 1);
    this.w.garden![o.id] = { crop, stage: 0, watered: false };
    this.fx({ type: 'garden', id: o.id, what: 'plant', text: CROPS[crop].name }, p.loc);
    this.touch();
    this.sendMe(p);
    this.questEvent({ type: 'interact', target: 'garden' });
    this.sendWorld();
  }

  private harvest(p: PState, bedId: string) {
    const bed = this.w.garden![bedId];
    const crop = CROPS[bed.crop];
    const n = crop.yield[0] + Math.floor(Math.random() * (crop.yield[1] - crop.yield[0] + 1));
    p.inventory[crop.item] = (p.inventory[crop.item] ?? 0) + n;
    p.inventory[crop.seed] = (p.inventory[crop.seed] ?? 0) + 1; // семя на следующую посадку
    delete this.w.garden![bedId];
    this.journal.veggies += n;
    this.fx({ type: 'garden', id: bedId, what: 'harvest', text: `${ITEMS[crop.item].icon} ${crop.name} x${n}` }, p.loc);
    this.touch();
    this.sendMe(p);
    this.sendWorld();
  }

  /** Самая высокая ступень, до которой кузница может улучшить снаряжение сейчас. */
  private forgeTier() {
    let t = 0;
    for (const f of FORGE_TIERS) if (this.w.flags[f.flag]) t = Math.max(t, f.tier);
    return t;
  }

  onUpgrade(slot: number, item: SlotId) {
    const p = this.players.get(slot);
    if (!p || p.loc !== 'village') return;
    const smith = getMap('village').objects.find(o => o.id === 'smith')!;
    if (dist(p.x, p.y, smith.x, smith.y) > 130) return this.toast(p, 'Подойдите к кузнецу');
    const e = p.equipment.find(e => e.slot === item);
    if (!e) return;
    if (e.tier >= this.forgeTier()) return this.toast(p, 'Лучше сейчас не сделать');
    e.tier++;
    this.fx({ type: 'upgrade', slot, item: EQUIPMENT[item].name, tier: e.tier }, p.loc);
    this.touch();
    this.sendMe(p);
  }

  private waterDir(m: ParsedMap, tx: number, ty: number): number {
    const dirs: [number, number, number][] = [[0, 1, 0], [-1, 0, 1], [1, 0, 2], [0, -1, 3]];
    for (const [dx, dy, d] of dirs) if (m.ground[ty + dy]?.[tx + dx] === '~') return d;
    return 2;
  }

  private say(p: PState, who: string, lines: string[]) { p.socket?.emit('dialog', { who, lines }); }

  onTravel(slot: number, loc: LocId) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed' || p.pose === 'sleep') return;
    const m = getMap(p.loc);
    if (!this.nearExit(m, p.x, p.y)) return;
    if (p.loc === 'house') {
      const vm = getMap('village');
      this.moveTo(p, 'village', vm.doorPoint!.x, vm.doorPoint!.y + 8);
      return;
    }
    if (p.loc === 'edge') { // с опушки тропа ведёт только в деревню
      const vm = getMap('village');
      this.moveTo(p, 'village', vm.arrival.x + (p.slot ? 14 : -14), vm.arrival.y);
      return;
    }
    const parent = LOCATIONS[p.loc].parent;
    if (parent) { // из склепа - наверх, к его двери
      const pm = getMap(parent);
      const door = pm.objects.find(o => o.id === p.loc)!;
      const pt = approachPoint(pm, door, door.x, door.y + TILE * 2);
      this.moveTo(p, parent, pt.x, pt.y);
      return;
    }
    if (!WORLD_LOCS.includes(loc) || loc === p.loc || LOCATIONS[loc].parent) return;
    const flag = LOCATIONS[loc].unlockFlag;
    if (flag && !this.w.flags[flag] && !TEST_MODE) return this.toast(p, 'Это место ещё не открыто');
    const tm = getMap(loc);
    this.moveTo(p, loc, tm.arrival.x + (p.slot ? 14 : -14), tm.arrival.y);
  }

  private nearExit(m: ParsedMap, x: number, y: number) {
    for (const [dx, dy] of [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]]) if (isExitPx(m, x + dx, y + dy)) return true;
    return false;
  }

  private moveTo(p: PState, loc: LocId, x: number, y: number) {
    p.loc = loc; p.x = x; p.y = y; p.moving = false; p.pose = 'idle';
    this.releaseLever(p);
    p.attackTarget = null; p.fishing = null; p.sleepReady = false; p.lastPosAt = Date.now(); p.anchor = null; p.reviving = null;
    for (const list of this.monsters.values()) for (const m of list) if (m.target === p.slot) m.target = null;
    p.socket?.emit('enter', { loc, x, y });
    this.questEvent({ type: 'visit', loc });
  }

  onAttack(slot: number, target: string | null) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed' || p.pose === 'sleep') return;
    if (target === null) { p.attackTarget = null; return; }
    const mon = this.findMon(p.loc, target);
    if (!mon || mon.state === 'dead') return;
    const weapon = p.cls === 'knight' ? 'sword' : 'staff';
    if (!this.hasEquipped(p, weapon)) return this.toast(p, p.cls === 'knight' ? 'Нужен меч' : 'Нужен посох');
    p.attackTarget = target;
    if (p.pose === 'sit' || p.pose === 'fish') { p.pose = 'idle'; p.fishing = null; }
  }

  onSkill(slot: number, skill: string, target?: string | number) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed' || p.pose === 'sleep') return;
    const now = Date.now();
    if (skill === 'shieldBash' && p.cls === 'knight') {
      if (!this.hasEquipped(p, 'shield')) return this.toast(p, 'Нужен щит');
      if ((p.cds.shieldBash ?? 0) > now) return;
      const id = typeof target === 'string' ? target : p.attackTarget;
      let mon = id ? this.findMon(p.loc, id) : null;
      if (!mon || mon.state === 'dead' || dist(p.x, p.y, mon.x, mon.y) > ABILITIES.shieldBash.range + mon.def.radius + 10) {
        mon = this.nearestMon(p, ABILITIES.shieldBash.range + 20);
      }
      if (!mon) return this.toast(p, 'Рядом нет врага');
      p.cds.shieldBash = now + ABILITIES.shieldBash.cooldown;
      mon.stunUntil = now + ABILITIES.shieldBash.stunMs;
      if (mon.cast) mon.cast.at += ABILITIES.shieldBash.stunMs; // удар не должен сработать сразу после оглушения
      mon.tauntSlot = slot; mon.tauntUntil = now + ABILITIES.shieldBash.tauntMs;
      this.hitMonster(p, mon, ABILITIES.shieldBash.mult, 'bash');
      if (!p.attackTarget && mon.state !== 'dead') p.attackTarget = mon.id;
      this.sendMe(p);
      return;
    }
    if (skill === 'heal' && p.cls === 'mage') {
      if (!this.hasEquipped(p, 'staff')) return this.toast(p, 'Нужен посох');
      if ((p.cds.heal ?? 0) > now) return;
      let tgt: PState | undefined;
      if (typeof target === 'number') tgt = this.players.get(target);
      if (!tgt) {
        // самый раненый рядом
        let best = 2;
        for (const q of this.players.values()) {
          if (q.loc !== p.loc || q.pose === 'downed' || (q !== p && dist(p.x, p.y, q.x, q.y) > ABILITIES.heal.range)) continue;
          const r = q.hp / this.stats(q).maxHp;
          if (r < best) { best = r; tgt = q; }
        }
      }
      if (!tgt || tgt.loc !== p.loc) return;
      if (tgt.pose === 'downed') return this.toast(p, 'Напарника нужно поднять: подойдите и нажмите на него');
      if (dist(p.x, p.y, tgt.x, tgt.y) > ABILITIES.heal.range) return this.toast(p, 'Слишком далеко');
      const max = this.stats(tgt).maxHp;
      const amount = Math.min(max - tgt.hp, ABILITIES.heal.base + ABILITIES.heal.perLevel * p.level);
      tgt.hp += amount;
      this.touch();
      p.cds.heal = now + ABILITIES.heal.cooldown;
      this.fx({ type: 'heal', target: pid(tgt.slot), amount: Math.round(amount), from: pid(slot) }, p.loc);
      this.sendMe(p);
    }
  }

  /** Быстрая еда: первое, что есть из готовой еды (жареное мясо, потом жареная рыба). */
  onEat(slot: number) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed') return;
    const now = Date.now();
    const food = FOOD_ORDER.find(i => (p.inventory[i] ?? 0) > 0);
    if (!food) return this.toast(p, 'Нет готовой еды');
    if ((p.cds.eat ?? 0) > now) return;
    const max = this.stats(p).maxHp;
    if (p.hp >= max) return this.toast(p, 'Здоровье полное');
    this.take(p.inventory, food, 1);
    p.hp = Math.min(max, p.hp + max * (ITEMS[food].heal ?? 0));
    p.cds.eat = now + MEAT_COOLDOWN;
    this.fx({ type: 'eat', slot }, p.loc);
    this.touch();
    this.sendMe(p);
  }

  onCook(slot: number, n: number, item: ItemId = 'meat_raw') {
    const p = this.players.get(slot);
    if (!p || this.w.objState.campfire !== 'lit') return;
    const fire = getMap('village').objects.find(o => o.id === 'campfire')!;
    if (p.loc !== 'village' || dist(p.x, p.y, fire.x, fire.y) > 110) return this.toast(p, 'Подойдите к костру');
    const out = COOK_RECIPES[item];
    if (!out) return;
    n = Math.min(Math.floor(n), p.inventory[item] ?? 0);
    if (!(n > 0)) return this.toast(p, `Нет: ${ITEMS[item].name.toLowerCase()}`);
    this.take(p.inventory, item, n);
    p.inventory[out] = (p.inventory[out] ?? 0) + n;
    this.journal.cooked += n;
    this.fx({ type: 'cook', slot, n }, p.loc);
    this.touch();
    this.sendMe(p);
    if (!this.w.flags.cooked) {
      this.w.flags.cooked = true;
      this.questEvent({ type: 'flag', flag: 'cooked' });
      this.sendWorld();
    }
  }

  onSit(slot: number) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed' || p.pose === 'sleep') return;
    p.pose = p.pose === 'sit' ? 'idle' : 'sit';
    p.moving = false;
    p.anchor = p.pose === 'sit' ? { x: p.x, y: p.y } : null;
  }

  /** Передать еду или вещи напарнику, стоящему рядом. Снаряжение не передаётся. */
  onGive(slot: number, item: ItemId, n: number) {
    const p = this.players.get(slot);
    const t = [...this.players.values()].find(q => q !== p);
    if (!p || !t || !(item in ITEMS) || p.pose === 'downed') return;
    if (!t.socket || t.loc !== p.loc || dist(p.x, p.y, t.x, t.y) > 160) return this.toast(p, 'Подойдите к напарнику');
    n = Math.min(Math.floor(n), p.inventory[item] ?? 0);
    if (!(n > 0)) return;
    this.take(p.inventory, item, n);
    t.inventory[item] = (t.inventory[item] ?? 0) + n;
    this.fx({ type: 'give', from: slot, to: t.slot, text: `${ITEMS[item].icon} ${ITEMS[item].name} x${n}` }, p.loc);
    this.touch();
    this.sendMe(p); this.sendMe(t);
  }

  onChest(slot: number, item: ItemId, n: number, dir: 'put' | 'take') {
    const p = this.players.get(slot);
    if (!p || !(item in ITEMS) || p.loc !== 'house') return;
    const chest = getMap('house').objects.find(o => o.id === 'sharedChest')!;
    if (dist(p.x, p.y, chest.x, chest.y) > 110) return;
    const from = dir === 'put' ? p.inventory : this.w.sharedChest;
    const to = dir === 'put' ? this.w.sharedChest : p.inventory;
    n = Math.min(Math.floor(n), from[item] ?? 0);
    if (!(n > 0)) return;
    this.take(from, item, n);
    to[item] = (to[item] ?? 0) + n;
    this.touch();
    this.sendMe(p);
    for (const q of this.players.values()) if (q.loc === 'house') q.socket?.emit('chest', this.w.sharedChest);
  }

  onEquip(slot: number, s: SlotId) {
    const p = this.players.get(slot);
    if (!p) return;
    const e = p.equipment.find(e => e.slot === s);
    if (!e) return;
    e.equipped = !e.equipped;
    this.touch();
    const max = this.stats(p).maxHp;
    p.hp = Math.min(p.hp, max);
    if (!this.hasEquipped(p, p.cls === 'knight' ? 'sword' : 'staff')) p.attackTarget = null;
    this.sendMe(p);
  }

  onWake(slot: number) {
    const p = this.players.get(slot);
    if (!p || p.pose !== 'sleep') return;
    p.pose = 'idle'; p.sleepReady = false;
    const m = getMap(p.loc);
    const bed = m.objects.find(o => o.kind === 'bed' && o.slot === slot);
    if (bed) { const pt = approachPoint(m, bed, bed.x + TILE, bed.y); p.x = pt.x; p.y = pt.y; }
    p.socket?.emit('correct', { x: p.x, y: p.y });
    for (const q of this.players.values()) if (q !== p) q.socket?.emit('partnerSleep', false);
  }

  onRevive(slot: number, target: number) {
    const p = this.players.get(slot);
    const t = this.players.get(target);
    if (!p || !t || p === t || p.pose === 'downed' || t.pose !== 'downed' || p.loc !== t.loc) return;
    if (dist(p.x, p.y, t.x, t.y) > 70 || p.reviving) return;
    const ms = reviveDelay(t.revived);
    if (!ms) { this.finishRevive(p, t); return; }
    p.reviving = { target, at: Date.now() + ms };
    p.attackTarget = null;
    this.fx({ type: 'reviveStart', slot: target, by: slot, ms }, p.loc);
  }

  private finishRevive(p: PState, t: PState) {
    p.reviving = null;
    t.revived++;
    t.pose = 'idle';
    t.hp = Math.max(1, this.stats(t).maxHp * REVIVE_HP_PCT);
    this.fx({ type: 'revive', slot: t.slot }, p.loc);
    this.touch();
  }

  private cancelRevive(p: PState) {
    if (!p.reviving) return;
    this.fx({ type: 'reviveCancel', slot: p.reviving.target }, p.loc);
    p.reviving = null;
  }

  onGoHome(slot: number) {
    const p = this.players.get(slot);
    if (p && p.pose === 'downed') this.knockHome(p);
  }

  onFish(slot: number, action: 'cast' | 'stop') {
    const p = this.players.get(slot);
    if (!p || !p.fishing) return;
    const f = p.fishing;
    const now = Date.now();
    if (action === 'stop') { p.fishing = null; p.pose = 'idle'; return; }
    if (action === 'cast' && f.phase === 'idle') {
      f.phase = 'wait'; f.biteAt = now + rand(FISH_BITE_MIN, FISH_BITE_MAX);
      return;
    }
  }

  /** Заброс закончился: рыба ловится сама, 50 на 50; опыт за каждый заброс одинаковый, с рыбой или без. */
  private finishCast(p: PState) {
    p.fishing!.phase = 'idle';
    this.touch();
    if (Math.random() < FISH_CATCH_CHANCE) {
      const total = FISH_TABLE.reduce((a, b) => a + b.weight, 0);
      let r = Math.random() * total;
      let fish = FISH_TABLE[0];
      for (const e of FISH_TABLE) { if ((r -= e.weight) < 0) { fish = e; break; } }
      p.inventory[fish.item] = (p.inventory[fish.item] ?? 0) + 1;
      this.journal.fish++;
      this.fx({ type: 'catch', slot: p.slot, item: fish.item, name: ITEMS[fish.item].name }, p.loc);
    } else this.fx({ type: 'miss', slot: p.slot }, p.loc);
    this.grantXp(p, FISH_XP);
    this.sendMe(p);
  }

  onChat(slot: number, text: string) {
    const p = this.players.get(slot);
    const t = String(text ?? '').trim().slice(0, 300);
    if (!p || !t) return;
    const msg = { slot, name: p.name, text: t, at: Date.now() };
    this.wf.meta.chat.push(msg);
    if (this.wf.meta.chat.length > 200) this.wf.meta.chat.splice(0, this.wf.meta.chat.length - 200);
    writeWorld(this.wf); // чат хранится независимо от сна, сейв мира не трогаем
    this.io.to(this.room).emit('chat', msg);
  }

  onRtc(slot: number, data: unknown) {
    for (const q of this.players.values()) if (q.slot !== slot) q.socket?.emit('rtc', data);
  }

  // ---------------- режим разработчика (DEV_MODE=1) ----------------

  onDev(slot: number, d: { cmd: string; arg?: string | number }) {
    if (!DEV_MODE) return;
    const p = this.players.get(slot);
    if (!p) return;
    const arg = d?.arg;
    const num = Number(arg);
    const done = (t: string) => { this.toast(p, `[dev] ${t}`); this.touch(); this.sendMe(p); this.sendWorld(); };
    switch (d?.cmd) {
      case 'tp': {
        const loc = String(arg) as LocId;
        if (!(loc in LOCATIONS)) return this.toast(p, '[dev] нет такой локации');
        const m = getMap(loc);
        const pt = loc === 'house' ? m.doorPoint! : loc === 'edge' ? m.start! : m.arrival;
        this.moveTo(p, loc, pt.x, pt.y);
        return done(`телепорт: ${LOCATIONS[loc].name}`);
      }
      case 'level':
        p.level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(num) || 1)); p.xp = 0; p.hp = this.stats(p).maxHp;
        return done(`уровень ${p.level}`);
      case 'xp': this.grantXp(p, Math.max(0, Math.floor(num) || 0)); return done(`+${num} опыта`);
      case 'heal': p.hp = this.stats(p).maxHp; if (p.pose === 'downed') p.pose = 'idle'; return done('здоровье полное');
      case 'gear': {
        const tier = Math.max(0, Math.min(TIER_MULT.length - 1, Math.floor(num) || 0));
        p.equipment = CLASS_SLOTS[p.cls].map(s => ({ slot: s, tier, equipped: true }));
        return done(`снаряжение, ступень ${tier}`);
      }
      case 'spawn': {
        const [kindS, off] = String(arg).split('@'); // волк или волк@230,0 - смещение от героя
        const kind = kindS as MonsterKind;
        if (!(kind in MONSTERS)) return this.toast(p, '[dev] нет такого монстра');
        const m = getMap(p.loc);
        let x = p.x + 80, y = p.y;
        if (off) { const [dx, dy] = off.split(',').map(Number); x = p.x + (dx || 0); y = p.y + (dy || 0); }
        else if (circleBlocked(m, x, y, 10)) { x = p.x; y = p.y + 60; }
        const mon = this.makeMon(kind, p.loc, x, y);
        if (!this.monsters.has(p.loc)) this.monsters.set(p.loc, []);
        this.monsters.get(p.loc)!.push(mon);
        return done(`монстр ${MONSTERS[kind].name}`);
      }
      case 'killAll':
        for (const mon of [...this.monsters.get(p.loc) ?? []]) if (mon.state !== 'dead') this.killMonster(mon, p);
        return done('все монстры локации побеждены');
      case 'questStep':
        if (!this.w.quest) return this.toast(p, '[dev] активного задания нет');
        this.advance();
        return done('шаг задания выполнен');
      case 'flag': {
        const [name, val] = String(arg ?? '').split('=');
        if (!name) return;
        if (val === '0') delete this.w.flags[name]; else this.w.flags[name] = true;
        this.checkAutoStep();
        return done(`флаг ${name}=${val === '0' ? 0 : 1}`);
      }
      case 'unlockAll':
        for (const l of Object.values(LOCATIONS)) if (l.unlockFlag) this.w.flags[l.unlockFlag] = true;
        this.w.flags.unlock_cave = true; this.w.flags.unlock_camp = true; this.w.flags.unlock_temple = true; this.w.flags.unlock_catacombs = true;
        return done('все территории открыты');
      case 'village': {
        const st = String(arg);
        if (st === 'ruined') { delete this.w.objState.house; delete this.w.objState.gate; delete this.w.flags.smithFreed; }
        if (st === 'restored' || st === 'smith') { this.w.objState.house = 'repaired'; this.w.objState.gate = 'repaired'; this.w.objState.campfire = 'lit'; }
        if (st === 'restored') delete this.w.flags.smithFreed;
        if (st === 'smith') { this.w.flags.smithFreed = true; this.w.flags.forge = true; }
        return done(`деревня: ${st}`);
      }
      case 'newDay': this.endDay(); return done('новый день');
      case 'resetWorld': {
        const fresh = initialSave([0, 1].map(s => this.wf.save!.players[s]).filter(Boolean) as never);
        this.w = { ...fresh, players: [] };
        this.wf.save!.players = fresh.players;
        for (const q of this.players.values()) {
          Object.assign(q, fresh.players.find(f => f.slot === q.slot));
          q.pose = 'idle'; this.placeAtHome(q); this.moveTo(q, q.loc, q.x, q.y); this.sendMe(q);
        }
        for (const loc of WORLD_LOCS) this.respawn(loc, true);
        return done('мир сброшен к началу');
      }
      case 'save': this.save(); return done('сохранено');
      case 'puzzleReset': // загадки храма заново
        for (const f of ['temple_2', 'temple_3', 'temple_4', 'cata_1']) delete this.w.flags[f];
        for (const k of ['runeSeq', 'runeStep', 'runeLit', 'boulder', 'leverHeld']) delete this.w.objState[k];
        for (const q of this.players.values()) { q.holding = null; q.holdAt = null; }
        return done('загадки храма сброшены');
      case 'down':
        p.hp = 0; p.pose = 'downed'; p.downedAt = Date.now(); p.attackTarget = null; p.moving = false;
        return done('без сознания');
      case 'item': {
        const [id, cnt] = String(arg ?? '').split('=');
        if (!(id in ITEMS)) return this.toast(p, '[dev] нет такого предмета');
        p.inventory[id as ItemId] = (p.inventory[id as ItemId] ?? 0) + (Number(cnt) || 1);
        return done(`выдано: ${ITEMS[id as ItemId].name}`);
      }
      default: this.toast(p, `[dev] неизвестная команда ${d?.cmd}`);
    }
  }

  // ---------------- сон и сохранение ----------------

  private checkSleep() {
    const active = [...this.players.values()].filter(p => p.socket);
    if (!active.length) return;
    if (active.every(p => p.sleepReady)) { this.endDay(); return; }
    const anyReady = active.some(p => p.sleepReady);
    for (const p of active) if (!p.sleepReady) p.socket!.emit('partnerSleep', anyReady);
  }

  private endDay() {
    this.w.day++;
    // огород: за ночь +1 стадия, политое +2; не погибает, сколько бы дней ни прошло
    for (const bed of Object.values(this.w.garden!)) {
      bed.stage = Math.min(CROPS[bed.crop].stages, bed.stage + (bed.watered ? 2 : 1));
      bed.watered = false;
    }
    for (const loc of WORLD_LOCS) this.respawn(loc, false);
    this.questEvent({ type: 'sleep' });
    for (const p of this.players.values()) {
      p.hp = this.stats(p).maxHp;
      p.sleepReady = false; p.pose = 'idle'; p.attackTarget = null; p.fishing = null; p.cds = {};
      p.revived = 0; p.reviving = null; p.anchor = null;
      this.placeAtHome(p);
    }
    this.save();
    for (const p of this.players.values()) {
      p.socket?.emit('dayEnd', { day: this.w.day, loc: p.loc, x: p.x, y: p.y });
      this.sendMe(p);
    }
    this.sendWorld();
  }

  /** Сохранение всего мира одним атомарным файлом: и по сну, и автоматически (раз в AUTOSAVE_MS при изменениях). */
  save() {
    const players = [0, 1].map(s => {
      const p = this.players.get(s);
      if (!p) return this.wf.save!.players[s];
      const { slot, name, cls, gender, level, xp, maxHp, inventory, equipment } = p;
      const hp = p.pose === 'downed' ? Math.max(1, this.stats(p).maxHp * KO_HOME_HP_PCT) : p.hp;
      return structuredClone({ slot, name, cls, gender, level, xp, hp: Math.round(hp), ...(maxHp ? { maxHp } : {}), inventory, equipment });
    }); // индекс = слот: у одиночного мира на месте второго героя пусто, сдвигать нельзя
    const mobs: WorldSave['mobs'] = {};
    for (const [loc, list] of this.monsters) {
      if (LOCATIONS[loc].respawn === 'none') continue;
      mobs[loc] = list.filter(m => m.state !== 'dead' && !m.summoned).map(m => ({ k: m.kind, x: Math.round(m.homeX), y: Math.round(m.homeY) }));
    }
    const save: WorldSave = { ...structuredClone(this.w), version: SAVE_VERSION, mobs, players, savedAt: Date.now() };
    this.wf.save = save;
    writeWorld(this.wf); // бросит при сбое диска: dirty остаётся, автосохранение повторит
    this.dirty = false;
  }

  // ---------------- задания ----------------

  private currentStep(): StepDef | null {
    const q = this.w.quest;
    if (!q) return null;
    return QUESTS.find(d => d.id === q.id)?.steps[q.step] ?? null;
  }

  private questAtLeast(id: string, step: number) {
    return this.w.questsDone.includes(id) || (this.w.quest?.id === id && this.w.quest.step >= step);
  }

  private countTag(tag: string) {
    let n = 0;
    for (const loc of Object.keys(LOCATIONS) as LocId[]) n += getMap(loc).objects.filter(o => o.tag === tag).length;
    return n;
  }

  private questEvent(ev: { type: string; target?: string; tag?: string; loc?: LocId; flag?: string }) {
    const st = this.currentStep();
    if (!st || st.type !== ev.type) return;
    let done = false;
    switch (st.type) {
      case 'interact': done = st.target === ev.target; break;
      case 'collect':
        if (st.tag === ev.tag) { this.w.quest!.counter++; done = this.w.quest!.counter >= this.countTag(st.tag); }
        break;
      case 'chest': done = true; break;
      case 'visit': done = st.loc === ev.loc || (!!ev.loc && chainOf(ev.loc)?.chain === st.loc); break;
      case 'clear': done = st.loc === ev.loc; break;
      case 'flag': done = st.flag === ev.flag; break;
      case 'sleep': done = true; break;
    }
    if (done) this.advance();
    else this.sendWorld();
  }

  private advance() {
    const q = this.w.quest!;
    const def = QUESTS.find(d => d.id === q.id)!;
    const st = def.steps[q.step];
    if (st.type === 'clear') {
      const ff = LOCATIONS[st.loc].freedFlag;
      if (ff) this.w.flags[ff] = true;
    }
    q.step++; q.counter = 0;
    this.touch();
    if (q.step >= def.steps.length) {
      for (const f of def.onComplete.setFlags) this.w.flags[f] = true;
      this.w.questsDone.push(def.id);
      this.w.quest = def.onComplete.next ? { id: def.onComplete.next, step: 0, counter: 0 } : null;
      for (const p of this.players.values()) this.grantXp(p, def.rewardXp);
      this.io.to(this.room).emit('questDone', { title: def.title, message: def.onComplete.message, xp: def.rewardXp });
    }
    this.checkAutoStep();
    this.sendWorld();
  }

  /** Шаг, условие которого уже выполнено, закрывается сразу. */
  private checkAutoStep() {
    const st = this.currentStep();
    if (!st) return;
    let ok = false;
    if (st.type === 'flag') ok = !!this.w.flags[st.flag];
    if (st.type === 'visit') ok = [...this.players.values()].some(p => p.loc === st.loc || chainOf(p.loc)?.chain === st.loc);
    if (st.type === 'clear') ok = (this.monsters.get(st.loc)?.length ?? 0) > 0 && this.aggressiveAlive(st.loc) === 0;
    if (st.type === 'chest') ok = this.w.objState.chestKnight === 'opened' || this.w.objState.chestMage === 'opened';
    if (ok) this.advance();
  }

  // ---------------- монстры ----------------

  private aggressiveAlive(loc: LocId) {
    return (this.monsters.get(loc) ?? []).filter(m => m.def.aggressive && m.state !== 'dead').length;
  }

  private makeMon(kind: MonsterKind, loc: LocId, x: number, y: number, summoned = false): Mon {
    const md = MONSTERS[kind];
    return {
      id: `m${++this.monSeq}`, kind, def: md, loc, x, y, homeX: x, homeY: y, hp: md.hp, state: 'idle',
      target: null, threat: [0, 0], tauntSlot: -1, tauntUntil: 0, stunUntil: 0, nextAttack: 0,
      wanderAt: Date.now() + rand(500, 4000), goal: null, path: [], pathAt: 0, fleeUntil: 0, tiredUntil: 0,
      dir: Math.floor(Math.random() * 4), moving: false,
      summoned, cast: null, engagedAt: 0, nextSlam: 0, nextAoe: 0, nextSummon: 0, enraged: false,
      shieldUntil: 0, nextShield: 0,
    };
  }

  /** Монстр может появиться: условие по флагу выполнено, босс ещё не побеждён. */
  private spawnAllowed(kind: MonsterKind, needFlag?: string) {
    if (needFlag && !this.w.flags[needFlag]) return false;
    const b = MONSTERS[kind].boss;
    return !(b && this.w.flags[b.flag]);
  }

  /** Монстры из сохранения (живые на момент записи): перезаход в игру их не обновляет, только сон. */
  private restoreMobs(loc: LocId, saved: { k: MonsterKind; x: number; y: number }[]) {
    this.monsters.set(loc, saved.filter(s => s.k in MONSTERS && this.spawnAllowed(s.k)).map(s => this.makeMon(s.k, loc, s.x, s.y)));
  }

  private respawn(loc: LocId, initial: boolean) {
    const def = LOCATIONS[loc];
    if (def.respawn === 'none') return;
    if (def.respawn === 'untilFreed' && def.freedFlag && this.w.flags[def.freedFlag]) { this.monsters.set(loc, []); return; }
    if (!initial && def.respawn !== 'daily' && def.respawn !== 'untilFreed') return;
    const m = getMap(loc);
    const list: Mon[] = [];
    const players = [...this.players.values()].filter(p => p.loc === loc);
    // босс первым: его зона - одна клетка, и обычный моб рядом не должен её занять
    const spawns = [...def.spawns].sort((a, b) => Number(!!MONSTERS[b.kind].boss) - Number(!!MONSTERS[a.kind].boss));
    for (const sp of spawns) {
      if (!this.spawnAllowed(sp.kind, sp.needFlag)) continue;
      for (let i = 0; i < sp.count; i++) {
        const big = sp.zone.w * sp.zone.h > 400;
        for (let a = 0; a < (big ? 800 : 300); a++) {
          const tx = sp.zone.x + Math.floor(Math.random() * sp.zone.w);
          const ty = sp.zone.y + Math.floor(Math.random() * sp.zone.h);
          if (!SPAWNABLE.has(m.ground[ty]?.[tx]) || m.blocked[ty][tx] || m.exits[ty][tx]) continue;
          if (m.objects.some(o => o.tx === tx && o.ty === ty)) continue;
          const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
          if (dist(x, y, m.arrival.x, m.arrival.y) < 7 * TILE) continue;
          if (list.some(o => dist(o.x, o.y, x, y) < TILE * 1.5)) continue;
          if (players.some(p => dist(p.x, p.y, x, y) < TILE * 4)) continue;
          // хотя бы один свободный сосед, чтобы не застрять
          if (m.blocked[ty][tx + 1] && m.blocked[ty][tx - 1] && m.blocked[ty + 1]?.[tx] && m.blocked[ty - 1]?.[tx]) continue;
          list.push(this.makeMon(sp.kind, loc, x, y));
          break;
        }
      }
    }
    this.monsters.set(loc, list);
  }

  private findMon(loc: LocId, id: string) {
    return this.monsters.get(loc)?.find(m => m.id === id) ?? null;
  }

  private nearestMon(p: PState, range: number) {
    let best: Mon | null = null, bd = range;
    for (const m of this.monsters.get(p.loc) ?? []) {
      if (m.state === 'dead') continue;
      const d = dist(p.x, p.y, m.x, m.y) - m.def.radius;
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  private damage(atk: number, mult: number, def: number) {
    return Math.max(1, Math.round(atk * mult * rand(0.85, 1.15) - def * 0.5));
  }

  private hitMonster(p: PState, mon: Mon, mult: number, kind: 'melee' | 'fireball' | 'bash') {
    const fire = kind === 'fireball';
    const r = mon.def.resist;
    if (r) mult *= (fire ? r.fire : r.melee) ?? 1; // скелеты плохо горят, призраков плохо берёт оружие
    if (mon.shieldUntil > Date.now()) { // паутинный щит: огонь сжигает, оружие вязнет
      if (fire) { mon.shieldUntil = 0; this.fx({ type: 'shield', target: mon.id, on: false }, mon.loc); }
      else mult *= mon.def.boss?.shield?.melee ?? 1;
    }
    const dmg = this.damage(this.stats(p).atk, mult, mon.def.def);
    mon.hp -= dmg;
    mon.threat[p.slot] += dmg * (p.cls === 'knight' ? 2 : 1);
    this.fx({ type: 'hit', target: mon.id, amount: dmg, from: pid(p.slot), kind }, p.loc);
    if (mon.hp <= 0) { this.killMonster(mon, p); return; }
    if (mon.def.aggressive) {
      if (mon.state !== 'chase') { mon.state = 'chase'; mon.path = []; this.alertPack(mon, p.slot); }
    } else {
      mon.state = 'flee'; mon.fleeUntil = Date.now() + 2600;
    }
  }

  /** Стая: на героя идут все такие же звери рядом. */
  private alertPack(mon: Mon, slot: number) {
    if (!mon.def.pack) return;
    for (const o of this.monsters.get(mon.loc) ?? []) {
      if (o === mon || !o.def.pack || o.state !== 'idle' || dist(o.x, o.y, mon.x, mon.y) > 260) continue;
      o.state = 'chase'; o.target = slot; o.threat[slot] += 1; o.path = [];
    }
  }

  private killMonster(mon: Mon, killer: PState) {
    mon.state = 'dead'; mon.hp = 0; mon.moving = false; mon.cast = null; mon.shieldUntil = 0;
    this.fx({ type: 'kill', target: mon.id }, mon.loc);
    this.journal.kills++;
    this.touch();
    const boss = mon.def.boss;
    if (boss && !this.w.flags[boss.flag]) {
      this.w.flags[boss.flag] = true;
      this.journal.bosses++;
      for (const s of this.monsters.get(mon.loc) ?? []) if (s.summoned && s.state !== 'dead') { s.state = 'dead'; s.hp = 0; this.fx({ type: 'kill', target: s.id }, mon.loc); }
      if (boss.trophy && !this.w.trophies!.includes(boss.trophy)) {
        this.w.trophies!.push(boss.trophy);
        this.fx({ type: 'trophy', id: boss.trophy });
        this.toastAll(`Трофей «${TROPHIES[boss.trophy].name}» отправлен домой`);
      }
      if (boss.unlocks && !this.w.flags[boss.unlocks]) {
        this.w.flags[boss.unlocks] = true;
        const node = WORLD_MAP.find(n => n.unlockFlag === boss.unlocks);
        if (node) this.toastAll(`На карте мира появилось новое место: ${node.name}`);
      }
      this.questEvent({ type: 'flag', flag: boss.flag });
    }
    for (const p of this.players.values()) {
      if (p.attackTarget === mon.id) p.attackTarget = null;
      if (p.loc !== mon.loc || !p.socket) continue;
      const amount = Math.round(mon.def.xp * xpLevelFactor(mon.def.level - p.level));
      if (amount > 0) this.grantXp(p, amount);
      else this.toast(p, `${mon.def.name} слишком слаб для вас: опыта нет`);
    }
    if (mon.def.meat > 0) {
      killer.inventory.meat_raw = (killer.inventory.meat_raw ?? 0) + mon.def.meat;
      this.fx({ type: 'loot', slot: killer.slot, text: `${ITEMS.meat_raw.name} x${mon.def.meat}` }, killer.loc);
      this.sendMe(killer);
    }
    if (mon.def.aggressive && this.aggressiveAlive(mon.loc) === 0) {
      this.questEvent({ type: 'clear', loc: mon.loc });
    }
    this.checkFloorCleared(mon.loc);
    this.sendWorld();
  }

  /** Этаж пещеры или участок лагеря пройден: с боссом - босс побеждён, иначе не осталось врагов. Открывает следующий. */
  private checkFloorCleared(loc: LocId) {
    const ch = chainOf(loc);
    if (!ch?.nextFlag || this.w.flags[ch.nextFlag] || ch.chain === 'temple') return; // в храме двери открывают загадки
    const bossKind = LOCATIONS[loc].spawns.find(s => MONSTERS[s.kind].boss)?.kind;
    const done = bossKind ? !!this.w.flags[MONSTERS[bossKind].boss!.flag] : this.aggressiveAlive(loc) === 0;
    if (!done) return;
    this.w.flags[ch.nextFlag] = true;
    this.touch();
    const text = ch.chain === 'cave' ? `Путь вниз свободен: открыт этаж ${ch.n + 1}`
      : ch.chain === 'catacombs' ? `Путь свободен: открыта секция катакомб ${ch.n + 1}` : 'Охрана разбита: ворота в следующий участок лагеря открыты';
    for (const p of this.players.values()) if (p.loc === loc) this.toast(p, text);
    this.questEvent({ type: 'flag', flag: ch.nextFlag });
  }

  private grantXp(p: PState, amount: number) {
    if (p.level >= MAX_LEVEL) { p.xp = 0; return; }
    p.xp += amount;
    this.touch();
    this.fx({ type: 'xp', slot: p.slot, amount }, p.loc);
    while (p.level < MAX_LEVEL && p.xp >= xpToNext(p.level)) {
      p.xp -= xpToNext(p.level);
      p.level++;
      p.hp = this.stats(p).maxHp;
      this.fx({ type: 'levelup', slot: p.slot, level: p.level });
    }
    if (p.level >= MAX_LEVEL) p.xp = 0;
    this.sendMe(p);
  }

  private hitPlayer(mon: Mon, p: PState, mult = 1) {
    const st = this.stats(p);
    const dmg = this.damage(mon.def.atk, mult, st.def);
    p.hp -= dmg;
    this.touch();
    this.cancelRevive(p); // удар сбивает подъём напарника
    this.fx({ type: 'hit', target: pid(p.slot), amount: dmg, from: mon.id, kind: 'monster' }, p.loc);
    if (p.pose === 'sit' || p.pose === 'fish') { p.pose = 'idle'; p.fishing = null; }
    if (mon.def.slow) { // паутина: герой медленнее на несколько секунд
      p.slowUntil = Date.now() + mon.def.slow.ms; p.slowMult = mon.def.slow.mult;
      this.fx({ type: 'slowed', slot: p.slot, ms: mon.def.slow.ms }, p.loc);
      this.sendMe(p);
    }
    if (p.hp <= 0) {
      p.hp = 0; p.pose = 'downed'; p.downedAt = Date.now(); p.attackTarget = null; p.moving = false; p.anchor = null;
      this.releaseLever(p);
      this.toastAll(`${p.name} без сознания!`);
      p.socket?.emit('tutorial', 'downed');
    }
  }

  private knockHome(p: PState) {
    p.pose = 'idle';
    for (const q of this.players.values()) if (q.reviving?.target === p.slot) this.cancelRevive(q);
    p.hp = Math.max(1, this.stats(p).maxHp * KO_HOME_HP_PCT);
    this.placeAtHome(p);
    this.moveTo(p, p.loc, p.x, p.y);
    this.toast(p, 'Вы очнулись дома');
  }

  private validTarget(m: Mon, slot: number) {
    const p = this.players.get(slot);
    return !!p && !!p.socket && p.loc === m.loc && p.pose !== 'downed' && p.pose !== 'sleep';
  }

  private moveMon(mon: Mon, m: ParsedMap, tx: number, ty: number, speed: number, dt: number, now: number): boolean {
    const d = dist(mon.x, mon.y, tx, ty);
    if (d < 3) { mon.moving = false; return true; }
    let gx = tx, gy = ty;
    if (!lineClear(m, mon.x, mon.y, tx, ty, mon.def.radius * 0.7)) {
      if (now - mon.pathAt > 700 || !mon.path.length) {
        mon.path = findPath(m, mon.x, mon.y, tx, ty, 1500) ?? [];
        mon.pathAt = now;
      }
      while (mon.path.length && dist(mon.x, mon.y, mon.path[0].x, mon.path[0].y) < 4) mon.path.shift();
      if (mon.path.length) { gx = mon.path[0].x; gy = mon.path[0].y; }
    } else mon.path = [];
    const dx = gx - mon.x, dy = gy - mon.y, dd = Math.hypot(dx, dy) || 1;
    const step = Math.min(speed * dt, dd);
    const np = moveWithCollision(m, mon.x, mon.y, (dx / dd) * step, (dy / dd) * step, mon.def.radius * 0.7);
    const movedBy = dist(np.x, np.y, mon.x, mon.y);
    mon.x = np.x; mon.y = np.y;
    mon.moving = movedBy > 0.1;
    mon.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
    return false;
  }

  private tickMonsters(loc: LocId, dt: number, now: number) {
    const list = this.monsters.get(loc);
    if (!list?.length) return;
    const here = [...this.players.values()].filter(p => p.loc === loc && p.socket);
    if (!here.length) { // без игроков локация заморожена; незавершённый бой с боссом сбрасывается
      for (const mon of list) if (mon.def.boss && mon.state !== 'dead' && mon.state !== 'idle') this.resetMon(mon);
      return;
    }
    const m = getMap(loc);
    for (const mon of list) {
      if (mon.state === 'dead') continue;
      if (mon.stunUntil > now) { mon.moving = false; continue; }
      const def = mon.def;
      if (!def.aggressive) { this.tickDeer(mon, m, here, dt, now); continue; }
      if (mon.state === 'idle') {
        let best: PState | null = null, bd = def.aggroRange;
        for (const p of here) {
          if (!this.validTarget(mon, p.slot)) continue;
          const d = dist(p.x, p.y, mon.x, mon.y);
          if (d < bd) { bd = d; best = p; }
        }
        if (best) { mon.state = 'chase'; mon.target = best.slot; mon.threat[best.slot] += 1; mon.path = []; this.alertPack(mon, best.slot); }
        else this.wander(mon, m, dt, now);
        continue;
      }
      if (mon.state === 'return') {
        if (this.moveMon(mon, m, mon.homeX, mon.homeY, def.speed * 1.3, dt, now) || dist(mon.x, mon.y, mon.homeX, mon.homeY) < 6) {
          this.resetMon(mon);
        }
        continue;
      }
      if (mon.state === 'chase') {
        // выбор цели: провокация щитом, затем угроза
        let t: number | null = null;
        if (mon.tauntUntil > now && this.validTarget(mon, mon.tauntSlot)) t = mon.tauntSlot;
        else {
          let bt = -1;
          for (const s of [0, 1]) if (this.validTarget(mon, s) && mon.threat[s] > bt) { bt = mon.threat[s]; t = s; }
        }
        if (t === null || (dist(mon.x, mon.y, mon.homeX, mon.homeY) > def.leash && !mon.summoned)) {
          mon.state = 'return'; mon.target = null; mon.path = []; mon.cast = null; continue;
        }
        mon.target = t;
        const p = this.players.get(t)!;
        if (def.boss && this.tickBoss(mon, def, p, m, now)) continue;
        const speed = def.speed * (mon.enraged ? def.boss?.enrage?.speed ?? 1 : 1);
        const cd = def.attackCd * (mon.enraged ? def.boss?.enrage?.cd ?? 1 : 1);
        const d = dist(mon.x, mon.y, p.x, p.y);
        // дальняя атака только при прямой видимости, сквозь стены не бьют
        const canHit = d <= def.attackRange + 8 && (!def.ranged || lineClear(m, mon.x, mon.y, p.x, p.y, 3));
        if (canHit) {
          mon.moving = false;
          mon.dir = Math.abs(p.x - mon.x) > Math.abs(p.y - mon.y) ? (p.x < mon.x ? 1 : 2) : (p.y < mon.y ? 3 : 0);
          if (now >= mon.nextAttack) {
            mon.nextAttack = now + cd;
            if (def.ranged) this.fx({ type: 'proj', from: mon.id, target: pid(p.slot), kind: 'arrow' }, loc);
            this.hitPlayer(mon, p);
          }
        } else {
          this.moveMon(mon, m, p.x, p.y, speed, dt, now);
        }
      }
    }
    // лёгкое расталкивание, чтобы монстры не слипались
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.state === 'dead' || b.state === 'dead') continue;
      const d = dist(a.x, a.y, b.x, b.y), min = a.def.radius + b.def.radius;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2, nx = (a.x - b.x) / d, ny = (a.y - b.y) / d;
        const pa = moveWithCollision(m, a.x, a.y, nx * push, ny * push, a.def.radius * 0.7);
        const pb = moveWithCollision(m, b.x, b.y, -nx * push, -ny * push, b.def.radius * 0.7);
        a.x = pa.x; a.y = pa.y; b.x = pb.x; b.y = pb.y;
      }
    }
  }

  /** Монстр вернулся домой или бой сброшен: полное здоровье, у босса заново все таймеры, призванные уходят. */
  private resetMon(mon: Mon) {
    mon.state = 'idle'; mon.hp = mon.def.hp; mon.threat = [0, 0]; mon.target = null; mon.cast = null;
    mon.engagedAt = 0; mon.enraged = false; mon.path = []; mon.moving = false; mon.shieldUntil = 0;
    if (mon.def.boss) {
      mon.x = mon.homeX; mon.y = mon.homeY;
      const list = this.monsters.get(mon.loc) ?? [];
      for (let i = list.length - 1; i >= 0; i--) if (list[i].summoned) list.splice(i, 1); // на месте: цикл тика идёт по этому же массиву
    }
  }

  /**
   * Механики босса. true - босс в этот тик занят (готовит удар), обычную атаку не делает.
   * Все опасные удары объявляются кругом заранее, от них можно отойти; сквозь стены не бьют.
   */
  private tickBoss(mon: Mon, def: MonsterDef, target: PState, m: ParsedMap, now: number): boolean {
    const b = def.boss!;
    if (!mon.engagedAt) {
      mon.engagedAt = now;
      if (b.slam) mon.nextSlam = now + b.slam.every * 0.6;
      if (b.aoe) mon.nextAoe = now + b.aoe.every * 0.8;
      if (b.summon) mon.nextSummon = now + b.summon.every * 0.5;
      if (b.shield) mon.nextShield = now + b.shield.every * 0.5;
    }
    if (mon.cast) {
      mon.moving = false;
      if (now < mon.cast.at) return true;
      const c = mon.cast;
      mon.cast = null;
      this.fx({ type: 'slam', x: c.x, y: c.y, r: c.r }, mon.loc);
      for (const p of this.players.values()) {
        if (!this.validTarget(mon, p.slot)) continue;
        if (dist(p.x, p.y, c.x, c.y) > c.r + 6 || !lineClear(m, c.x, c.y, p.x, p.y, 2)) continue;
        this.hitPlayer(mon, p, c.mult);
      }
      mon.nextAttack = now + 700;
      return true;
    }
    if (b.enrage && !mon.enraged && mon.hp < def.hp * b.enrage.at) {
      mon.enraged = true;
      this.fx({ type: 'enrage', target: mon.id }, mon.loc);
    }
    const k = mon.enraged ? b.enrage?.cd ?? 1 : 1;
    if (b.shield && now >= mon.nextShield && mon.shieldUntil <= now) {
      mon.nextShield = now + b.shield.every * k;
      mon.shieldUntil = now + b.shield.ms;
      this.fx({ type: 'shield', target: mon.id, on: true }, mon.loc);
    }
    if (b.summon && now >= mon.nextSummon) {
      mon.nextSummon = now + b.summon.every * k;
      const list = this.monsters.get(mon.loc)!;
      const alive = list.filter(s => s.summoned && s.state !== 'dead').length;
      for (let i = 0; i < Math.min(b.summon.count, b.summon.max - alive); i++) {
        for (let a = 0; a < 20; a++) {
          const x = mon.x + rand(-3, 3) * TILE, y = mon.y + rand(-3, 3) * TILE;
          if (circleBlocked(m, x, y, 10) || !lineClear(m, mon.x, mon.y, x, y, 6)) continue;
          const s = this.makeMon(b.summon.kind, mon.loc, x, y, true);
          s.state = 'chase'; s.target = target.slot; s.threat[target.slot] = 1;
          list.push(s);
          this.fx({ type: 'summon', target: s.id }, mon.loc);
          break;
        }
      }
    }
    const start = (x: number, y: number, r: number, mult: number, windup: number) => {
      mon.cast = { x, y, r, mult, at: now + windup };
      mon.moving = false;
      this.fx({ type: 'telegraph', x: Math.round(x), y: Math.round(y), r, ms: windup }, mon.loc);
    };
    const d = dist(mon.x, mon.y, target.x, target.y);
    if (b.aoe && now >= mon.nextAoe && d < b.aoe.radius + 40) {
      mon.nextAoe = now + b.aoe.every * k;
      start(mon.x, mon.y, b.aoe.radius, b.aoe.mult, b.aoe.windup);
      return true;
    }
    if (b.slam && now >= mon.nextSlam && d < 200) {
      mon.nextSlam = now + b.slam.every * k;
      start(target.x, target.y, b.slam.radius, b.slam.mult, b.slam.windup);
      return true;
    }
    return false;
  }

  private wander(mon: Mon, m: ParsedMap, dt: number, now: number) {
    if (mon.goal) {
      if (this.moveMon(mon, m, mon.goal.x, mon.goal.y, mon.def.speed * 0.45, dt, now) || !mon.moving) {
        mon.goal = null; mon.moving = false; mon.wanderAt = now + rand(1500, 5000);
      }
      return;
    }
    mon.moving = false;
    if (now < mon.wanderAt) return;
    for (let a = 0; a < 6; a++) {
      const gx = mon.homeX + rand(-3, 3) * TILE, gy = mon.homeY + rand(-3, 3) * TILE;
      if (!circleBlocked(m, gx, gy, mon.def.radius) && lineClear(m, mon.x, mon.y, gx, gy, mon.def.radius * 0.7)) {
        mon.goal = { x: gx, y: gy }; return;
      }
    }
    mon.wanderAt = now + 2000;
  }

  private tickDeer(mon: Mon, m: ParsedMap, here: PState[], dt: number, now: number) {
    let near: PState | null = null, bd = mon.def.aggroRange;
    for (const p of here) {
      if (p.pose === 'downed') continue;
      const d = dist(p.x, p.y, mon.x, mon.y);
      if (d < bd) { bd = d; near = p; }
    }
    if (mon.state === 'tired') {
      mon.moving = false;
      if (now > mon.tiredUntil) mon.state = 'idle';
      return;
    }
    if (mon.state !== 'flee' && near) { mon.state = 'flee'; mon.fleeUntil = now + 2600; }
    if (mon.state === 'flee') {
      if (now > mon.fleeUntil) { mon.state = 'tired'; mon.tiredUntil = now + 1700; mon.moving = false; return; }
      const from = near ?? here[0];
      let ax = mon.x - from.x, ay = mon.y - from.y;
      const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
      for (const ang of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
        const c = Math.cos(ang), s = Math.sin(ang);
        const dx = ax * c - ay * s, dy = ax * s + ay * c;
        const step = mon.def.speed * dt;
        if (!circleBlocked(m, mon.x + dx * step * 4, mon.y + dy * step * 4, mon.def.radius * 0.7)) {
          const np = moveWithCollision(m, mon.x, mon.y, dx * step, dy * step, mon.def.radius * 0.7);
          mon.x = np.x; mon.y = np.y; mon.moving = true;
          mon.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : (dy < 0 ? 3 : 0);
          break;
        }
      }
      mon.homeX = mon.x; mon.homeY = mon.y;
      return;
    }
    this.wander(mon, m, dt, now);
  }

  private tickPlayers(now: number) {
    for (const p of [...this.players.values()]) {
      if (!p.socket && p.disconnectedAt && now - p.disconnectedAt > RECONNECT_GRACE_MS) { this.remove(p.slot); continue; }
      if (!p.socket) continue;
      // автоатака
      if (p.attackTarget && p.pose !== 'downed' && p.pose !== 'sleep') {
        const mon = this.findMon(p.loc, p.attackTarget);
        if (!mon || mon.state === 'dead') p.attackTarget = null;
        else {
          const ab = p.cls === 'knight' ? ABILITIES.sword : ABILITIES.fireball;
          const key = p.cls === 'knight' ? 'sword' : 'fireball';
          const d = dist(p.x, p.y, mon.x, mon.y) - mon.def.radius;
          if (d <= ab.range + 10 && (p.cds[key] ?? 0) <= now) {
            p.cds[key] = now + ab.cooldown;
            this.hitMonster(p, mon, ab.mult, p.cls === 'knight' ? 'melee' : 'fireball');
          }
        }
      }
      // подъём напарника с задержкой: нужно стоять рядом, удар по поднимающему сбивает
      if (p.reviving) {
        const t = this.players.get(p.reviving.target);
        if (!t || t.pose !== 'downed' || p.pose === 'downed' || t.loc !== p.loc || dist(p.x, p.y, t.x, t.y) > 90) this.cancelRevive(p);
        else if (now >= p.reviving.at) this.finishRevive(p, t);
      }
      // рыбалка
      if (p.fishing?.phase === 'wait' && now >= p.fishing.biteAt) this.finishCast(p);
      // без сознания и некому поднять
      if (p.pose === 'downed' && now - p.downedAt > 2500) {
        const helper = [...this.players.values()].some(q => q !== p && q.socket && q.loc === p.loc && q.pose !== 'downed');
        if (!helper) this.knockHome(p);
      }
    }
  }

  /** Ошибка в таймере не должна ронять сервер со всеми мирами: пишем в лог и живём дальше. */
  private safe(fn: () => void) {
    try { fn(); } catch (e) { console.error(`[мир ${this.wf.meta.id}]`, e); }
  }

  private tick() {
    this.safe(() => this.tickBody());
  }

  private tickBody() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.tickPlayers(now);
    this.tickPlates();
    for (const loc of WORLD_LOCS) this.tickMonsters(loc, dt, now);
  }

  private take(inv: Record<string, number | undefined>, item: string, n: number) {
    inv[item] = (inv[item] ?? 0) - n;
    if (!inv[item]) delete inv[item];
  }
}

export function iceServers(): RTCIceServer[] {
  try {
    if (process.env.ICE_SERVERS) return JSON.parse(process.env.ICE_SERVERS);
  } catch { /* неверный JSON - берём по умолчанию */ }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}

/** Новое сохранение при старте мира. */
export function initialSave(members: { slot: number; name: string; cls: 'knight' | 'mage'; gender: 'm' | 'f' }[]): WorldSave {
  return {
    version: SAVE_VERSION, stats: emptyStats(Date.now()), trophies: [], garden: {},
    day: 1, flags: {}, quest: { id: 'prologue', step: 0, counter: 0 }, questsDone: [], objState: {}, sharedChest: {},
    players: members.sort((a, b) => a.slot - b.slot).map(m => ({
      slot: m.slot, name: m.name, cls: m.cls, gender: m.gender, level: 1, xp: 0, hp: CLASSES[m.cls].hp,
      inventory: {}, equipment: [],
    })),
    savedAt: Date.now(),
  };
}
