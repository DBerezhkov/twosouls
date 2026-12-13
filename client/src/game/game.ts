// Связка: сокет <-> сцена <-> интерфейс.
import Phaser from 'phaser';
import type { LocId } from '../../../shared/content.ts';
import type { ChatMsg, Fx, Inventory, MePriv, Snapshot, WorldPub } from '../../../shared/types.ts';
import { QUESTS } from '../../../shared/content.ts';
import { socket } from '../net.ts';
import { Hud } from './hud.ts';
import { GameScene, setEmitter } from './scene.ts';
import { S } from './state.ts';
import { Voice } from './voice.ts';

export interface InitData {
  slot: number; worldId: string; code: string; loc: LocId; x: number; y: number; chat: ChatMsg[]; iceServers: RTCIceServer[];
}

let game: Phaser.Game | null = null;
let scene: GameScene | null = null;
let hud: Hud | null = null;
let voice: Voice | null = null;
let exitCb: () => void = () => {};
let wired = false;
let lastStep = '';
let partnerWasOnline = false;
let wasSleeping = false;

const emit = (ev: string, d?: unknown) => socket.emit(ev, d);

function goToBed() {
  if (!scene) return;
  if (S.loc !== 'house') { hud?.toast('Вернитесь домой и лягте в свою кровать'); return; }
  scene.useObject(S.slot ? 'bed1' : 'bed0');
}

function onUnload(e: BeforeUnloadEvent) {
  if (!game) return;
  e.preventDefault();
  e.returnValue = '';
}

export function stopUnloadWarning() { window.removeEventListener('beforeunload', onUnload); }

export function startGame(init: InitData, onExit: () => void) {
  exitCb = onExit;
  S.slot = init.slot; S.worldId = init.worldId; S.code = init.code; S.loc = init.loc;
  setEmitter(emit);
  if (!hud) {
    hud = new Hud({
      attackNearest: () => scene?.attackNearest(),
      ability2: () => (S.mine()?.cls === 'knight' ? scene?.bash() : scene?.heal()),
      eat: () => emit('eat'),
      emit,
      goToBed,
      leave,
    });
  }
  if (!voice) {
    voice = new Voice(s => emit('rtc', s), init.slot === 1, init.iceServers);
    voice.onChange = () => hud?.renderVoice();
    hud.voice = voice;
  }
  if (game) { voice?.partnerOffline(); partnerWasOnline = false; } // повторный init после обрыва связи
  hud.clearChat();
  for (const m of init.chat) hud.addChat(m, true);
  if (!game) {
    scene = new GameScene();
    scene.hud = {
      setContext: (l, fn) => hud?.setContext(l, fn),
      openWorldMap: (c, x) => hud?.openWorldMap(c, x),
      hint: id => hud?.hint(id),
      toast: t => hud?.toast(t),
      isTyping: () => !!hud?.isTyping(),
    };
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      backgroundColor: '#1b2a1b',
      scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
      render: { antialias: true, roundPixels: false },
      scene: [scene],
    });
    window.addEventListener('beforeunload', onUnload);
  }
  scene!.enter(init.loc, init.x, init.y);
  hud.hint('move');
  wire();
}

function leave() {
  emit('leave');
  window.removeEventListener('beforeunload', onUnload);
  voice?.destroy();
  voice = null;
  hud?.destroy(); hud = null;
  game?.destroy(true); game = null; scene = null;
  S.snap = null; S.world = null; S.me = null;
  lastStep = ''; partnerWasOnline = false;
  exitCb();
}

function stepHints(w: WorldPub) {
  const key = w.quest ? `${w.quest.id}:${w.quest.step}` : 'free';
  if (key === lastStep) return;
  const first = lastStep === '';
  lastStep = key;
  const map: Record<string, string> = {
    'prologue:1': 'interact', 'prologue:4': 'repair', 'prologue:5': 'chest', 'prologue:6': 'sleep', 'forest:0': 'travel', 'forest:2': 'cook',
    'temple:1': 'temple', 'catacombs:0': 'catacombs',
  };
  if (map[key]) hud?.hint(map[key]);
  if (first && key === 'prologue:0') {
    const store = `twosouls_intro_${S.worldId}_${S.slot}`;
    if (!localStorage.getItem(store)) {
      localStorage.setItem(store, '1');
      const q = QUESTS[0];
      hud?.story(q.title, q.intro!);
    }
  }
}

function wire() {
  if (wired) return;
  wired = true;
  socket.on('world', (w: WorldPub) => {
    S.world = w;
    hud?.renderWorld();
    scene?.refreshObjects();
    stepHints(w);
  });
  socket.on('me', (m: MePriv) => {
    S.me = m;
    S.serverOffset = m.serverNow - Date.now();
    hud?.refreshChest();
    hud?.refreshForge();
  });
  socket.on('snap', (s: Snapshot) => {
    S.snap = s;
    const p = S.partner();
    const online = p?.status === 'online';
    if (online && !partnerWasOnline) voice?.partnerOnline();
    if (!online && partnerWasOnline) voice?.partnerOffline();
    partnerWasOnline = online;
    const sleeping = S.mine()?.pose === 'sleep';
    if (sleeping !== wasSleeping) { wasSleeping = sleeping; hud?.mySleep(sleeping); }
  });
  socket.on('fx', (f: Fx) => scene?.fx(f));
  socket.on('toast', (t: string) => hud?.toast(t));
  socket.on('tutorial', (id: string) => hud?.hint(id));
  socket.on('dialog', (d: { who: string; lines: string[] }) => hud?.dialog(d.who, d.lines));
  socket.on('open', (d: { ui: string; chest?: Inventory; bed?: string }) => {
    if (d.ui === 'garden' && d.bed) hud?.openGarden(d.bed);
    if (d.ui === 'campfire') { hud?.openCampfire(); hud?.hint('cook'); }
    if (d.ui === 'chest') hud?.openChest(d.chest ?? {});
    if (d.ui === 'forge') hud?.openForge();
  });
  socket.on('chest', (c: Inventory) => hud?.refreshChest(c));
  socket.on('enter', (d: { loc: LocId; x: number; y: number }) => {
    hud?.closeModal();
    scene?.enter(d.loc, d.x, d.y);
    hud?.renderWorld();
  });
  socket.on('correct', (d: { x: number; y: number }) => scene?.correct(d.x, d.y));
  socket.on('dayEnd', (d: { day: number; loc: LocId; x: number; y: number }) => {
    hud?.dayEnd(d.day);
    setTimeout(() => { scene?.enter(d.loc, d.x, d.y); hud?.renderWorld(); }, 600);
  });
  socket.on('partnerSleep', (r: boolean) => hud?.partnerSleep(r));
  socket.on('questDone', (d: { title: string; message: string; xp: number }) => hud?.questDone(d.title, d.message, d.xp));
  socket.on('chat', (m: ChatMsg) => hud?.addChat(m));
  socket.on('rtc', (s: unknown) => voice?.onSignal(s as never));
  socket.on('presence', () => { /* статусы приходят в снимках */ });
}
