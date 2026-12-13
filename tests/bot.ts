// Общее для сквозных тестов: сервер во временной папке, боты на сокетах, проверки.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { approachPoint, getMap, findPath } from '../shared/maps.ts';
import { LOCATIONS, type LocId } from '../shared/content.ts';
import { MONSTERS } from '../shared/config.ts';
import type { MePriv, Snapshot, WorldPub } from '../shared/types.ts';

export const PORT = 3900 + Math.floor(Math.random() * 90);
export const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'two-souls-test-'));
export let server: ChildProcess;
export const T = { failures: 0 };
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function check(cond: unknown, msg: string) {
  if (cond) console.log('  ok', msg);
  else { console.log('  FAIL', msg); T.failures++; }
}

export async function waitFor<T>(fn: () => T | undefined | false | null, ms = 8000, what = 'условие'): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Не дождались: ${what}`);
    await sleep(50);
  }
}

export class Bot {
  s!: Socket;
  world?: WorldPub;
  me?: MePriv;
  snap?: Snapshot;
  slot = -1;
  loc: LocId = 'village';
  x = 0; y = 0;
  events: { ev: string; d: any }[] = [];
  constructor(public name: string, public token = crypto.randomUUID()) {}

  async connect() {
    this.s = io(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true });
    this.s.onAny((ev, d) => {
      this.events.push({ ev, d });
      if (ev === 'world') this.world = d;
      if (ev === 'me') this.me = d;
      if (ev === 'snap') this.snap = d;
      if (ev === 'init') { this.slot = d.slot; this.loc = d.loc; this.x = d.x; this.y = d.y; }
      if (ev === 'enter' || ev === 'dayEnd') { this.loc = d.loc; this.x = d.x; this.y = d.y; }
      if (ev === 'correct') { this.x = d.x; this.y = d.y; }
    });
    await new Promise<void>(r => this.s.on('connect', () => r()));
    return this.call('hello', { token: this.token, name: this.name });
  }
  call(ev: string, d: unknown): Promise<any> { return new Promise(r => this.s.emit(ev, d, r)); }
  emit(ev: string, d?: unknown) { this.s.emit(ev, d); }
  had(ev: string, pred: (d: any) => boolean = () => true) { return this.events.some(e => e.ev === ev && pred(e.d)); }
  clear() { this.events = []; }

  async walkTo(tx: number, ty: number) {
    const m = getMap(this.loc);
    const path = findPath(m, this.x, this.y, tx, ty);
    if (!path) throw new Error(`${this.name}: нет пути в ${this.loc} до ${tx},${ty}`);
    for (const pt of path) {
      const d = Math.hypot(pt.x - this.x, pt.y - this.y);
      const n = Math.max(1, Math.ceil(d / 12));
      const sx = this.x, sy = this.y;
      for (let i = 1; i <= n; i++) {
        this.x = sx + (pt.x - sx) * i / n; this.y = sy + (pt.y - sy) * i / n;
        this.emit('pos', { x: this.x, y: this.y, dir: 0, moving: true });
      }
    }
    this.emit('pos', { x: this.x, y: this.y, dir: 0, moving: false });
    await sleep(30);
  }

  async use(id: string) {
    const o = getMap(this.loc).objects.find(o => o.id === id)!;
    if (!o) throw new Error('нет объекта ' + id);
    const pt = approachPoint(getMap(this.loc), o, this.x, this.y);
    await this.walkTo(pt.x, pt.y);
    this.emit('interact', { id });
    await sleep(60);
  }

  async goExit() {
    const m = getMap(this.loc);
    let best: { x: number; y: number } | null = null, bd = 1e9;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.exits[y][x]) {
      const p = { x: x * 32 + 16, y: y * 32 + 16 };
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d < bd) { bd = d; best = p; }
    }
    await this.walkTo(best!.x, best!.y);
  }

  async travel(loc: LocId) {
    await this.goExit();
    this.emit('travel', { loc });
    await waitFor(() => this.loc === loc, 3000, `${this.name} в ${loc}`);
  }

  /** Бьём ближайших агрессивных монстров, пока их не останется. */
  async clearLoc(partner?: Bot) {
    const t0 = Date.now(), loc0 = this.loc;
    if (!LOCATIONS[loc0].spawns.length) return; // уже дома (упал по дороге): зачищать нечего
    while (Date.now() - t0 < 120000) {
      if (this.loc !== loc0) return; // упал и проснулся дома
      const mons = (this.snap?.monsters ?? []).filter(m => !m.dead && MONSTERS[m.kind].aggressive);
      if (!mons.length && this.world?.monstersLeft[this.loc] === 0) return;
      const mine = this.snap?.players.find(p => p.slot === this.slot);
      if (mine?.pose === 'downed') { partner?.emit('revive', { slot: this.slot }); this.emit('goHome'); return; }
      if (!mons.length) { await sleep(100); continue; }
      mons.sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y));
      const t = mons[0];
      await this.walkTo(t.x - 20, t.y);
      this.emit('attack', { target: t.id });
      this.emit('skill', { skill: 'shieldBash', target: t.id });
      this.emit('skill', { skill: 'heal' });
      await sleep(250);
    }
    throw new Error('не зачистили ' + this.loc);
  }
}


export async function startServer(env: Record<string, string> = {}) {
  // node напрямую (не npx): kill() должен остановить сам сервер, иначе он переживает тест
  server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, TEST_NO_SPEED: '1', ...env }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>(r => server.stdout!.on('data', (b) => { if (String(b).includes('сервер')) r(); }));
}

export function finish(p: Promise<unknown>) {
  p.catch(e => { console.log('  FAIL', e.message); T.failures++; })
    .finally(() => {
      server?.kill();
      fs.rmSync(dataDir, { recursive: true, force: true });
      console.log(T.failures ? `\nПровалено проверок: ${T.failures}` : '\nВсе проверки пройдены');
      process.exit(T.failures ? 1 : 0);
    });
}
