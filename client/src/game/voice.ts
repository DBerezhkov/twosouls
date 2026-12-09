// Голосовая связь двух игроков через WebRTC. Сигналы идут через Socket.IO ('rtc').
// Схема «perfect negotiation»: второй игрок вежливый и уступает при встречных предложениях.
type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null; reset?: boolean };

export class Voice {
  private pc: RTCPeerConnection | null = null;
  private makingOffer = false;
  private ignoreOffer = false;
  private local: MediaStream | null = null;
  readonly audio = new Audio();
  micOn = false;
  partnerMuted = false;
  state: 'нет связи' | 'соединение' | 'на связи' = 'нет связи';
  private audioCtx: AudioContext | null = null;
  private remoteAnalyser: AnalyserNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  onChange: () => void = () => {};

  constructor(private send: (s: Signal) => void, private polite: boolean, private iceServers: RTCIceServer[]) {
    this.audio.autoplay = true;
    this.audio.volume = Number(localStorage.getItem('twosouls_voicevol') ?? '1');
  }

  /** Напарник появился в сети: готовим новое соединение. */
  partnerOnline() {
    // соединение начинает только «невежливая» сторона; вежливая ждёт её сигнала
    if (!this.polite) this.reset(true);
  }

  partnerOffline() {
    this.close();
    this.state = 'нет связи';
    this.onChange();
  }

  private close() {
    this.pc?.close();
    this.pc = null;
    this.remoteAnalyser = null;
  }

  private reset(notify: boolean) {
    this.close();
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.pc = pc;
    pc.onicecandidate = e => this.send({ candidate: e.candidate?.toJSON() ?? null });
    pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        this.send({ description: pc.localDescription!.toJSON() });
      } catch (e) { console.warn('rtc offer', e); } finally { this.makingOffer = false; }
    };
    pc.ontrack = e => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      this.audio.srcObject = stream;
      this.audio.play().catch(() => {});
      this.remoteAnalyser = this.analyser(stream);
    };
    pc.onconnectionstatechange = () => {
      this.state = pc.connectionState === 'connected' ? 'на связи' : pc.connectionState === 'connecting' || pc.connectionState === 'new' ? 'соединение' : 'нет связи';
      this.onChange();
    };
    if (this.local) for (const t of this.local.getTracks()) pc.addTrack(t, this.local);
    if (notify) this.send({ reset: true });
  }

  async onSignal(s: Signal) {
    if (s.reset) { this.reset(false); return; }
    if (!this.pc) this.reset(false);
    const pc = this.pc!;
    try {
      if (s.description) {
        const collision = s.description.type === 'offer' && (this.makingOffer || pc.signalingState !== 'stable');
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        await pc.setRemoteDescription(s.description);
        if (s.description.type === 'offer') {
          await pc.setLocalDescription();
          this.send({ description: pc.localDescription!.toJSON() });
        }
      } else if (s.candidate !== undefined) {
        try { await pc.addIceCandidate(s.candidate ?? undefined); } catch (e) { if (!this.ignoreOffer) console.warn('ice', e); }
      }
    } catch (e) { console.warn('rtc', e); }
  }

  async toggleMic(): Promise<string | null> {
    if (!this.local) {
      try {
        this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        return 'Микрофон недоступен. Разрешите доступ в браузере (нужен https или localhost).';
      }
      this.localAnalyser = this.analyser(this.local);
      if (this.pc) { for (const t of this.local.getTracks()) this.pc.addTrack(t, this.local); }
      else this.reset(true); // reset сам добавит дорожки микрофона
      this.micOn = true;
    } else {
      this.micOn = !this.micOn;
      for (const t of this.local.getAudioTracks()) t.enabled = this.micOn;
    }
    this.onChange();
    return null;
  }

  destroy() {
    this.close();
    this.local?.getTracks().forEach(t => t.stop());
    this.local = null;
    void this.audioCtx?.close();
    this.audioCtx = null;
    this.audio.srcObject = null;
  }

  setVolume(v: number) { this.audio.volume = v; localStorage.setItem('twosouls_voicevol', String(v)); }
  toggleMutePartner() { this.partnerMuted = !this.partnerMuted; this.audio.muted = this.partnerMuted; this.onChange(); }

  private analyser(stream: MediaStream) {
    try {
      this.audioCtx ??= new AudioContext();
      const a = this.audioCtx.createAnalyser();
      a.fftSize = 256;
      this.audioCtx.createMediaStreamSource(stream).connect(a);
      return a;
    } catch { return null; }
  }

  private level(a: AnalyserNode | null) {
    if (!a) return 0;
    const buf = new Uint8Array(a.fftSize);
    a.getByteTimeDomainData(buf);
    let s = 0;
    for (const v of buf) s += (v - 128) ** 2;
    return Math.sqrt(s / buf.length);
  }

  partnerSpeaking() { return !this.partnerMuted && this.level(this.remoteAnalyser) > 6; }
  meSpeaking() { return this.micOn && this.level(this.localAnalyser) > 6; }
}
