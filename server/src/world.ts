// Живой мир одной пары игроков. Сервер - единственный источник правды по бою, опыту, луту и заданиям.
import type { Server, Socket } from 'socket.io';
import {
  ABILITIES, CLASSES, CLASS_SLOTS, EQUIPMENT, FISH_BITE_MAX, FISH_BITE_MIN, FISH_HOOK_WINDOW, FISH_TABLE,
  ITEMS, KO_HOME_HP_PCT, MEAT_COOLDOWN, MEAT_HEAL_PCT, MONSTERS, RECONNECT_GRACE_MS, REVIVE_HP_PCT, SNAPSHOT_MS,
  TICK_MS, TIER_MULT, TILE, xpLevelFactor, xpToNext, type ItemId, type MonsterDef, type MonsterKind, type SlotId,
} from '../../shared/config.ts';
import { FISHERMAN_LINES, LOCATIONS, QUESTS, type LocId, type StepDef } from '../../shared/content.ts';
import { approachPoint, circleBlocked, findPath, getMap, isExitPx, lineClear, moveWithCollision, type ParsedMap } from '../../shared/maps.ts';
import type {
  Fx, MePriv, MonsterPub, PlayerPub, PlayerSave, Pose, Snapshot, WorldFile, WorldPub, WorldSave,
} from '../../shared/types.ts';
import { pid } from '../../shared/types.ts';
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
  fishing: null | { spot: string; phase: 'idle' | 'wait' | 'bite'; biteAt: number; hookUntil: number };
  downedAt: number;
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
}

const NO_SPEED_CHECK = process.env.TEST_NO_SPEED === '1'; // только для автотестов
const SPAWNABLE = new Set(['.', ',', ':']);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const WORLD_LOCS: LocId[] = ['village', 'forest', 'lake', 'cave'];
const UNLOCK: Partial<Record<LocId, string>> = { forest: 'unlock_forest', lake: 'unlock_lake', cave: 'unlock_cave' };

export class WorldRuntime {
  readonly room: string;
  w: WorldSave; // живое состояние мира (поле players не используется, игроки в this.players)
  players = new Map<number, PState>();
  monsters = new Map<LocId, Mon[]>();
  private monSeq = 0;
  private tickTimer: NodeJS.Timeout;
  private snapTimer: NodeJS.Timeout;
  private lastTick = Date.now();

  constructor(private io: Server, public wf: WorldFile, private onUnload: (rt: WorldRuntime) => void) {
    this.room = `w:${wf.meta.id}`;
    this.w = structuredClone(wf.save!);
    for (const loc of WORLD_LOCS) this.respawn(loc, true);
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.snapTimer = setInterval(() => this.sendSnapshots(), SNAPSHOT_MS);
  }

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
      };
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
    this.broadcastPresence();
    this.checkSleep();
  }

  /** Окончательный выход игрока: несохранённый прогресс персонажа теряется. */
  remove(slot: number) {
    const p = this.players.get(slot);
    if (!p) return;
    if (p.socket) p.socket.leave(this.room);
    this.players.delete(slot);
    for (const list of this.monsters.values()) for (const m of list) if (m.target === slot) m.target = null;
    this.toastAll(`${p.name} ушёл спать домой`);
    this.broadcastPresence();
    this.checkSleep();
    if (this.players.size === 0) this.unload();
  }

  private unload() {
    clearInterval(this.tickTimer);
    clearInterval(this.snapTimer);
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
    return { maxHp: c.hp + c.hpPerLevel * lv, atk: Math.round(atk), def: Math.round(def) };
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
      objState: this.w.objState, monstersLeft,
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
    const moved = dist(p.x, p.y, d.x, d.y) > 0.5;
    p.x = d.x; p.y = d.y; p.dir = d.dir | 0; p.moving = !!d.moving; p.lastPosAt = now;
    if (moved && (p.pose === 'sit' || p.pose === 'fish')) { p.pose = 'idle'; p.fishing = null; }
  }

  private objOf(p: PState, id: string) {
    const m = getMap(p.loc);
    const o = m.objects.find(o => o.id === id);
    if (!o) return null;
    if (dist(p.x, p.y, o.x, o.y) > 84) return null;
    return o;
  }

  onInteract(slot: number, id: string) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed') return;
    const o = this.objOf(p, id);
    if (!o) return;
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
        p.fishing = { spot: o.id, phase: 'idle', biteAt: 0, hookUntil: 0 };
        p.pose = 'fish'; p.x = o.x; p.y = o.y; p.moving = false; p.attackTarget = null;
        p.dir = this.waterDir(getMap(p.loc), o.tx, o.ty);
        p.socket?.emit('correct', { x: p.x, y: p.y });
        p.socket?.emit('tutorial', 'fishing');
        return;
      }
      default:
        return;
    }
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
    if (!WORLD_LOCS.includes(loc) || loc === p.loc) return;
    const flag = UNLOCK[loc];
    if (flag && !this.w.flags[flag]) return this.toast(p, 'Это место ещё не открыто');
    const tm = getMap(loc);
    this.moveTo(p, loc, tm.arrival.x + (p.slot ? 14 : -14), tm.arrival.y);
  }

  private nearExit(m: ParsedMap, x: number, y: number) {
    for (const [dx, dy] of [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]]) if (isExitPx(m, x + dx, y + dy)) return true;
    return false;
  }

  private moveTo(p: PState, loc: LocId, x: number, y: number) {
    p.loc = loc; p.x = x; p.y = y; p.moving = false; p.pose = 'idle';
    p.attackTarget = null; p.fishing = null; p.sleepReady = false; p.lastPosAt = Date.now();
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
      p.cds.heal = now + ABILITIES.heal.cooldown;
      this.fx({ type: 'heal', target: pid(tgt.slot), amount: Math.round(amount), from: pid(slot) }, p.loc);
      this.sendMe(p);
    }
  }

  onEat(slot: number) {
    const p = this.players.get(slot);
    if (!p || p.pose === 'downed') return;
    const now = Date.now();
    if ((p.inventory.meat_cooked ?? 0) <= 0) return this.toast(p, 'Нет жареного мяса');
    if ((p.cds.eat ?? 0) > now) return;
    const max = this.stats(p).maxHp;
    if (p.hp >= max) return this.toast(p, 'Здоровье полное');
    this.take(p.inventory, 'meat_cooked', 1);
    p.hp = Math.min(max, p.hp + max * MEAT_HEAL_PCT);
    p.cds.eat = now + MEAT_COOLDOWN;
    this.fx({ type: 'eat', slot }, p.loc);
    this.sendMe(p);
  }

  onCook(slot: number, n: number) {
    const p = this.players.get(slot);
    if (!p || this.w.objState.campfire !== 'lit') return;
    const fire = getMap('village').objects.find(o => o.id === 'campfire')!;
    if (p.loc !== 'village' || dist(p.x, p.y, fire.x, fire.y) > 110) return this.toast(p, 'Подойдите к костру');
    n = Math.min(Math.floor(n), p.inventory.meat_raw ?? 0);
    if (!(n > 0)) return this.toast(p, 'Нет сырого мяса');
    this.take(p.inventory, 'meat_raw', n);
    p.inventory.meat_cooked = (p.inventory.meat_cooked ?? 0) + n;
    this.fx({ type: 'cook', slot, n }, p.loc);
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
    this.sendMe(p);
    for (const q of this.players.values()) if (q.loc === 'house') q.socket?.emit('chest', this.w.sharedChest);
  }

  onEquip(slot: number, s: SlotId) {
    const p = this.players.get(slot);
    if (!p) return;
    const e = p.equipment.find(e => e.slot === s);
    if (!e) return;
    e.equipped = !e.equipped;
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
    if (dist(p.x, p.y, t.x, t.y) > 70) return;
    t.pose = 'idle';
    t.hp = Math.max(1, this.stats(t).maxHp * REVIVE_HP_PCT);
    this.fx({ type: 'revive', slot: target }, p.loc);
  }

  onGoHome(slot: number) {
    const p = this.players.get(slot);
    if (p && p.pose === 'downed') this.knockHome(p);
  }

  onFish(slot: number, action: 'cast' | 'hook' | 'stop') {
    const p = this.players.get(slot);
    if (!p || !p.fishing) return;
    const f = p.fishing;
    const now = Date.now();
    if (action === 'stop') { p.fishing = null; p.pose = 'idle'; return; }
    if (action === 'cast' && f.phase === 'idle') {
      f.phase = 'wait'; f.biteAt = now + rand(FISH_BITE_MIN, FISH_BITE_MAX);
      return;
    }
    if (action === 'hook') {
      if (f.phase === 'bite' && now <= f.hookUntil) {
        const total = FISH_TABLE.reduce((a, b) => a + b.weight, 0);
        let r = Math.random() * total;
        let fish = FISH_TABLE[0];
        for (const e of FISH_TABLE) { if ((r -= e.weight) < 0) { fish = e; break; } }
        p.inventory[fish.item] = (p.inventory[fish.item] ?? 0) + 1;
        f.phase = 'idle';
        this.fx({ type: 'catch', slot, item: fish.item, name: ITEMS[fish.item].name }, p.loc);
        this.grantXp(p, fish.xp);
        this.sendMe(p);
      } else if (f.phase === 'wait') {
        f.phase = 'idle';
        this.toast(p, 'Рано! Рыба испугалась');
      }
    }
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
    for (const loc of WORLD_LOCS) this.respawn(loc, false);
    this.questEvent({ type: 'sleep' });
    for (const p of this.players.values()) {
      p.hp = this.stats(p).maxHp;
      p.sleepReady = false; p.pose = 'idle'; p.attackTarget = null; p.fishing = null; p.cds = {};
      this.placeAtHome(p);
    }
    this.save();
    for (const p of this.players.values()) {
      p.socket?.emit('dayEnd', { day: this.w.day, loc: p.loc, x: p.x, y: p.y });
      this.sendMe(p);
    }
    this.sendWorld();
  }

  private save() {
    const players = [0, 1].map(s => {
      const p = this.players.get(s);
      if (!p) return this.wf.save!.players[s];
      const { slot, name, cls, gender, level, xp, inventory, equipment } = p;
      return structuredClone({ slot, name, cls, gender, level, xp, hp: this.stats(p).maxHp, inventory, equipment });
    });
    const save: WorldSave = { ...structuredClone(this.w), players, savedAt: Date.now() };
    this.wf.save = save;
    writeWorld(this.wf);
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
      case 'visit': done = st.loc === ev.loc; break;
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
    if (st.type === 'visit') ok = [...this.players.values()].some(p => p.loc === st.loc);
    if (st.type === 'clear') ok = (this.monsters.get(st.loc)?.length ?? 0) > 0 && this.aggressiveAlive(st.loc) === 0;
    if (st.type === 'chest') ok = this.w.objState.chestKnight === 'opened' || this.w.objState.chestMage === 'opened';
    if (ok) this.advance();
  }

  // ---------------- монстры ----------------

  private aggressiveAlive(loc: LocId) {
    return (this.monsters.get(loc) ?? []).filter(m => m.def.aggressive && m.state !== 'dead').length;
  }

  private respawn(loc: LocId, initial: boolean) {
    const def = LOCATIONS[loc];
    if (def.respawn === 'none') return;
    if (def.respawn === 'untilFreed' && def.freedFlag && this.w.flags[def.freedFlag]) { this.monsters.set(loc, []); return; }
    if (!initial && def.respawn !== 'daily' && def.respawn !== 'untilFreed') return;
    const m = getMap(loc);
    const list: Mon[] = [];
    const players = [...this.players.values()].filter(p => p.loc === loc);
    for (const sp of def.spawns) {
      for (let i = 0; i < sp.count; i++) {
        for (let a = 0; a < 300; a++) {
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
          const md = MONSTERS[sp.kind];
          list.push({
            id: `m${++this.monSeq}`, kind: sp.kind, def: md, loc, x, y, homeX: x, homeY: y, hp: md.hp, state: 'idle',
            target: null, threat: [0, 0], tauntSlot: -1, tauntUntil: 0, stunUntil: 0, nextAttack: 0,
            wanderAt: Date.now() + rand(500, 4000), goal: null, path: [], pathAt: 0, fleeUntil: 0, tiredUntil: 0,
            dir: Math.floor(Math.random() * 4), moving: false,
          });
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
    const dmg = this.damage(this.stats(p).atk, mult, mon.def.def);
    mon.hp -= dmg;
    mon.threat[p.slot] += dmg * (p.cls === 'knight' ? 2 : 1);
    this.fx({ type: 'hit', target: mon.id, amount: dmg, from: pid(p.slot), kind }, p.loc);
    if (mon.hp <= 0) { this.killMonster(mon, p); return; }
    if (mon.def.aggressive) {
      if (mon.state !== 'chase') { mon.state = 'chase'; mon.path = []; }
    } else {
      mon.state = 'flee'; mon.fleeUntil = Date.now() + 2600;
    }
  }

  private killMonster(mon: Mon, killer: PState) {
    mon.state = 'dead'; mon.hp = 0; mon.moving = false;
    this.fx({ type: 'kill', target: mon.id }, mon.loc);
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
    this.sendWorld();
  }

  private grantXp(p: PState, amount: number) {
    p.xp += amount;
    this.fx({ type: 'xp', slot: p.slot, amount }, p.loc);
    while (p.xp >= xpToNext(p.level)) {
      p.xp -= xpToNext(p.level);
      p.level++;
      p.hp = this.stats(p).maxHp;
      this.fx({ type: 'levelup', slot: p.slot, level: p.level });
    }
    this.sendMe(p);
  }

  private hitPlayer(mon: Mon, p: PState) {
    const st = this.stats(p);
    const dmg = this.damage(mon.def.atk, 1, st.def);
    p.hp -= dmg;
    this.fx({ type: 'hit', target: pid(p.slot), amount: dmg, from: mon.id, kind: 'monster' }, p.loc);
    if (p.pose === 'sit' || p.pose === 'fish') { p.pose = 'idle'; p.fishing = null; }
    if (p.hp <= 0) {
      p.hp = 0; p.pose = 'downed'; p.downedAt = Date.now(); p.attackTarget = null; p.moving = false;
      this.toastAll(`${p.name} без сознания!`);
      p.socket?.emit('tutorial', 'downed');
    }
  }

  private knockHome(p: PState) {
    p.pose = 'idle';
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
    if (!here.length) return; // без игроков локация заморожена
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
        if (best) { mon.state = 'chase'; mon.target = best.slot; mon.threat[best.slot] += 1; mon.path = []; }
        else this.wander(mon, m, dt, now);
        continue;
      }
      if (mon.state === 'return') {
        if (this.moveMon(mon, m, mon.homeX, mon.homeY, def.speed * 1.3, dt, now) || dist(mon.x, mon.y, mon.homeX, mon.homeY) < 6) {
          mon.state = 'idle'; mon.hp = def.hp; mon.threat = [0, 0]; mon.target = null;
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
        if (t === null || dist(mon.x, mon.y, mon.homeX, mon.homeY) > def.leash) {
          mon.state = 'return'; mon.target = null; mon.path = []; continue;
        }
        mon.target = t;
        const p = this.players.get(t)!;
        const d = dist(mon.x, mon.y, p.x, p.y);
        if (d <= def.attackRange + 8) {
          mon.moving = false;
          mon.dir = Math.abs(p.x - mon.x) > Math.abs(p.y - mon.y) ? (p.x < mon.x ? 1 : 2) : (p.y < mon.y ? 3 : 0);
          if (now >= mon.nextAttack) { mon.nextAttack = now + def.attackCd; this.hitPlayer(mon, p); }
        } else {
          this.moveMon(mon, m, p.x, p.y, def.speed, dt, now);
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
      // рыбалка
      const f = p.fishing;
      if (f) {
        if (f.phase === 'wait' && now >= f.biteAt) {
          f.phase = 'bite'; f.hookUntil = now + FISH_HOOK_WINDOW;
          this.fx({ type: 'bite', slot: p.slot }, p.loc);
        } else if (f.phase === 'bite' && now > f.hookUntil) {
          f.phase = 'idle';
          this.fx({ type: 'miss', slot: p.slot }, p.loc);
        }
      }
      // без сознания и некому поднять
      if (p.pose === 'downed' && now - p.downedAt > 2500) {
        const helper = [...this.players.values()].some(q => q !== p && q.socket && q.loc === p.loc && q.pose !== 'downed');
        if (!helper) this.knockHome(p);
      }
    }
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.tickPlayers(now);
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
    day: 1, flags: {}, quest: { id: 'prologue', step: 0, counter: 0 }, questsDone: [], objState: {}, sharedChest: {},
    players: members.sort((a, b) => a.slot - b.slot).map(m => ({
      slot: m.slot, name: m.name, cls: m.cls, gender: m.gender, level: 1, xp: 0, hp: CLASSES[m.cls].hp,
      inventory: {}, equipment: [],
    })),
    savedAt: Date.now(),
  };
}
