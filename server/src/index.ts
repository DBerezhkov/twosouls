// HTTP + Socket.IO: лобби (создать/войти/выбор героев) и маршрутизация команд в мир.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { Server, type Socket } from 'socket.io';
import type { ClassId, Gender } from '../../shared/config.ts';
import type { WorldFile } from '../../shared/types.ts';
import { findByCode, getWorld, initStore, newCode, newId, worldsOf, writeWorld } from './store.ts';
import { DEV_MODE, initialSave, SOLO_START, TEST_MODE, WorldRuntime } from './world.ts';
import { touchPlayer } from './players.ts';

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
const dist = path.resolve('dist');
if (fs.existsSync(dist)) app.use(express.static(dist));
app.get('/health', (_req, res) => { res.json({ ok: true }); });

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

const runtimes = new Map<string, WorldRuntime>();
const lobbySockets = new Map<string, Set<Socket>>(); // worldId -> сокеты в лобби

interface Sess { token: string; name: string; worldId?: string; slot?: number; inGame?: boolean }

const okToken = (t: unknown) => typeof t === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(t);
const cleanName = (n: unknown) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Путник';

function summary(wf: WorldFile, token: string) {
  const me = wf.meta.members.find(m => m.token === token)!;
  const partner = wf.meta.members.find(m => m.token !== token);
  const sp = wf.save?.players;
  return {
    id: wf.meta.id, code: wf.meta.code, started: wf.meta.started, slot: me.slot,
    me: me.name, partner: partner?.name ?? null,
    day: wf.save?.day ?? 0,
    levels: sp ? sp.filter(Boolean).map(p => ({ name: p.name, cls: p.cls, level: p.level })) : [],
  };
}

function lobbyState(wf: WorldFile) {
  const online = lobbySockets.get(wf.meta.id) ?? new Set();
  const onlineTokens = new Set([...online].map(s => (s.data as Sess).token));
  return {
    id: wf.meta.id, code: wf.meta.code, started: wf.meta.started, testMode: TEST_MODE, soloStart: TEST_MODE || SOLO_START,
    members: wf.meta.members.map(m => ({ slot: m.slot, name: m.name, cls: m.cls ?? null, gender: m.gender ?? null, ready: m.ready, online: onlineTokens.has(m.token) })),
  };
}

function pushLobby(wf: WorldFile) {
  const st = lobbyState(wf);
  for (const s of lobbySockets.get(wf.meta.id) ?? []) s.emit('lobby', { ...st, you: (s.data as Sess).slot });
}

function leaveLobby(s: Socket) {
  const sess = s.data as Sess;
  if (!sess.worldId) return;
  const set = lobbySockets.get(sess.worldId);
  if (set?.delete(s)) {
    const wf = getWorld(sess.worldId);
    if (wf && !wf.meta.started) pushLobby(wf);
  }
}

function runtimeFor(wf: WorldFile) {
  let rt = runtimes.get(wf.meta.id);
  if (!rt) {
    rt = new WorldRuntime(io, wf, r => runtimes.delete(r.wf.meta.id));
    runtimes.set(wf.meta.id, rt);
  }
  return rt;
}

io.on('connection', (socket) => {
  socket.data = { token: '', name: '' } as Sess;
  const sess = () => socket.data as Sess;
  const rt = () => {
    const s = sess();
    if (!s.inGame || !s.worldId) return null;
    const r = runtimes.get(s.worldId);
    return r ? { r, slot: s.slot! } : null;
  };

  socket.on('hello', (d: { token: string; name: string }, ack?: (r: unknown) => void) => {
    if (!okToken(d?.token)) return ack?.({ error: 'bad token' });
    sess().token = d.token;
    sess().name = cleanName(d.name);
    touchPlayer(d.token, sess().name);
    ack?.({ worlds: worldsOf(d.token).filter(w => !w.meta.members.find(m => m.token === d.token)!.hidden)
      .map(w => summary(w, d.token)).sort((a, b) => b.day - a.day) });
  });

  // крестик у сохранённой игры: мир пропадает только из списка этого игрока, прогресс напарника не трогаем
  socket.on('hideWorld', (d: { id: string }, ack?: (r: unknown) => void) => {
    const wf = getWorld(String(d?.id ?? ''));
    const me = wf?.meta.members.find(m => m.token === sess().token);
    if (!wf || !me) return ack?.({ error: 'Мир не найден' });
    me.hidden = true;
    writeWorld(wf);
    ack?.({ ok: true });
  });

  socket.on('createWorld', (_d: unknown, ack?: (r: unknown) => void) => {
    const s = sess();
    if (!s.token) return ack?.({ error: 'Нет профиля' });
    const wf: WorldFile = {
      meta: { id: newId(), code: newCode(), createdAt: Date.now(), members: [{ token: s.token, slot: 0, name: s.name, ready: false }], started: false, chat: [] },
      save: null,
    };
    writeWorld(wf);
    ack?.({ id: wf.meta.id, code: wf.meta.code });
  });

  socket.on('joinWorld', (d: { code: string }, ack?: (r: unknown) => void) => {
    const s = sess();
    if (!s.token) return ack?.({ error: 'Нет профиля' });
    const wf = findByCode(String(d?.code ?? ''));
    if (!wf) return ack?.({ error: 'Мир с таким кодом не найден' });
    const was = wf.meta.members.find(m => m.token === s.token);
    if (was) { if (was.hidden) { delete was.hidden; writeWorld(wf); } return ack?.({ id: wf.meta.id }); } // вернулся по коду - мир снова в списке
    if (wf.meta.members.length >= 2) return ack?.({ error: 'В этом мире уже двое игроков' });
    if (wf.meta.started) return ack?.({ error: 'Это приключение уже началось без второго героя' });
    wf.meta.members.push({ token: s.token, slot: 1, name: s.name, ready: false });
    writeWorld(wf);
    ack?.({ id: wf.meta.id });
  });

  socket.on('enterWorld', (d: { id: string }, ack?: (r: unknown) => void) => {
    const s = sess();
    const wf = getWorld(String(d?.id ?? ''));
    const me = wf?.meta.members.find(m => m.token === s.token);
    if (!wf || !me) return ack?.({ error: 'Мир не найден' });
    leaveLobby(socket);
    s.worldId = wf.meta.id; s.slot = me.slot;
    if (!wf.meta.started) {
      if (!lobbySockets.has(wf.meta.id)) lobbySockets.set(wf.meta.id, new Set());
      lobbySockets.get(wf.meta.id)!.add(socket);
      ack?.({ lobby: true });
      pushLobby(wf);
      return;
    }
    s.inGame = true;
    ack?.({ game: true });
    runtimeFor(wf).attach(me.slot, socket);
  });

  socket.on('lobbyPick', (d: { cls: ClassId; gender: Gender }) => {
    const s = sess();
    const wf = s.worldId ? getWorld(s.worldId) : undefined;
    if (!wf || wf.meta.started) return;
    if (!['knight', 'mage'].includes(d?.cls) || !['m', 'f'].includes(d?.gender)) return;
    const me = wf.meta.members.find(m => m.token === s.token)!;
    const other = wf.meta.members.find(m => m.token !== s.token);
    if (other?.cls === d.cls) return; // класс уже занят напарником
    me.cls = d.cls; me.gender = d.gender; me.ready = false;
    writeWorld(wf);
    pushLobby(wf);
  });

  socket.on('lobbyReady', (d: { ready: boolean }) => {
    const s = sess();
    const wf = s.worldId ? getWorld(s.worldId) : undefined;
    if (!wf || wf.meta.started) return;
    const me = wf.meta.members.find(m => m.token === s.token)!;
    if (!me.cls) return;
    me.ready = !!d?.ready;
    const ms = wf.meta.members;
    const pairOk = ms.length === 2 && ms[0].cls !== ms[1].cls;
    if ((pairOk || ((TEST_MODE || SOLO_START) && ms.length === 1)) && ms.every(m => m.ready && m.cls && m.gender)) {
      wf.meta.started = true;
      wf.save = initialSave(ms.map(m => ({ slot: m.slot, name: m.name, cls: m.cls!, gender: m.gender! })));
      writeWorld(wf);
      pushLobby(wf);
      for (const ls of lobbySockets.get(wf.meta.id) ?? []) ls.emit('started', { id: wf.meta.id });
      lobbySockets.delete(wf.meta.id);
      return;
    }
    writeWorld(wf);
    pushLobby(wf);
  });

  socket.on('leaveLobby', () => leaveLobby(socket));

  // ---- игровые команды ----
  const on = <T>(ev: string, fn: (r: WorldRuntime, slot: number, d: T) => void) => {
    socket.on(ev, (d: T) => {
      const x = rt();
      if (!x) return;
      try { fn(x.r, x.slot, d); } catch (e) { console.error(`Ошибка в ${ev}:`, e); }
    });
  };
  on<{ x: number; y: number; dir: number; moving: boolean }>('pos', (r, s, d) => r.onPos(s, d));
  on<{ id: string }>('interact', (r, s, d) => r.onInteract(s, String(d?.id)));
  on<{ loc: never }>('travel', (r, s, d) => r.onTravel(s, d?.loc));
  on<{ target: string | null }>('attack', (r, s, d) => r.onAttack(s, d?.target ?? null));
  on<{ skill: string; target?: string | number }>('skill', (r, s, d) => r.onSkill(s, String(d?.skill), d?.target));
  on('eat', (r, s) => r.onEat(s));
  on<{ n: number; item?: never }>('cook', (r, s, d) => r.onCook(s, Number(d?.n), d?.item ?? 'meat_raw'));
  on<{ item: never; n: number }>('give', (r, s, d) => r.onGive(s, d?.item, Number(d?.n)));
  on<{ slot: never }>('upgrade', (r, s, d) => r.onUpgrade(s, d?.slot));
  on<{ bed: string; crop: never }>('plant', (r, s, d) => r.onPlant(s, String(d?.bed), d?.crop));
  on<{ cmd: string; arg?: string | number }>('dev', (r, s, d) => r.onDev(s, d));
  on('sit', (r, s) => r.onSit(s));
  on<{ item: never; n: number; dir: 'put' | 'take' }>('chestMove', (r, s, d) => r.onChest(s, d?.item, Number(d?.n), d?.dir === 'take' ? 'take' : 'put'));
  on<{ slot: never }>('equip', (r, s, d) => r.onEquip(s, d?.slot));
  on('wake', (r, s) => r.onWake(s));
  on<{ slot: number }>('revive', (r, s, d) => r.onRevive(s, Number(d?.slot)));
  on('goHome', (r, s) => r.onGoHome(s));
  on<{ action: 'cast' | 'stop' }>('fish', (r, s, d) => r.onFish(s, d?.action));
  on<{ text: string }>('chat', (r, s, d) => r.onChat(s, d?.text));
  on<unknown>('rtc', (r, s, d) => r.onRtc(s, d));
  on('leave', (r, s) => { sess().inGame = false; r.remove(s); });

  socket.on('disconnect', () => {
    leaveLobby(socket);
    const x = rt();
    if (x) x.r.detach(x.slot, socket);
  });
});

await initStore();
server.listen(PORT, () => console.log(`Две души: сервер на http://localhost:${PORT}${DEV_MODE ? ' (режим разработчика)' : ''}`));
