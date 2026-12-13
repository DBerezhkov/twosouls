// Простые звуки синтезатором WebAudio (временная замена настоящим звукам).
let ctx: AudioContext | null = null;

/** Звуковые каналы с отдельной громкостью. Голос напарника хранится в voice.ts под своим ключом. */
export type Channel = 'music' | 'ambient' | 'combat' | 'ui';
export const CHANNELS: { id: Channel; name: string }[] = [
  { id: 'music', name: 'Музыка' },
  { id: 'ambient', name: 'Звуки окружения' },
  { id: 'combat', name: 'Звуки боя' },
  { id: 'ui', name: 'Интерфейс' },
];
const legacy = localStorage.getItem('twosouls_sfx'); // старый общий ползунок: стартовое значение для всех каналов
const vols: Record<Channel, number> = {
  music: Number(localStorage.getItem('twosouls_vol_music') ?? (legacy !== null ? Math.min(1, Number(legacy) * 2) : 1)),
  ambient: Number(localStorage.getItem('twosouls_vol_ambient') ?? legacy ?? '0.5'),
  combat: Number(localStorage.getItem('twosouls_vol_combat') ?? legacy ?? '0.5'),
  ui: Number(localStorage.getItem('twosouls_vol_ui') ?? legacy ?? '0.5'),
};
const listeners: (() => void)[] = [];

export function getVolume(ch: Channel) { return vols[ch]; }
export function setVolume(ch: Channel, v: number) {
  vols[ch] = v;
  localStorage.setItem(`twosouls_vol_${ch}`, String(v));
  for (const l of listeners) l();
}
/** Громкость музыки (файл уже вдвое тише оригинала). */
export function musicVolume() { return vols.music; }
export function onVolumeChange(cb: () => void) { listeners.push(cb); }

/** Канал каждого звука; новые звуки добавляются сюда. */
const SFX_CHANNEL: Record<string, Channel> = {
  hit: 'combat', hurt: 'combat', bash: 'combat', fire: 'combat', heal: 'combat', level: 'ui', slam: 'combat', warn: 'combat', arrow: 'combat',
  collect: 'ui', catch: 'ui', chat: 'ui', quest: 'ui', forge: 'ui',
};
let volume = 0.5; // громкость текущего звука (выставляет sfx по каналу)

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!volume) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol * volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur);
  } catch { /* звук не критичен */ }
}

export function sfx(name: string) {
  volume = vols[SFX_CHANNEL[name] ?? 'ui'];
  switch (name) {
    case 'hit': tone(180, 0.08, 'square', 0.12, -80); break;
    case 'hurt': tone(120, 0.15, 'sawtooth', 0.12, -60); break;
    case 'bash': tone(90, 0.18, 'square', 0.2, -40); break;
    case 'fire': tone(300, 0.25, 'sawtooth', 0.08, -200); break;
    case 'heal': tone(520, 0.15, 'sine', 0.15, 300); tone(780, 0.2, 'sine', 0.1, 200, 0.1); break;
    case 'level': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.15, 0, i * 0.1)); break;
    case 'collect': tone(660, 0.07, 'triangle', 0.12); tone(990, 0.09, 'triangle', 0.1, 0, 0.06); break;
    case 'catch': tone(400, 0.1, 'sine', 0.15, 400); tone(900, 0.2, 'triangle', 0.12, 0, 0.1); break;
    case 'chat': tone(740, 0.06, 'sine', 0.08); break;
    case 'quest': [392, 523, 659].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, 0, i * 0.12)); break;
    case 'warn': tone(220, 0.35, 'sawtooth', 0.1, 80); break;
    case 'slam': tone(70, 0.3, 'square', 0.25, -30); break;
    case 'arrow': tone(900, 0.08, 'triangle', 0.08, -500); break;
    case 'forge': [660, 660, 990].forEach((f, i) => tone(f, 0.12, 'square', 0.1, -200, i * 0.15)); break;
  }
}
