import { type ShipId } from "./config";
import { GUN_SOUNDS, SHIP_CRASH, ENEMY_GUN, HOMING_LAUNCH, HOMING_EXPLOSION, hitSound, renderImpact, type ImpactSound } from "./audio-effects";
import { AUDIO_DEFAULTS } from "./combat";
import { decodeSegaPCM, renderFM, SCORES, scoreStep, type Instrument } from "./audio-score";
import { SEGA_PCM } from "./sega-pcm";
import { CORE_PILOT_LINES, PILOT_LINES, PILOT_SHIPS, SHOUT_LINES } from "./voices";

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const N = (semi: number) => hz(semi + 60);
type Drum = keyof typeof SEGA_PCM;

// Browser-only initialization; imports are safe during SSR and desktop offline.
export const TITLE_VOCALS = false;

export class GameAudio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  levels = { ...AUDIO_DEFAULTS };
  private voices = new Map<string, AudioBuffer>();
  voiceShip: ShipId = "uk";
  private voiceReady: Promise<void> | null = null;
  private titleBuffer: AudioBuffer | null = null;
  private titleSource: AudioBufferSourceNode | null = null;
  private titleReady: Promise<void> | null = null;
  private voiceSource: AudioBufferSourceNode | null = null;
  private nextVoice = 0;
  private lastEnemyGun = -1;
  private noiseBuf: AudioBuffer | null = null;
  private drums = new Map<Drum, AudioBuffer>();
  private tones = new Map<string, AudioBuffer>();
  private impacts = new Map<string, AudioBuffer>();
  private musicSources = new Set<AudioBufferSourceNode>();
  muted = false;
  music = -1;
  step = 0;
  nextT = 0;
  private paused = false;
  private boss = false;
  private lastHit = -1;
  private lastBoom = -1;

  ensure() {
    if (!this.ctx) {
      const c = new AudioContext(); this.ctx = c;
      const master = c.createGain(); this.master = master;
      master.gain.value = this.muted ? 0 : 0.72;
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -12; limiter.knee.value = 9; limiter.ratio.value = 8;
      limiter.attack.value = 0.003; limiter.release.value = 0.12;
      master.connect(limiter).connect(c.destination);
      try {
        const saved: unknown = JSON.parse(localStorage.getItem("zeppelines-audio") ?? "null");
        if (saved && typeof saved === "object") for (const channel of ["music", "effects", "voice"] as const) {
          const value = (saved as Record<string, unknown>)[channel];
          if (typeof value === "number" && Number.isFinite(value)) this.levels[channel] = Math.max(0, Math.min(1, value));
        }
      } catch { /* damaged settings use defaults */ }
      this.musicBus = c.createGain(); this.musicBus.gain.value = this.levels.music; this.musicBus.connect(master);
      this.effectsBus = c.createGain(); this.effectsBus.gain.value = this.levels.effects; this.effectsBus.connect(master);
      this.voiceBus = c.createGain(); this.voiceBus.gain.value = this.levels.voice; this.voiceBus.connect(master);
      this.voiceReady = this.loadVoices(c);
      this.titleReady = this.loadTitle(c);
      const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0);
      let seed = 731;
      for (let i = 0; i < d.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; d[i] = seed / 2147483648 - 1; }
      this.noiseBuf = b;
      for (const name of Object.keys(SEGA_PCM) as Drum[]) {
        const raw = atob(SEGA_PCM[name]);
        const samples = decodeSegaPCM(Uint8Array.from(raw, char => char.charCodeAt(0)));
        // Driver timing is host-dependent; 14 kHz is the chosen musical DAC rate.
        const drum = c.createBuffer(1, samples.length, 14000);
        const channel = drum.getChannelData(0);
        let mean = 0; for (const value of samples) mean += value;
        mean /= samples.length;
        let peak = 0.01; for (const value of samples) peak = Math.max(peak, Math.abs(value - mean));
        for (let i = 0; i < samples.length; i++) channel[i] = ((samples[i] ?? 0) - mean) / peak * Math.min(1, (samples.length - i) / 64);
        this.drums.set(name, drum);
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.015);
  }
  setLevel(channel: keyof typeof AUDIO_DEFAULTS, value: number) {
    this.levels[channel] = Math.round(Math.max(0, Math.min(1, value)) * 10) / 10;
    const bus = channel === "music" ? this.musicBus : channel === "effects" ? this.effectsBus : this.voiceBus;
    if (bus && this.ctx) bus.gain.setTargetAtTime(this.levels[channel], this.ctx.currentTime, 0.02);
    try { localStorage.setItem("zeppelines-audio", JSON.stringify(this.levels)); } catch { /* storage may be unavailable */ }
  }
  setShip(id: ShipId) { this.voiceShip = id; }
  private async loadTitle(c: AudioContext) {
    try {
      // v1.8: the sung anthem is retired; the title plays the instrumental FM march only
      if (!TITLE_VOCALS || this.ctx !== c) return;
      const response = await fetch("/audio/title-anthem-1941.wav");
      if (!response.ok) return;
      const buffer = await c.decodeAudioData(await response.arrayBuffer());
      if (this.ctx === c) this.titleBuffer = buffer;
    } catch { /* the FM title arrangement remains as an offline fallback */ }
  }
  private async loadVoices(c: AudioContext) {
    await Promise.all(PILOT_SHIPS.flatMap(ship => (ship === "de" ? [...PILOT_LINES] : [...CORE_PILOT_LINES, ...SHOUT_LINES]).map(async name => {
      try {
        let response = await fetch(`/audio/pilot-${ship}-${name}.wav`);
        if (!response.ok) response = await fetch(`/audio/pilot-${name}.wav`);
        if (!response.ok) return;
        const buffer = await c.decodeAudioData(await response.arrayBuffer());
        if (this.ctx === c) this.voices.set(`${ship}:${name}`, buffer);
      } catch { /* sound effects still work if a clip cannot load */ }
    })));
  }
  say(name: string, priority = false, delay = 0) {
    const c = this.ctx; if (!c || (!priority && c.currentTime < this.nextVoice)) return;
    this.nextVoice = c.currentTime + (priority ? 3 : 4);
    const ship = this.voiceShip;
    const play = () => {
      const buffer = this.voices.get(`${ship}:${name}`), bus = this.voiceBus;
      if (!buffer || !bus || this.ctx !== c) return;
      if (priority && this.voiceSource) { try { this.voiceSource.stop(); } catch { /* ended */ } }
      const source = c.createBufferSource(); source.buffer = buffer; source.connect(bus);
      this.voiceSource = source;
      source.onended = () => { source.disconnect(); if (this.voiceSource === source) this.voiceSource = null; };
      source.start(c.currentTime + delay);
    };
    if (this.voices.has(name)) play(); else void this.voiceReady?.then(play);
  }
  crash() { this.impact("player-crash", SHIP_CRASH, this.ctx?.currentTime ?? 0); }
  secondaryLaunch() { this.impact("homing-launch", HOMING_LAUNCH, this.ctx?.currentTime ?? 0); }
  secondaryBoom() { this.impact("homing-explosion", HOMING_EXPLOSION, this.ctx?.currentTime ?? 0); }
  enemyGun() {
    const t = this.ctx?.currentTime ?? 0; if (t - this.lastEnemyGun < 0.12) return;
    this.lastEnemyGun = t; this.impact("enemy-gun", ENEMY_GUN, t);
  }
  private playBuffer(buffer: AudioBuffer, time: number, volume: number, pan: number, musical: boolean, duration?: number) {
    const c = this.ctx, bus = musical ? this.musicBus : this.effectsBus;
    if (!c || !bus) return;
    const source = c.createBufferSource(), gain = c.createGain(), stereo = c.createStereoPanner();
    source.buffer = buffer; gain.gain.setValueAtTime(volume, time); stereo.pan.value = pan;
    source.connect(gain).connect(stereo).connect(bus);
    if (duration && duration < buffer.duration) { gain.gain.setValueAtTime(volume, time + Math.max(0, duration - 0.012)); gain.gain.linearRampToValueAtTime(0, time + duration); }
    if (musical) this.musicSources.add(source);
    source.onended = () => { this.musicSources.delete(source); source.disconnect(); gain.disconnect(); stereo.disconnect(); };
    source.start(time); source.stop(time + Math.min(duration ?? buffer.duration, buffer.duration));
  }
  voice(instrument: Instrument, frequency: number, duration: number, volume: number, time: number, pan = 0, musical = false) {
    const c = this.ctx; if (!c) return;
    const key = `${instrument}:${frequency.toFixed(2)}:${duration.toFixed(3)}`;
    let buffer = this.tones.get(key);
    if (!buffer) {
      const samples = renderFM(instrument, frequency, duration);
      buffer = c.createBuffer(1, samples.length, 22050); buffer.getChannelData(0).set(samples);
      if (this.tones.size >= 384) { const oldest = this.tones.keys().next().value; if (oldest) this.tones.delete(oldest); }
      this.tones.set(key, buffer);
    }
    this.playBuffer(buffer, time, volume, pan, musical);
  }
  // Compatibility voice for existing enemy/charge cues, now sine FM only.
  fm(freq: number, dur: number, ratio: number, index: number, vol: number, at = 0, slide = 0, _wave: OscillatorType = "sine") {
    const c = this.ctx, m = this.effectsBus; if (!c || !m) return;
    const t = at || c.currentTime, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    car.frequency.setValueAtTime(Math.max(20, freq), t); mod.frequency.setValueAtTime(Math.max(10, freq * ratio), t);
    if (slide) { car.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur); mod.frequency.exponentialRampToValueAtTime(Math.max(10, (freq + slide) * ratio), t + dur); }
    mg.gain.setValueAtTime(freq * index, t); mg.gain.exponentialRampToValueAtTime(1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mod.connect(mg).connect(car.frequency); car.connect(g).connect(m);
    car.onended = () => { car.disconnect(); mod.disconnect(); mg.disconnect(); g.disconnect(); };
    car.start(t); mod.start(t); car.stop(t + dur + 0.01); mod.stop(t + dur + 0.01);
  }
  burst(dur: number, vol: number, freq: number, type: BiquadFilterType = "lowpass", at = 0, q = 0.8) {
    const c = this.ctx, m = this.effectsBus, buf = this.noiseBuf; if (!c || !m || !buf) return;
    const t = at || c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(70, freq * 0.28), t + dur); f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.buffer = buf; s.connect(f).connect(g).connect(m);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
    s.start(t, Math.random() * 0.2, dur + 0.01);
  }
  private sirenUntil = 0;
  raidSiren() {
    const c = this.ctx, m = this.effectsBus; if (!c || !m) return;
    const t = c.currentTime; if (t < this.sirenUntil) return; this.sirenUntil = t + 5;
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = "sawtooth"; o2.type = "square";
    const f = o.frequency; f.setValueAtTime(180, t);
    for (let i = 0; i < 5; i++) { f.linearRampToValueAtTime(620, t + i + 0.55); f.linearRampToValueAtTime(260, t + i + 1); }
    o2.frequency.setValueAtTime(181, t); for (let i = 0; i < 5; i++) { o2.frequency.linearRampToValueAtTime(624, t + i + 0.55); o2.frequency.linearRampToValueAtTime(262, t + i + 1); }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.4); g.gain.setValueAtTime(0.07, t + 4.4); g.gain.linearRampToValueAtTime(0.0001, t + 5);
    o.connect(g); o2.connect(g); g.connect(m); o.start(t); o2.start(t); o.stop(t + 5.05); o2.stop(t + 5.05);
    o.onended = () => { o.disconnect(); o2.disconnect(); g.disconnect(); };
  }
  laser() { const t = this.ctx?.currentTime ?? 0; this.fm(1800, 0.07, 0.5, 4, 0.05, t, -1300); }
  missileLaunch() { const t = this.ctx?.currentTime ?? 0; this.fm(220, 0.18, 1.5, 3, 0.07, t, 300); }
  gun(id: ShipId, heavy: boolean) {
    const t = this.ctx?.currentTime ?? 0;
    const p = GUN_SOUNDS[id];
    this.impact(`gun:${id}:${heavy}`, heavy ? { ...p, body: p.body * 1.15, metal: p.metal + 0.15 } : p, t);
  }
  private impact(key: string, profile: ImpactSound, time: number) {
    const c = this.ctx; if (!c) return;
    let buffer = this.impacts.get(key);
    if (!buffer) {
      const samples = renderImpact(profile);
      buffer = c.createBuffer(1, samples.length, 22050); buffer.getChannelData(0).set(samples);
      this.impacts.set(key, buffer);
    }
    this.playBuffer(buffer, time, profile.gain, 0, false);
  }
  hit(boss = false, heavy = false) {
    const t = this.ctx?.currentTime ?? 0;
    if (t - this.lastHit < (boss ? 0.055 : 0.085)) return;
    this.lastHit = t;
    this.impact(`hit:${boss}:${heavy}`, hitSound(boss, heavy), t);
  }
  boom(big: boolean) {
    const t = this.ctx?.currentTime ?? 0;
    if (t - this.lastBoom < 0.045) return; this.lastBoom = t;
    this.burst(big ? 1.1 : 0.35, big ? 0.65 : 0.36, big ? 1200 : 2200, "lowpass", t);
    this.fm(big ? 95 : 180, big ? 0.75 : 0.22, 0.5, 12, big ? 0.42 : 0.25, t, big ? -65 : -130);
    if (big) { this.burst(0.16, 0.28, 5800, "highpass", t); this.fm(58, 0.8, 1.4, 4, 0.2, t + 0.07, -30); }
  }
  nuke() { const t = this.ctx?.currentTime ?? 0; this.burst(2.6, 0.8, 1700, "lowpass", t); this.fm(80, 2.4, 0.5, 14, 0.48, t, -55); this.fm(1400, 0.7, 3, 6, 0.12, t, -1300); }
  capsule() { const t = this.ctx?.currentTime ?? 0; this.voice("bell", N(24), 0.09, 0.32, t); this.voice("bell", N(31), 0.15, 0.27, t + 0.065); this.say("pickup", true, 0.1); }
  power() { const t = this.ctx?.currentTime ?? 0; [12, 16, 19, 24, 31].forEach((s, i) => this.voice("lead", N(s), 0.14, 0.17, t + i * 0.045, i % 2 ? 0.3 : -0.3)); }
  menu() { this.voice("bell", N(28), 0.045, 0.14, this.ctx?.currentTime ?? 0); }
  charge() { this.fm(220, 0.5, 0.5, 9, 0.3, 0, -160); this.burst(0.4, 0.35, 1500); }
  armour() { this.fm(540, 0.22, 1.41, 8, 0.25, 0, -370); this.burst(0.15, 0.28, 3800, "bandpass"); }
  die() { this.boom(true); this.fm(680, 1.2, 1.41, 12, 0.24, 0, -640); }
  siren() { const t = this.ctx?.currentTime ?? 0; for (let i = 0; i < 4; i++) this.fm(i % 2 ? 660 : 330, 0.28, 1, 2.5, 0.11, t + i * 0.3, i % 2 ? -240 : 240); }

  private startTitle() {
    const c = this.ctx, bus = this.musicBus;
    if (!c || !bus || !this.titleBuffer || this.titleSource || this.music !== 4) return;
    this.clearMusic();
    const source = c.createBufferSource(); source.buffer = this.titleBuffer; source.loop = true; source.connect(bus);
    this.titleSource = source; source.onended = () => { source.disconnect(); if (this.titleSource === source) this.titleSource = null; };
    source.start();
  }
  private stopTitle() { if (this.titleSource) { try { this.titleSource.stop(); } catch { /* already ended */ } } this.titleSource = null; }
  playSong(i: number) { if (this.music === i) return; this.stopSong(); this.music = i; this.step = 0; this.boss = false; this.nextT = (this.ctx?.currentTime ?? 0) + 0.05; }
  private clearMusic() { for (const source of this.musicSources) { try { source.stop(); } catch { /* already ended */ } } this.musicSources.clear(); }
  stopSong() { this.music = -1; this.clearMusic(); this.stopTitle(); }
  tick(paused = false, boss = false) {
    const c = this.ctx, song = SCORES[this.music]; if (!c || !song) return;
    if (paused !== this.paused) { this.paused = paused; this.clearMusic(); this.stopTitle(); this.nextT = c.currentTime + 0.03; }
    if (paused) return;
    if (boss !== this.boss) { this.boss = boss; this.clearMusic(); this.step = 128; this.nextT = c.currentTime + 0.03; }
    if (this.music === 4 && this.titleBuffer) { this.startTitle(); return; }
    const dt = 60 / (song.bpm + (boss ? 12 : 0)) / 4;
    if (this.nextT < c.currentTime - 0.2) this.nextT = c.currentTime;
    while (this.nextT < c.currentTime + 0.12) {
      for (const e of scoreStep(this.music, this.step, boss)) {
        const time = this.nextT + e.delay;
        if (e.instrument in SEGA_PCM) { const drum = this.drums.get(e.instrument as Drum); if (drum) this.playBuffer(drum, time, e.volume, e.pan, true, e.duration); }
        else this.voice(e.instrument as Instrument, hz(e.note), e.duration, e.volume, time, e.pan, true);
      }
      this.step++; this.nextT += dt;
    }
  }
  dispose() { this.stopSong(); const c = this.ctx; this.ctx = null; this.titleBuffer = null; this.voices.clear(); this.tones.clear(); this.impacts.clear(); this.drums.clear(); if (c) void c.close(); }
}