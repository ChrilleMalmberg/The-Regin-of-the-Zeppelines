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
  /** v3.0: song fader between the score and the music bus, so fades never touch the player's music level. */
  private songBus: GainNode | null = null;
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
      this.songBus = c.createGain(); this.songBus.gain.value = 1; this.songBus.connect(this.musicBus);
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
  private playBuffer(buffer: AudioBuffer, time: number, volume: number, pan: number, musical: boolean, duration?: number, jingle = false) {
    const c = this.ctx, bus = jingle ? this.musicBus : musical ? this.songBus : this.effectsBus;
    if (!c || !bus) return;
    const source = c.createBufferSource(), gain = c.createGain(), stereo = c.createStereoPanner();
    source.buffer = buffer; gain.gain.setValueAtTime(volume, time); stereo.pan.value = pan;
    source.connect(gain).connect(stereo).connect(bus);
    if (duration && duration < buffer.duration) { gain.gain.setValueAtTime(volume, time + Math.max(0, duration - 0.012)); gain.gain.linearRampToValueAtTime(0, time + duration); }
    if (musical) this.musicSources.add(source);
    source.onended = () => { this.musicSources.delete(source); source.disconnect(); gain.disconnect(); stereo.disconnect(); };
    source.start(time); source.stop(time + Math.min(duration ?? buffer.duration, buffer.duration));
  }
  voice(instrument: Instrument, frequency: number, duration: number, volume: number, time: number, pan = 0, musical = false, jingle = false) {
    const c = this.ctx; if (!c) return;
    const key = `${instrument}:${frequency.toFixed(2)}:${duration.toFixed(3)}`;
    let buffer = this.tones.get(key);
    if (!buffer) {
      const samples = renderFM(instrument, frequency, duration);
      buffer = c.createBuffer(1, samples.length, 22050); buffer.getChannelData(0).set(samples);
      if (this.tones.size >= 384) { const oldest = this.tones.keys().next().value; if (oldest) this.tones.delete(oldest); }
      this.tones.set(key, buffer);
    }
    this.playBuffer(buffer, time, volume, pan, musical, undefined, jingle);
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
  private lastMissile = -1;
  /** Patch 2 missile launch: rocket ignition thump and a rising hiss; the heavy launch impact plays on the first round of a salvo. */
  missileLaunch(first = false) {
    const t = this.ctx?.currentTime ?? 0; if (t - this.lastMissile < 0.06) return; this.lastMissile = t;
    if (first) this.secondaryLaunch();
    this.fm(170, 0.22, 1.5, 4, 0.09, t, 380); this.burst(0.3, 0.13, 3600, "bandpass", t, 1.2);
  }
  /** Missile hit: punchier than a cannon hit, lighter than the old warhead. */
  missileHit(boss: boolean) { const t = this.ctx?.currentTime ?? 0; this.burst(boss ? 0.32 : 0.24, 0.3, 1600, "lowpass", t); this.fm(boss ? 120 : 160, 0.25, 0.5, 9, 0.18, t, -70); }
  private lastImpact: Record<string, number> = {};
  /** v3.1: layered on top of the existing hit sound so enemy size is felt. Throttled per size class. */
  sizeImpact(size: "small" | "medium" | "large" | "boss", heavy = false) {
    const t = this.ctx?.currentTime ?? 0, gap = size === "small" ? 0.05 : size === "medium" ? 0.07 : 0.09;
    if (t - (this.lastImpact[size] ?? -1) < gap) return; this.lastImpact[size] = t;
    const k = heavy ? 1.35 : 1;
    if (size === "small") { this.burst(0.03, 0.06 * k, 4200, "highpass", t, 2); this.fm(1300, 0.03, 2.1, 2, 0.03 * k, t); }
    else if (size === "medium") { this.burst(0.06, 0.12 * k, 1900, "bandpass", t, 2.5); this.fm(520, 0.07, 1.4, 4, 0.07 * k, t, -120); }
    else if (size === "large") { this.fm(260, 0.16, 3.51, 6, 0.11 * k, t, -60); this.fm(780, 0.09, 2.76, 4, 0.05 * k, t); this.burst(0.09, 0.13 * k, 1200, "bandpass", t, 4); }
    else { this.fm(72, 0.26, 0.5, 9, 0.2 * k, t, -22); this.fm(190, 0.18, 3.53, 5, 0.09 * k, t, -40); this.burst(0.16, 0.2 * k, 700, "lowpass", t); this.burst(0.05, 0.09 * k, 3000, "bandpass", t + 0.01, 3); }
  }
  /** Rapid Fire Mode on: rising turbine whine with a bright ping. */
  rapidOn() { const t = this.ctx?.currentTime ?? 0; this.fm(300, 0.45, 2, 3, 0.1, t, 900); this.burst(0.35, 0.12, 5000, "highpass", t, 0.8); this.voice("bell", N(36), 0.2, 0.16, t + 0.05); this.voice("bell", N(43), 0.25, 0.14, t + 0.13); }
  /** Rapid meter full: short double tick so the player knows to release. */
  rapidReady() { const t = this.ctx?.currentTime ?? 0; this.voice("bell", N(31), 0.06, 0.12, t); this.voice("bell", N(38), 0.08, 0.12, t + 0.07); }
  /** Shield absorbs a hit / shatters on the third. */
  shieldHit() { const t = this.ctx?.currentTime ?? 0; this.fm(620, 0.24, 1.5, 4, 0.15, t, -260); this.burst(0.12, 0.1, 3800, "bandpass", t, 3); }
  shieldBreak() { const t = this.ctx?.currentTime ?? 0; this.burst(0.5, 0.3, 6200, "highpass", t, 1); this.fm(900, 0.5, 2.7, 6, 0.16, t, -700); for (let i = 0; i < 4; i++) this.fm(2400 + i * 520, 0.08, 3.2, 3, 0.05, t + 0.04 + i * 0.05); }
  /** Combo chime, pitch rising with the chain. */
  combo(n: number) { const t = this.ctx?.currentTime ?? 0, base = Math.min(12, n - 3) ; this.voice("bell", N(31 + base), 0.1, 0.14, t); this.voice("bell", N(38 + base), 0.16, 0.12, t + 0.06); }
  /** Rear attack warning: quick alternating alarm. */
  rearWarning() {
    const c = this.ctx, m = this.effectsBus; if (!c || !m) return;
    const t = c.currentTime;
    for (let i = 0; i < 4; i++) {
      const o = c.createOscillator(), g = c.createGain(), at = t + i * 0.16;
      o.type = "square"; o.frequency.setValueAtTime(i % 2 ? 660 : 880, at);
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.06, at + 0.01); g.gain.setValueAtTime(0.06, at + 0.11); g.gain.linearRampToValueAtTime(0.0001, at + 0.13);
      o.connect(g).connect(m); o.start(at); o.stop(at + 0.14); o.onended = () => { o.disconnect(); g.disconnect(); };
    }
  }
  /** Mission intro sounds: engine run-up, catapult launch, hangar klaxon, teletype tick. */
  engineRunUp() { const t = this.ctx?.currentTime ?? 0; this.fm(55, 2.6, 2, 3, 0.1, t, 160); this.burst(2.6, 0.08, 900, "lowpass", t, 0.6); }
  catapult() { const t = this.ctx?.currentTime ?? 0; this.burst(0.9, 0.3, 2600, "bandpass", t, 0.7); this.fm(90, 0.7, 1.5, 6, 0.18, t, 260); this.burst(1.4, 0.16, 7000, "highpass", t + 0.1, 0.5); }
  hangarHorn() { const t = this.ctx?.currentTime ?? 0; this.fm(98, 1.2, 1, 2, 0.12, t); this.fm(147, 1.2, 1, 2, 0.06, t); }
  teletype() { const t = this.ctx?.currentTime ?? 0; this.burst(0.012, 0.05, 5200, "bandpass", t, 6); }
  /** Heavy war-machine explosion: sub-bass thump with a long low rumble. */
  heavyBoom() {
    const t = this.ctx?.currentTime ?? 0;
    this.fm(44, 1.7, 0.5, 14, 0.5, t, -18); this.burst(1.9, 0.62, 520, "lowpass", t); this.burst(0.22, 0.3, 4800, "highpass", t);
    this.fm(70, 1.1, 1.41, 6, 0.22, t + 0.09, -30); this.burst(0.8, 0.25, 1400, "bandpass", t + 0.12, 0.7);
  }
  /** Final catastrophic explosion: everything at once, then aftershocks and a long rumble. */
  catastrophe() {
    const t = this.ctx?.currentTime ?? 0;
    this.nuke(); this.heavyBoom();
    for (const [at, f] of [[0.28, 60], [0.62, 52], [1.05, 46], [1.6, 40]] as const) { this.fm(f, 1.2, 0.5, 12, 0.32, t + at, -15); this.burst(0.9, 0.4, 800, "lowpass", t + at); }
    this.burst(4.2, 0.4, 240, "lowpass", t + 0.2, 0.5);
  }
  /** Short original victory melody after "Enemy Down": rising minor phrase resolving to a bright major chord. */
  victoryTune() {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + 0.03, b = 0.13, L = (inst: Instrument, semi: number, at: number, dur: number, vol: number, pan = 0) => this.voice(inst, N(semi), dur, vol, t + at * b, pan, false, true);
    const drum = (name: Drum, at: number, vol: number, dur = 0.25) => { const d = this.drums.get(name); if (d) this.playBuffer(d, t + at * b, vol, 0, false, dur, true); };
    const melody: [number, number, number][] = [[9, 0, 1], [12, 1, 1], [16, 2, 1], [21, 3, 3], [19, 6, 1], [17, 7, 1], [19, 8, 2], [24, 10, 8]];
    for (const [semi, at, len] of melody) { L("lead", semi + 12, at, len * b * 0.95, 0.15, 0.1); L("lead", semi, at, len * b * 0.9, 0.04, -0.3); }
    for (const [chord, at, len] of [[[9, 16, 21], 0, 3], [[5, 12, 17], 3, 3], [[7, 14, 19], 6, 4], [[12, 19, 24], 10, 8]] as const) {
      chord.forEach((s, i) => L("guitar", s - 12, at + i * 0.06, len * b * 0.95, i === 0 ? 0.14 : 0.09, i % 2 ? 0.6 : -0.6));
      L("bass", chord[0] - 24, at, len * b * 0.9, 0.24); drum("kick", at, 0.48); drum("tom", at + 1.5, 0.22, 0.15);
    }
    for (let i = 0; i < 4; i++) drum("snare", 8 + i * 0.5, 0.18 + i * 0.05, 0.1);
    drum("snare", 10, 0.42, 0.4); drum("clap", 10, 0.2); drum("hat", 10, 0.15, 0.7);
    [0, 7, 12, 16, 19, 24].forEach((s, i) => L("bell", s + 24, 10 + i * 0.5, 0.3, 0.05, i % 2 ? 0.5 : -0.5));
  }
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
  playSong(i: number, fadeIn = 0) {
    if (this.music === i) return; this.stopSong(); this.music = i; this.step = 0; this.boss = false; this.nextT = (this.ctx?.currentTime ?? 0) + 0.05;
    const c = this.ctx, g = this.songBus?.gain; if (!c || !g) return;
    g.cancelScheduledValues(c.currentTime);
    if (fadeIn > 0) { g.setValueAtTime(0.0001, c.currentTime); g.linearRampToValueAtTime(1, c.currentTime + fadeIn); } else g.setValueAtTime(1, c.currentTime);
  }
  /** Fade the current song to silence; the caller stops it once the fade is over. */
  fadeOutSong(seconds: number) {
    const c = this.ctx, g = this.songBus?.gain; if (!c || !g) return;
    g.cancelScheduledValues(c.currentTime); g.setValueAtTime(g.value, c.currentTime); g.linearRampToValueAtTime(0.0001, c.currentTime + seconds);
  }
  /** Boss warning: three falling two-tone klaxon blasts over a deep boom, then a rising sweep. */
  bossWarning() {
    const c = this.ctx, m = this.effectsBus; if (!c || !m) return;
    const t = c.currentTime;
    for (let i = 0; i < 3; i++) {
      const at = t + i * 0.95, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = "square"; o2.type = "sawtooth"; f.type = "lowpass"; f.frequency.value = 2200;
      o.frequency.setValueAtTime(466, at); o.frequency.setValueAtTime(349, at + 0.38);
      o2.frequency.setValueAtTime(233, at); o2.frequency.setValueAtTime(175, at + 0.38);
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.12, at + 0.03); g.gain.setValueAtTime(0.12, at + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.82);
      o.connect(f); o2.connect(f); f.connect(g).connect(m); o.start(at); o2.start(at); o.stop(at + 0.85); o2.stop(at + 0.85);
      o.onended = () => { o.disconnect(); o2.disconnect(); f.disconnect(); g.disconnect(); };
      this.fm(55, 0.9, 0.5, 10, 0.32, at, -20); this.burst(0.5, 0.25, 600, "lowpass", at);
    }
    this.burst(0.9, 0.18, 300, "bandpass", t + 2.6, 3); this.fm(110, 0.8, 2, 4, 0.12, t + 2.7, 330);
  }
  /** Overheat warning buzzer pulse. */
  heatBuzzer() {
    const c = this.ctx, m = this.effectsBus; if (!c || !m) return;
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = "square"; o.frequency.setValueAtTime(196, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.01); g.gain.setValueAtTime(0.06, t + 0.13); g.gain.linearRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(m); o.start(t); o.stop(t + 0.17); o.onended = () => { o.disconnect(); g.disconnect(); };
  }
  private lastTurret = -1;
  /** Light, throttled pop for the auto-firing turrets so they never drown out the main gun. */
  turretGun() { const t = this.ctx?.currentTime ?? 0; if (t - this.lastTurret < 0.14) return; this.lastTurret = t; this.burst(0.035, 0.07, 3200, "bandpass", t, 1.5); this.fm(420, 0.04, 1.5, 4, 0.035, t, -160); }
  /** Jammed round: dry mechanical click and rattle. */
  gunClick() { const t = this.ctx?.currentTime ?? 0; this.burst(0.03, 0.3, 5200, "highpass", t, 2); this.fm(2600, 0.04, 3.7, 3, 0.07, t); this.burst(0.05, 0.12, 1800, "bandpass", t + 0.04, 6); }
  /** Full overheat: metal clang and a long steam hiss. */
  overheat() { const t = this.ctx?.currentTime ?? 0; this.fm(310, 0.5, 3.53, 7, 0.22, t, -60); this.burst(2.6, 0.32, 7000, "highpass", t + 0.05, 0.6); this.burst(0.4, 0.22, 900, "lowpass", t); }
  /** Cannon back online after cooling. */
  cooled() { const t = this.ctx?.currentTime ?? 0; this.burst(0.05, 0.3, 1400, "bandpass", t, 4); this.voice("bell", N(31), 0.08, 0.2, t + 0.06); this.voice("bell", N(36), 0.12, 0.18, t + 0.13); }
  /** Stage clear fanfare, original: triplet pickup into a held major chord with drum roll and sparkle. */
  jingle() {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + 0.05, b = 0.16, J = (inst: Instrument, semi: number, at: number, dur: number, vol: number, pan = 0) => this.voice(inst, N(semi), dur, vol, t + at, pan, false, true);
    const drum = (name: Drum, at: number, vol: number, dur = 0.25) => { const d = this.drums.get(name); if (d) this.playBuffer(d, t + at, vol, 0, false, dur, true); };
    [7, 12, 16].forEach((s, i) => { J("lead", s, i * b, b * 0.9, 0.15, 0.1); drum("tom", i * b, 0.25, 0.14); });
    J("lead", 19, 3 * b, b * 2, 0.16, 0.1); J("lead", 17, 5 * b, b, 0.14, 0.1); J("lead", 19, 6 * b, b, 0.14, 0.1);
    J("lead", 24, 7 * b, b * 9, 0.17, 0.1); J("lead", 12, 7 * b, b * 9, 0.05, -0.3);
    for (const [chord, at, len] of [[[0, 7, 12], 0, 3], [[5, 12, 17], 3, 2], [[7, 14, 19], 5, 2], [[12, 19, 24], 7, 9]] as const) {
      chord.forEach((s, i) => J("guitar", s - 12, at * b + i * 0.008, len * b * 0.95, i === 0 ? 0.15 : 0.1, i % 2 ? 0.6 : -0.6));
      J("bass", chord[0] - 24, at * b, len * b * 0.9, 0.24);
      drum("kick", at * b, 0.5);
    }
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => J("bell", s + 24, 7 * b + i * 0.07, 0.25, 0.06, i % 2 ? 0.5 : -0.5));
    for (let i = 0; i < 6; i++) drum("snare", 5 * b + i * (b / 3), 0.2 + i * 0.03, 0.1);
    drum("snare", 7 * b, 0.44, 0.4); drum("clap", 7 * b, 0.2); drum("hat", 7 * b, 0.16, 0.6);
  }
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