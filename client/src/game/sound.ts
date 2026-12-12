// Простые звуки синтезатором WebAudio (временная замена настоящим звукам).
let ctx: AudioContext | null = null;
let volume = Number(localStorage.getItem('twosouls_sfx') ?? '0.5');

let onChange: (() => void) | null = null;

export function setSfxVolume(v: number) { volume = v; localStorage.setItem('twosouls_sfx', String(v)); onChange?.(); }
/** Музыка: громкость берётся из того же ползунка «Звуки игры»; файл уже вдвое тише оригинала. */
export function musicVolume() { return Math.min(1, volume * 2); }
export function onVolumeChange(cb: () => void) { onChange = cb; }
export function getSfxVolume() { return volume; }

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
  }
}
