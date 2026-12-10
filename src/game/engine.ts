// The Reign of the Zeppelines: 16-bit WW2 dieselpunk side-scrolling shoot 'em up (canvas 2D + WebAudio FM synth).
import { SHIPS, DIFFS, STAGES, UK, MEDIUM, SPECIAL_FRAMES, NUKE_FRAMES, enemyShotSpeed, armourAfterHit, type Ship, type Diff, type ShipId } from "./config";

import { RENDER_SCALE, FIRE, METAL, drawCraft, impactProfile } from "./visuals";

export const W = 480;
export const H = 270;

type Vec = { x: number; y: number };
type Bullet = Vec & { vx: number; vy: number; dmg: number; r: number; kind: "shot" | "laser" | "missile" | "charge" | "enemy"; color: string; dead: boolean; arc?: boolean; hits?: Set<Enemy> };
type Kind = "plane" | "bomber" | "balloon" | "zeppelin" | "v2" | "flak" | "ship" | "boat" | "boss";
type Enemy = Vec & { kind: Kind; hp: number; maxHp: number; t: number; r: number; baseY: number; vx: number; vy: number; score: number; fire: number; drop: boolean; hitFlash?: number };
type Particle = Vec & { vx: number; vy: number; life: number; max: number; color: string; size: number };
type Blast = Vec & { life: number; max: number; scale: number };
type Capsule = Vec & { t: number; blue: boolean };

const SLOTS = ["SPEED", "MISSILE", "DOUBLE", "CANNON", "OPTION", "?"] as const;
const STAGE_LEN = 3000;
const groundY = (stage: number) => (stage === 1 ? H - 30 : H - 24);

const KEYS: Record<string, string> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right", Space: "fire", KeyZ: "fire", KeyJ: "fire",
  KeyX: "power", KeyK: "power", ShiftLeft: "power", ShiftRight: "power",
  KeyC: "special", KeyL: "special", Backspace: "back",
  KeyP: "pause", Escape: "pause", Enter: "start", KeyM: "mute",
};

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const N = (semi: number) => 440 * Math.pow(2, (semi - 9) / 12);

// --- FM synth, Mega Drive flavoured, plus noise-based WW2 guns -----------------------
class Audio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  noiseBuf: AudioBuffer | null = null;
  muted = false;
  music = -1; step = 0; nextT = 0;
  ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext(); this.master = this.ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(this.ctx.destination);
      const b = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = b;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.5; }
  fm(freq: number, dur: number, ratio: number, index: number, vol: number, at = 0, slide = 0, wave: OscillatorType = "sine") {
    const c = this.ctx, m = this.master; if (!c || !m) return;
    const t = at || c.currentTime;
    const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    car.type = wave; car.frequency.setValueAtTime(freq, t); mod.frequency.setValueAtTime(freq * ratio, t);
    if (slide) { car.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur); mod.frequency.exponentialRampToValueAtTime(Math.max(20, (freq + slide) * ratio), t + dur); }
    mg.gain.setValueAtTime(freq * index, t); mg.gain.exponentialRampToValueAtTime(freq * index * 0.2 + 1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mod.connect(mg).connect(car.frequency); car.connect(g).connect(m);
    car.start(t); mod.start(t); car.stop(t + dur + 0.02); mod.stop(t + dur + 0.02);
  }
  // filtered noise burst with a sharp attack: the body of gunfire and explosions
  burst(dur: number, vol: number, freq: number, type: BiquadFilterType = "lowpass", at = 0, q = 0.8) {
    const c = this.ctx, m = this.master, buf = this.noiseBuf; if (!c || !m || !buf) return;
    const t = at || c.currentTime;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.buffer = buf; s.connect(f).connect(g).connect(m); s.start(t, Math.random() * 0.8, dur + 0.02);
  }
  gun(id: ShipId, heavy: boolean) {
    const t = this.ctx?.currentTime ?? 0, v = 0.6 + Math.random() * 0.25; // slight round-to-round variation
    if (id === "uk") { this.burst(0.045, 0.32 * v, 2600, "bandpass", t, 1.2); this.burst(0.02, 0.2 * v, 6000, "highpass", t); this.fm(190, 0.035, 0.5, 3, 0.12 * v, t, -80); }
    else if (id === "us") { this.burst(0.07, 0.4 * v, 1500, "bandpass", t, 1); this.burst(0.025, 0.18 * v, 5000, "highpass", t); this.fm(110, 0.06, 0.5, 4, 0.22 * v, t, -60); }
    else { this.burst(0.16, 0.5 * v, 700, "lowpass", t); this.fm(70, 0.14, 0.5, 6, 0.35 * v, t, -40); this.burst(0.04, 0.2, 3000, "bandpass", t + 0.01); }
    if (heavy) this.fm(60, 0.09, 0.5, 5, 0.2, t, -30);
  }
  lastHit = -1;
  hit(boss = false, heavy = false) {
    const t = this.ctx?.currentTime ?? 0;
    if (t - this.lastHit < (boss ? 0.055 : 0.085)) return;
    this.lastHit = t;
    const profile = impactProfile(boss, heavy);
    this.burst(profile.duration, boss ? 0.34 : 0.18, boss ? 1500 : 3800, "bandpass");
    this.fm(profile.pitch, profile.duration, boss ? 2.73 : 1.41, boss ? 7 : 3, boss ? 0.22 : 0.1, t, -profile.pitch * 0.65);
    if (boss) { this.burst(0.045, 0.2, 6500, "highpass", t); this.fm(880, 0.12, 1.47, 2, 0.08, t, -480); }
  }
  boom(big: boolean) { const t = this.ctx?.currentTime ?? 0; this.burst(big ? 1.3 : 0.45, big ? 0.9 : 0.5, big ? 600 : 1300, "lowpass", t); this.fm(big ? 55 : 120, big ? 0.9 : 0.3, 0.5, 8, 0.35, t, -40); }
  nuke() { const t = this.ctx?.currentTime ?? 0; this.burst(2.6, 1, 400, "lowpass", t); this.fm(40, 2.4, 0.5, 10, 0.5, t, -20); this.burst(0.4, 0.6, 2000, "bandpass", t); }
  capsule() { this.fm(N(24), 0.08, 2, 1.5, 0.12, 0); this.fm(N(31), 0.12, 2, 1.5, 0.12, (this.ctx?.currentTime ?? 0) + 0.07); }
  power() { const t = this.ctx?.currentTime ?? 0; [12, 16, 19, 24].forEach((s, i) => this.fm(N(s + 12), 0.1, 1, 2, 0.12, t + i * 0.05, 0, "square")); }
  menu() { this.fm(N(28), 0.06, 2, 1, 0.1, 0, 0, "square"); }
  charge() { this.fm(160, 0.5, 0.5, 6, 0.3, 0, -100, "sawtooth"); this.burst(0.4, 0.4, 500); }
  armour() { this.fm(420, 0.25, 1.41, 6, 0.2, 0, -250, "square"); this.burst(0.15, 0.3, 2500, "bandpass"); }
  die() { this.burst(1.4, 0.8, 900); this.fm(400, 1.2, 1.41, 10, 0.25, 0, -360); }
  siren() { const t = this.ctx?.currentTime ?? 0; this.fm(300, 1.4, 1, 0.5, 0.08, t, 300, "sawtooth"); this.fm(600, 1.4, 1, 0.5, 0.06, t + 1.4, -300, "sawtooth"); }

  // music sequencer: 16th steps. 0-3 stages (U.N. Squadron style drive), 4 title march
  songs: { bpm: number; bass: (number | null)[]; lead: (number | null)[]; kick: string; snare: string }[] = [
    { bpm: 150, // London: heroic driving
      bass: [-15, -15, -3, -15, -15, -3, -15, -8, -17, -17, -5, -17, -17, -5, -10, -12, -19, -19, -7, -19, -19, -7, -19, -12, -20, -20, -8, -20, -17, -15, -13, -12],
      lead: [9, null, 12, null, 16, null, 14, 12, 14, null, 17, null, 21, null, 19, 17, 16, null, 14, null, 12, null, 14, 16, 17, null, 16, 14, 12, null, 11, null],
      kick: "x...x...x...x...x...x...x...x.x.", snare: "....x.......x.......x.......x..x" },
    { bpm: 132, // Norway: cold, brooding
      bass: [-15, null, -15, -3, -15, null, -15, -8, -17, null, -17, -5, -17, null, -10, -12, -19, null, -19, -7, -19, null, -19, -12, -20, null, -20, -8, -17, null, -15, -13],
      lead: [9, null, null, 12, null, 16, null, 14, 12, null, null, null, 9, null, 7, null, 5, null, null, 9, null, 12, null, 10, 8, null, 7, null, 4, null, null, null],
      kick: "x.......x.......x.......x...x...", snare: "....x.......x.......x.......x..x" },
    { bpm: 156, // Paris: fast pursuit
      bass: [-12, -12, 0, -12, -12, 0, -12, -10, -12, -12, 0, -12, -9, -8, -7, -5, -14, -14, -2, -14, -14, -2, -14, -12, -15, -15, -3, -15, -13, -12, -10, -8],
      lead: [12, null, 15, null, 17, null, 19, 17, 15, null, 12, null, 10, null, 12, null, 14, null, 17, null, 19, null, 22, 21, 19, null, 17, null, 15, 14, 12, null],
      kick: "x..xx...x..xx...x..xx...x..x.xx.", snare: "....x.......x.......x.......xxxx" },
    { bpm: 128, // Berlin: grim martial
      bass: [-15, null, -8, null, -15, null, -8, null, -20, null, -13, null, -20, null, -13, null, -16, null, -9, null, -16, null, -9, null, -15, null, -10, null, -8, null, -4, null],
      lead: [9, 9, 12, null, 16, 16, 15, 12, 11, null, 8, null, 4, null, 8, 11, 12, 12, 15, null, 16, 17, 20, null, 21, null, 17, 16, 15, null, 12, null],
      kick: "x...x...x...x...x...x...x...x...", snare: "..x...xx..x...x...x...xx..x.xxxx" },
    { bpm: 112, // title: slow war march
      bass: [-15, null, null, null, -15, null, -10, null, -13, null, null, null, -13, null, -8, null, -17, null, null, null, -17, null, -12, null, -20, null, -15, null, -16, null, -20, null],
      lead: [9, null, null, 9, 12, null, 16, null, 14, null, null, 12, 11, null, null, null, 12, null, null, 12, 16, null, 19, null, 17, null, 16, null, 15, null, null, null],
      kick: "x.......x.......x.......x...x.x.", snare: "....x.xx....x.......x.xx....xxxx" },
  ];
  playSong(i: number) { if (this.music === i) return; this.music = i; this.step = 0; this.nextT = (this.ctx?.currentTime ?? 0) + 0.05; }
  stopSong() { this.music = -1; }
  tick() {
    const c = this.ctx; const song = this.songs[this.music]; if (!c || !song) return;
    const dt = 60 / song.bpm / 4;
    if (this.nextT < c.currentTime - 0.2) this.nextT = c.currentTime;
    while (this.nextT < c.currentTime + 0.12) {
      const i = this.step % 32, t = this.nextT;
      const b = song.bass[i]; if (b !== null && b !== undefined) this.fm(N(b), dt * 1.8, 1, 2.2, 0.15, t, 0, "sawtooth");
      const l = song.lead[i]; if (l !== null && l !== undefined) { this.fm(N(l), dt * 2.6, 2, 1.2, 0.065, t, 0, "square"); this.fm(N(l) * 1.006, dt * 2.6, 3, 0.8, 0.04, t); }
      if (song.kick[i] === "x") this.fm(140, 0.12, 0.5, 4, 0.33, t, -90);
      if (song.snare[i] === "x") this.burst(0.12, 0.3, 4000, "highpass", t);
      if (i % 2 === 0) this.burst(0.03, 0.06, 9000, "highpass", t);
      this.step++; this.nextT += dt;
    }
  }
}

export class Game {
  ctx: CanvasRenderingContext2D;
  input = new Set<string>();
  au = new Audio();
  state: "title" | "select" | "diff" | "intro" | "play" | "pause" | "over" | "win" = "title";
  shipSel = 0; diffSel = 1;
  ship: Ship = UK; diff: Diff = MEDIUM;
  player = { x: 70, y: H / 2, inv: 0, alive: true, respawn: 0 };
  hp = 3;
  special = 0; specialT = 0; nukeT = 0;
  cursor = -1; speed = 0; missile = false; weapon: "shot" | "double" | "laser" = "shot"; options = 0; shield = 0;
  lives = 3; score = 0; hi = 0; stage = 0;
  charge = 0; cool = 0; mcool = 0; firePrev = false;
  bullets: Bullet[] = []; enemies: Enemy[] = []; parts: Particle[] = []; caps: Capsule[] = [];
  trail: Vec[] = [];
  scroll = 0; time = 0; spawnT = 0; bossOn = false; shake = 0; flash = 0; introT = 0;
  blasts: Blast[] = [];
  raf = 0; last = 0;

  constructor(public canvas: HTMLCanvasElement) {
    const c = canvas.getContext("2d");
    if (!c) throw new Error("Canvas not supported");
    this.canvas.width = W * RENDER_SCALE; this.canvas.height = H * RENDER_SCALE;
    this.ctx = c; c.imageSmoothingEnabled = false;
    this.hi = Number(localStorage.getItem("starlance-hi") ?? 0) || 0;
  }

  start() { window.addEventListener("keydown", this.kd); window.addEventListener("keyup", this.ku); this.last = performance.now(); this.raf = requestAnimationFrame(this.loop); }
  stop() { cancelAnimationFrame(this.raf); window.removeEventListener("keydown", this.kd); window.removeEventListener("keyup", this.ku); this.au.stopSong(); }

  kd = (e: KeyboardEvent) => {
    const k = KEYS[e.code]; if (!k) return;
    e.preventDefault(); this.au.ensure();
    if (e.repeat) return;
    this.press(k);
    this.input.add(k);
  };
  ku = (e: KeyboardEvent) => { const k = KEYS[e.code]; if (k) this.input.delete(k); };

  // one-shot button presses (keyboard and controller share this)
  press(k: string) {
    if (k === "mute") { this.au.toggleMute(); return; }
    const s = this.state;
    if (s === "title") { if (k === "start" || k === "fire") { this.state = "select"; this.au.menu(); this.au.playSong(4); } return; }
    if (s === "select") {
      if (k === "left" || k === "up") { this.shipSel = (this.shipSel + 2) % 3; this.au.menu(); }
      if (k === "right" || k === "down") { this.shipSel = (this.shipSel + 1) % 3; this.au.menu(); }
      if (k === "fire" || k === "start") { this.state = "diff"; this.au.power(); }
      if (k === "back" || k === "power") this.state = "title";
      return;
    }
    if (s === "diff") {
      if (k === "up" || k === "left") { this.diffSel = (this.diffSel + 2) % 3; this.au.menu(); }
      if (k === "down" || k === "right") { this.diffSel = (this.diffSel + 1) % 3; this.au.menu(); }
      if (k === "fire" || k === "start") this.reset();
      if (k === "back" || k === "power") this.state = "select";
      return;
    }
    if (s === "over" || s === "win") { if (k === "start" || k === "fire") { this.state = "title"; this.au.playSong(4); } return; }
    if ((k === "pause" || k === "start") && (s === "play" || s === "pause")) { this.state = s === "play" ? "pause" : "play"; return; }
    if (s !== "play") return;
    if (k === "power") this.activatePower();
    if (k === "special") this.activateSpecial();
  }

  padPrev = new Set<string>();
  padHeld = new Set<string>();
  pollPad() {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    const now = new Set<string>();
    for (const gp of pads) {
      if (!gp) continue;
      const b = (i: number) => gp.buttons[i]?.pressed ?? false;
      const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0, dz = 0.35;
      if (b(12) || ay < -dz) now.add("up");
      if (b(13) || ay > dz) now.add("down");
      if (b(14) || ax < -dz) now.add("left");
      if (b(15) || ax > dz) now.add("right");
      if (b(0) || b(2) || b(7)) now.add("fire");
      if (b(1) || b(3)) now.add("power");
      if (b(5) || b(4) || b(6)) now.add("special");
      if (b(9)) now.add("start");
      if (b(8)) now.add("mute");
    }
    if (now.size) this.au.ensure();
    for (const k of now) if (!this.padPrev.has(k)) this.press(k);
    for (const k of ["up", "down", "left", "right", "fire"]) {
      if (now.has(k)) { this.input.add(k); this.padHeld.add(k); }
      else if (this.padHeld.has(k)) { this.input.delete(k); this.padHeld.delete(k); }
    }
    this.padPrev = now;
  }

  reset() {
    this.ship = SHIPS[this.shipSel] ?? UK; this.diff = DIFFS[this.diffSel] ?? MEDIUM;
    this.lives = this.diff.lives; this.score = 0; this.stage = 0; this.losePowers();
    this.beginStage();
  }
  losePowers() { this.cursor = -1; this.speed = 0; this.missile = false; this.weapon = "shot"; this.options = 0; this.shield = 0; }
  beginStage() {
    this.state = "intro"; this.introT = 170;
    this.blasts = []; this.bullets = []; this.enemies = []; this.parts = []; this.caps = []; this.trail = [];
    this.player = { x: 70, y: H / 2, inv: 120, alive: true, respawn: 0 };
    this.hp = this.ship.hp; this.special = this.ship.charges; this.specialT = 0; this.nukeT = 0;
    this.scroll = 0; this.spawnT = 60; this.bossOn = false; this.input.clear();
    this.au.playSong(this.stage); if (this.stage === 0) this.au.siren();
  }

  loop = (now: number) => {
    let dt = (now - this.last) / 16.667; this.last = now;
    if (dt > 3) dt = 3;
    this.au.tick();
    this.pollPad();
    if (this.state === "intro") { this.introT -= dt; this.time += dt; this.scroll += 1.1 * dt; if (this.introT <= 0) this.state = "play"; }
    else if (this.state === "play") this.update(dt);
    else if (this.state !== "pause") { this.time += dt * 0.5; this.scroll += 0.6 * dt; }
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  cloaked() { return this.ship.special === "cloak" && this.specialT > 0; }
  fury() { return this.ship.special === "fury" && this.specialT > 0; }

  update(dt: number) {
    this.time += dt; this.scroll += (this.bossOn ? 0.4 : 1.1) * dt;
    const p = this.player, inp = this.input, gy = groundY(this.stage);
    if (this.shake > 0) this.shake -= dt; if (this.flash > 0) this.flash -= dt;
    if (this.specialT > 0) this.specialT -= dt;
    if (this.nukeT > 0) {
      this.nukeT -= dt;
      for (const e of this.enemies) if (e.kind !== "boss" && e.hp > 0) { e.hp = 0; this.kill(e); }
      this.bullets = this.bullets.filter((b) => b.kind !== "enemy");
    }

    if (p.alive) {
      const sp = (this.ship.speed + this.speed * 0.45) * dt;
      if (inp.has("up")) p.y -= sp; if (inp.has("down")) p.y += sp;
      if (inp.has("left")) p.x -= sp; if (inp.has("right")) p.x += sp;
      // screen edges just stop the craft, they never hurt it
      p.x = Math.max(16, Math.min(W - 22, p.x));
      p.y = Math.max(22, Math.min(gy - 8, p.y));
      if (p.inv > 0) p.inv -= dt;
      const lastT = this.trail[0];
      if (!lastT || Math.abs(lastT.x - p.x) + Math.abs(lastT.y - p.y) > 0.5) { this.trail.unshift({ x: p.x, y: p.y }); if (this.trail.length > 80) this.trail.pop(); }

      const fire = inp.has("fire");
      this.cool -= dt; this.mcool -= dt;
      if (fire) {
        this.charge = Math.min(70, this.charge + dt);
        if (this.cool <= 0) { this.shoot(); this.cool = (this.weapon === "laser" ? this.ship.rate * 0.8 : this.ship.rate) * (this.fury() ? 0.5 : 1); }
      } else if (this.firePrev && this.charge >= 50) {
        this.bullets.push({ x: p.x + 14, y: p.y, vx: 7, vy: 0, dmg: 6 * this.ship.dmg, r: 12, kind: "charge", color: "#ffd23d", dead: false, hits: new Set() });
        this.au.charge(); this.shake = 6;
      }
      if (!fire) this.charge = 0;
      this.firePrev = fire;
    } else {
      p.respawn -= dt;
      if (p.respawn <= 0) {
        if (this.lives <= 0) { this.state = "over"; this.au.stopSong(); this.au.fm(300, 1.5, 1, 4, 0.2, 0, -250, "sawtooth"); return; }
        p.alive = true; p.x = 70; p.y = H / 2; p.inv = 150; this.trail = []; this.hp = this.ship.hp;
      }
    }

    this.spawn(dt);

    for (const b of this.bullets) {
      if (b.kind === "missile") {
        if (b.y >= gy - 4) { b.y = gy - 4; b.vy = 0; b.vx = 3.2; } else { b.vy = Math.min(3, b.vy + 0.15 * dt); }
      }
      if (b.arc) b.vy += 0.03 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
    }

    for (const e of this.enemies) this.updateEnemy(e, dt);

    for (const b of this.bullets) {
      if (b.kind === "enemy" || b.dead) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0 || b.hits?.has(e)) continue;
        const rx = b.kind === "laser" ? 14 : b.r;
        const ry = e.kind === "ship" || e.kind === "boss" ? e.r * 0.8 : e.r;
        if (Math.abs(b.x - e.x) < rx + e.r && Math.abs(b.y - e.y) < b.r + ry) {
          e.hp -= b.dmg; e.hitFlash = 6;
          const boss = e.kind === "boss", heavy = b.kind === "charge" || b.kind === "missile";
          this.spark(b.x, b.y, boss, heavy);
          this.au.hit(boss, heavy);
          if (boss) { this.shake = Math.max(this.shake, heavy ? 5 : 2); }
          if (b.hits) b.hits.add(e); else b.dead = true;
          if (e.hp <= 0) this.kill(e);
          if (!b.hits) break;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead && b.x > -30 && b.x < W + 30 && b.y > -30 && b.y < H + 20);

    if (p.alive && p.inv <= 0 && !this.cloaked()) {
      let hit = false; const hr = this.ship.hitR;
      for (const b of this.bullets) if (b.kind === "enemy" && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 < (b.r + hr) ** 2) { b.dead = true; hit = true; }
      for (const e of this.enemies) {
        const big = e.kind === "zeppelin" || e.kind === "boss" || e.kind === "ship" || e.kind === "bomber";
        if (e.hp > 0 && Math.abs(e.x - p.x) < e.r + hr + 2 && Math.abs(e.y - p.y) < e.r * (big ? 0.55 : 1) + hr) { hit = true; if (!big) { e.hp = 0; this.kill(e); } }
      }
      if (hit) this.hurt();
    }
    for (const u of this.caps) {
      u.x -= 0.9 * dt; u.t += dt;
      if (p.alive && Math.abs(u.x - p.x) < 13 && Math.abs(u.y - p.y) < 13) {
        u.x = -99; this.score += 100; this.au.capsule();
        if (u.blue) { for (const e of this.enemies) if (e.kind !== "boss" && e.kind !== "zeppelin") { e.hp = 0; this.kill(e); } this.flash = 10; }
        else this.cursor = (this.cursor + 1) % SLOTS.length;
      }
    }
    this.caps = this.caps.filter((u) => u.x > -20);
    this.enemies = this.enemies.filter((e) => e.hp > 0 && e.x > -100 && e.y < H + 60 && e.y > -60);

    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.95; q.vy *= 0.95; q.life -= dt; }
    for (const blast of this.blasts) blast.life -= dt;
    this.blasts = this.blasts.filter((blast) => blast.life > 0);
    this.parts = this.parts.filter((q) => q.life > 0);
    if (this.parts.length > 900) this.parts.splice(0, this.parts.length - 900);
  }

  activatePower() {
    const s = SLOTS[this.cursor]; if (!s) return;
    let ok = true;
    if (s === "SPEED") { if (this.speed < 5) this.speed++; else ok = false; }
    else if (s === "MISSILE") { if (!this.missile) this.missile = true; else ok = false; }
    else if (s === "DOUBLE") { if (this.weapon !== "double") this.weapon = "double"; else ok = false; }
    else if (s === "CANNON") { if (this.weapon !== "laser") this.weapon = "laser"; else ok = false; }
    else if (s === "OPTION") { if (this.options < 4) this.options++; else ok = false; }
    else { if (this.shield <= 0) this.shield = 5; else ok = false; }
    if (ok) { this.cursor = -1; this.au.power(); }
  }

  activateSpecial() {
    if (this.special <= 0 || !this.player.alive || this.specialT > 0 || this.nukeT > 0) return;
    this.special--;
    if (this.ship.special === "nuke") {
      this.nukeT = NUKE_FRAMES; this.flash = 30; this.shake = 40; this.au.nuke();
      for (const e of this.enemies) if (e.kind === "boss") { e.hp -= e.maxHp * 0.12; if (e.hp <= 0) this.kill(e); }
    } else { this.specialT = SPECIAL_FRAMES; this.au.power(); this.au.siren(); }
  }

  optionPos(i: number): Vec | undefined { return this.trail[Math.min(this.trail.length - 1, (i + 1) * 16)]; }

  shoot() {
    const p = this.player, d = this.ship.dmg, z = this.ship.id === "de";
    const tracer = z ? "#ffb347" : "#fff6b0";
    const sources: Vec[] = [{ x: p.x + (z ? 22 : 14), y: p.y + (z ? 3 : 0) }];
    for (let i = 0; i < this.options; i++) { const o = this.optionPos(i); if (o) sources.push({ x: o.x + 6, y: o.y }); }
    sources.forEach((s, idx) => {
      const jit = (Math.random() - 0.5) * 0.25; // machine-gun spray
      if (this.weapon === "laser") this.bullets.push({ x: s.x + 8, y: s.y, vx: 10, vy: 0, dmg: d * 0.9, r: 3, kind: "laser", color: "#ffd060", dead: false, hits: new Set() });
      else {
        this.bullets.push({ x: s.x, y: s.y + (idx === 0 && !z ? ((this.time | 0) % 2 ? -2 : 2) : 0), vx: 8.5, vy: jit, dmg: d, r: z ? 4 : 3, kind: "shot", color: tracer, dead: false });
        if (this.weapon === "double") this.bullets.push({ x: s.x, y: s.y, vx: 6, vy: -6, dmg: d, r: 3, kind: "shot", color: tracer, dead: false });
      }
      if (this.fury() && idx === 0) this.bullets.push({ x: p.x - 14, y: p.y, vx: -8, vy: jit, dmg: d, r: 3, kind: "shot", color: "#ff9d3d", dead: false });
      if (this.missile && this.mcool <= 0) this.bullets.push({ x: s.x - 4, y: s.y + 4, vx: 1.2, vy: 1, dmg: 2 * d, r: 4, kind: "missile", color: "#ff9d3d", dead: false });
    });
    if (this.missile && this.mcool <= 0) this.mcool = 28;
    this.au.gun(this.ship.id, this.weapon === "laser");
    this.parts.push({ x: p.x + (z ? 24 : 16), y: p.y + (z ? 3 : 0), vx: 0, vy: 0, life: 2, max: 2, color: "#fff8d0", size: 3 });
  }

  spawn(dt: number) {
    if (this.bossOn) return;
    if (this.scroll > STAGE_LEN) {
      this.bossOn = true;
      const hp = ([240, 320, 380, 480][this.stage] ?? 300) * this.diff.enemyHp;
      this.mk("boss", W + 100, this.stage === 1 ? groundY(1) - 22 : H / 2, hp, 32, 20000, false);
      this.au.siren();
      return;
    }
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const prog = this.scroll / STAGE_LEN, st = this.stage, gy = groundY(st);
    this.spawnT = Math.max(34, 92 - prog * 30 - st * 6) * this.diff.spawn;
    const r = Math.random(), y = 40 + Math.random() * (gy - 100);
    const noZep = !this.enemies.some((e) => e.kind === "zeppelin");
    if (st === 0) { // London
      if (r < 0.4) this.wave("plane", y, 2);
      else if (r < 0.58) for (let i = 0; i < 3; i++) this.mk("balloon", W + 20 + i * 50, 40 + Math.random() * 110, 6, 10, 200, i === 2);
      else if (r < 0.74) this.mk("bomber", W + 30, 40 + Math.random() * 90, 14, 16, 800, true);
      else if (r < 0.88 || !noZep || prog < 0.2) this.mk("flak", W + 20, gy - 8, 8, 10, 300, Math.random() < 0.4);
      else this.mk("zeppelin", W + 70, 50 + Math.random() * 60, 40, 34, 2000, true);
    } else if (st === 1) { // Norway
      if (r < 0.38) this.wave("plane", y, 2);
      else if (r < 0.58) this.mk("ship", W + 50, gy - 6, 26, 30, 1500, true);
      else if (r < 0.8) for (let i = 0; i < 2; i++) this.mk("boat", W + 20 + i * 40, gy - 3, 5, 9, 300, i === 1);
      else if (noZep && prog > 0.15) this.mk("zeppelin", W + 70, 50 + Math.random() * 50, 44, 34, 2000, true);
      else this.mk("bomber", W + 30, 40 + Math.random() * 80, 14, 16, 800, true);
    } else if (st === 2) { // Paris
      if (r < 0.42) this.wave("plane", y, 2, 6);
      else if (r < 0.6) this.mk("flak", W + 20, gy - 8, 9, 10, 300, Math.random() < 0.4);
      else if (r < 0.78) this.mk("bomber", W + 30, 40 + Math.random() * 90, 16, 16, 800, true);
      else if (r < 0.9 || !noZep) for (let i = 0; i < 2; i++) this.mk("balloon", W + 20 + i * 60, 50 + Math.random() * 90, 6, 10, 200, false);
      else this.mk("zeppelin", W + 70, 50 + Math.random() * 60, 46, 34, 2000, true);
    } else { // Berlin
      if (r < 0.36) this.wave("plane", y, 3, 6);
      else if (r < 0.56) this.mk("v2", 160 + Math.random() * 280, gy, 3, 7, 400, false);
      else if (r < 0.74) this.mk("flak", W + 20, gy - 8, 10, 10, 300, Math.random() < 0.4);
      else if (noZep && prog > 0.1) this.mk("zeppelin", W + 70, 50 + Math.random() * 60, 50, 34, 2000, true);
      else this.mk("bomber", W + 30, 40 + Math.random() * 90, 18, 16, 800, true);
    }
  }
  wave(kind: Kind, y: number, hp: number, n = 5) { for (let i = 0; i < n; i++) this.mk(kind, W + 20 + i * 24, y, hp, 8, 100, i === n - 1); }
  mk(kind: Kind, x: number, y: number, hp: number, r: number, score: number, drop: boolean) {
    const h = kind === "boss" ? hp : Math.max(1, Math.round(hp * this.diff.enemyHp));
    this.enemies.push({ kind, x, y, baseY: y, hp: h, maxHp: h, t: Math.random() * 6, r, vx: 0, vy: 0, score, fire: (60 + Math.random() * 80) * this.diff.fireDelay, drop });
  }

  updateEnemy(e: Enemy, dt: number) {
    e.hitFlash = Math.max(0, (e.hitFlash ?? 0) - dt);
    e.t += dt; const p = this.player, gy = groundY(this.stage);
    const aim = () => Math.atan2(p.y - e.y, p.x - e.x);
    if (e.kind === "plane") { e.x -= 2.3 * dt; e.y = e.baseY + Math.sin(e.t * 0.05) * 22 + (e.x < W * 0.5 ? (p.y - e.y) * 0.01 : 0); }
    else if (e.kind === "bomber") { e.x -= (e.x > W - 140 ? 1.2 : 0.55) * dt; e.y = e.baseY + Math.sin(e.t * 0.02) * 6; }
    else if (e.kind === "balloon") { e.x -= 1.1 * dt; e.y = e.baseY + Math.sin(e.t * 0.03) * 4; }
    else if (e.kind === "flak" || e.kind === "ship") { e.x -= 1.1 * dt; e.y = e.baseY + (e.kind === "ship" ? Math.sin(e.t * 0.05) : 0); }
    else if (e.kind === "boat") { e.x -= 1.8 * dt; e.y = e.baseY + Math.sin(e.t * 0.2) * 0.6; if (Math.random() < 0.4) this.parts.push({ x: e.x + 10, y: e.y + 2, vx: 0.5, vy: -0.2, life: 14, max: 14, color: "#d8e8f0", size: 2 }); }
    else if (e.kind === "zeppelin") { if (e.x > W - 120) e.x -= 0.9 * dt; else e.x -= 0.25 * dt; e.y = e.baseY + Math.sin(e.t * 0.015) * 10; }
    else if (e.kind === "v2") {
      if (e.t < 80) { e.vy = Math.max(-3.2, e.vy - 0.1 * dt); e.y += e.vy * dt; e.vx = 0; if (e.y > gy) e.y = gy; }
      else { if (e.vx === 0) { const a = aim(), s = 2.4 * this.diff.bulletSpeed; e.vx = Math.cos(a) * s; e.vy = Math.sin(a) * s; this.au.fm(300, 0.3, 2, 3, 0.06, 0, 300); } e.x += e.vx * dt; e.y += e.vy * dt; }
      if (Math.random() < 0.6) this.parts.push({ x: e.x, y: e.y + (e.t < 80 ? 8 : 0), vx: (Math.random() - 0.5) * 0.4, vy: 0.4, life: 22, max: 22, color: Math.random() < 0.5 ? "#c8c8c8" : "#ffb347", size: 3 });
      return;
    } else { // boss
      if (e.x > W - (this.stage === 3 ? 120 : 100)) e.x -= 0.7 * dt;
      if (this.stage === 1) e.y = e.baseY + Math.sin(e.t * 0.04) * 1.5;
      else e.y = H / 2 - 10 + Math.sin(e.t * 0.016) * (this.stage === 2 ? 45 : 60);
      if (this.stage === 1 && Math.random() < 0.3) this.parts.push({ x: e.x + 10, y: e.y - 40, vx: 0.6, vy: -0.6, life: 40, max: 40, color: "#3a3a3a", size: 4 });
    }
    e.fire -= dt;
    if (e.fire > 0 || e.x > W - 4 || !p.alive || this.nukeT > 0) return;
    const s = enemyShotSpeed(this.stage, this.diff), fd = this.diff.fireDelay;
    const shot = (a: number, c = "#ff6b3d", sp = s, ox = -e.r * 0.5, oy = 0) => this.bullets.push({ x: e.x + ox, y: e.y + oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: 1, r: 3, kind: "enemy", color: c, dead: false });
    const flak = (ox: number, oy: number) => { const a = -Math.PI / 2 - 0.4 - Math.random() * 0.6; this.bullets.push({ x: e.x + ox, y: e.y + oy, vx: Math.cos(a) * s * 1.8, vy: Math.sin(a) * s * 1.8, dmg: 1, r: 3, kind: "enemy", color: "#ffd23d", dead: false, arc: true }); };
    if (e.kind === "boss") {
      const phase = Math.floor(e.t / 240) % 3, a = aim();
      if (this.stage === 1) { if (phase === 2) for (let i = 0; i < 4; i++) flak(-40 + i * 24, -24); else for (let i = 0; i < 3; i++) shot(a + (i - 1) * 0.14, "#ff3d3d", s * 1.2, -50, -18); }
      else if (phase === 0) for (let i = -2; i <= 2; i++) shot(Math.PI + i * 0.22);
      else if (phase === 1) for (let i = 0; i < 3; i++) shot(a + (i - 1) * 0.14, "#ff3d3d", s * 1.2);
      else for (let i = 0; i < 10; i++) shot((i / 10) * Math.PI * 2 + e.t * 0.05, "#ffd23d", s, 0);
      if (this.stage === 3 && Math.random() < 0.35) this.mk("v2", e.x - 20, e.y + 20, 3, 7, 400, false);
      if (this.stage === 2 && Math.random() < 0.25) this.wave("plane", e.y, 2, 3);
      e.fire = (e.hp < e.maxHp / 2 ? 42 : 60) * fd;
    } else if (e.kind === "zeppelin") { for (let i = 0; i < 3; i++) shot(aim() + (i - 1) * 0.25); e.fire = 95 * fd; }
    else if (e.kind === "flak") { flak(0, -8); e.fire = 80 * fd; this.au.burst(0.08, 0.1, 900); }
    else if (e.kind === "ship") { flak(-10, -14); flak(10, -14); e.fire = 110 * fd; this.au.burst(0.1, 0.12, 700); }
    else if (e.kind === "balloon") e.fire = 9999;
    else if (e.kind === "plane") { if (Math.random() < 0.25) shot(aim()); e.fire = 120 * fd; }
    else { shot(aim()); e.fire = (130 + Math.random() * 50) * fd; }
  }

  kill(e: Enemy) {
    this.score += e.score;
    if (this.score > this.hi) { this.hi = this.score; localStorage.setItem("starlance-hi", String(this.hi)); }
    const big = e.kind === "boss" || e.kind === "zeppelin" || e.kind === "ship" || e.kind === "bomber";
    this.explode(e.x, e.y, big ? 3 : 1);
    if (e.kind === "boss") for (let i = 0; i < 18; i++) setTimeout(() => {
      if (this.state !== "play") return;
      this.explode(e.x + (Math.random() - 0.5) * 155, e.y + (Math.random() - 0.5) * 65, 1.2 + Math.random() * 1.5);
      if (i % 4 === 0) this.au.boom(true);
      this.shake = Math.max(this.shake, 12);
    }, i * 95);
    if (this.nukeT <= 0 || Math.random() < 0.15) this.au.boom(big);
    if (big) this.shake = e.kind === "boss" ? 34 : 10;
    if (this.nukeT <= 0 && (e.drop || (e.kind !== "boss" && Math.random() < 0.05))) this.caps.push({ x: e.x, y: Math.min(e.y, groundY(this.stage) - 12), t: 0, blue: Math.random() < 0.08 });
    if (e.kind === "boss") {
      this.bossOn = false; this.flash = 25; this.bullets = this.bullets.filter((b) => b.kind !== "enemy");
      this.enemies = this.enemies.filter((o) => o !== e);
      this.au.stopSong();
      setTimeout(() => {
        if (this.state !== "play") return;
        if (this.stage >= STAGES.length - 1) { this.state = "win"; return; }
        this.stage++; this.beginStage();
      }, 2800);
    }
  }

  hurt() {
    const p = this.player;
    if (this.shield > 0) { this.shield--; p.inv = 50; this.au.fm(500, 0.2, 1.5, 3, 0.15, 0, -200); return; }
    this.hp = armourAfterHit(this.hp, false);
    if (this.hp > 0) { p.inv = 90; this.shake = 8; this.au.armour(); this.spark(p.x, p.y); this.explode(p.x, p.y, 0.5); return; }
    this.explode(p.x, p.y, 2); this.au.die(); this.shake = 20;
    p.alive = false; p.respawn = 110; this.lives--; this.charge = 0; this.specialT = 0;
    for (let i = 0; i < this.options; i++) { const o = this.optionPos(i); if (o) this.caps.push({ x: o.x, y: o.y, t: 0, blue: false }); }
    this.losePowers();
  }

  spark(x: number, y: number, boss = false, heavy = false) {
    const profile = impactProfile(boss, heavy);
    for (let i = 0; i < profile.sparks; i++) {
      const a = Math.PI + (Math.random() - 0.5) * 2.8, speed = 1 + Math.random() * (boss ? 5 : 3);
      this.parts.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 10 + Math.random() * 12, max: 22, color: FIRE[i % 3] ?? "#fff", size: i % 3 ? 0.8 : 1.5 });
    }
    for (let i = 0; i < profile.fireballs; i++) this.blasts.push({ x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, life: 15 + i * 4, max: 15 + i * 4, scale: heavy ? 0.55 : 0.32 });
  }
  explode(x: number, y: number, scale: number) {
    this.blasts.push({ x, y, life: 40, max: 40, scale });
    for (let j = 0; j < Math.ceil(scale * 3); j++) this.blasts.push({ x: x + (Math.random() - 0.5) * scale * 12, y: y + (Math.random() - 0.5) * scale * 9, life: 24 + j * 5, max: 24 + j * 5, scale: scale * 0.55 });
    for (let i = 0; i < 30 * scale; i++) {
      const a = Math.random() * Math.PI * 2, speed = (0.5 + Math.random() * 2.3) * scale;
      this.parts.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 24 + Math.random() * 40, max: 64, color: i % 3 === 0 ? (METAL[i % METAL.length] ?? "#888") : (FIRE[i % FIRE.length] ?? "#fff"), size: Math.random() < 0.2 ? 3 : 1 });
    }
  }
  drawBlast(c: CanvasRenderingContext2D, blast: Blast) {
    const k = 1 - blast.life / blast.max, radius = (3 + Math.sin(Math.min(1, k * 1.3) * Math.PI / 2) * 15) * blast.scale;
    c.save(); c.translate(blast.x, blast.y);
    if (k < 0.55) { c.globalAlpha = (1 - k / 0.55) * 0.7; c.strokeStyle = "#fff2be"; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, (4 + k * 48) * blast.scale, 0, Math.PI * 2); c.stroke(); }
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, spread = radius * 0.5, r = radius * (0.5 + hash(i * 7) * 0.25);
      const xx = Math.cos(a) * spread, yy = Math.sin(a) * spread - k * blast.scale * 6;
      c.globalAlpha = Math.min(1, blast.life / 12);
      c.fillStyle = k > 0.55 ? (i % 2 ? "#41434c" : "#62626a") : "#9b262d";
      c.beginPath(); c.arc(xx, yy, r, 0, Math.PI * 2); c.fill();
      if (k < 0.7) { for (let layer = 0; layer < 4; layer++) {
        c.fillStyle = FIRE[Math.min(5, Math.floor(k * 5) + 3 - layer)] ?? "#fff";
        c.beginPath(); c.arc(xx - layer * 0.5, yy - layer * 0.6, r * (0.85 - layer * 0.18), 0, Math.PI * 2); c.fill();
      } }
    }
    c.restore();
  }

  // ---------------------------------------------------------------- rendering
  draw() {
    const c = this.ctx;
    c.save(); c.scale(RENDER_SCALE, RENDER_SCALE);
    c.save();
    if (this.shake > 0) c.translate(Math.round((Math.random() - 0.5) * this.shake * 0.5), Math.round((Math.random() - 0.5) * this.shake * 0.5));
    const menu = this.state === "title" || this.state === "select" || this.state === "diff";
    if (menu) this.bgWall(c);
    else {
      [this.bgLondon, this.bgNorway, this.bgParis, this.bgBerlin][this.stage]?.call(this, c);
      for (const u of this.caps) this.drawCapsule(c, u);
      for (const e of this.enemies) this.drawEnemy(c, e);
      for (const b of this.bullets) this.drawBullet(c, b);
      this.drawPlayer(c);
      for (const q of this.parts) { c.globalAlpha = Math.max(0, Math.min(1, q.life / q.max * 1.5)); c.fillStyle = q.color; c.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size); }
      c.globalAlpha = 1;
      for (const blast of this.blasts) this.drawBlast(c, blast);
      this.fgStage(c);
      if (this.nukeT > 0) this.drawNuke(c);
    }
    c.restore();
    if (this.flash > 0) { c.fillStyle = `rgba(255,240,210,${Math.min(1, this.flash / 25)})`; c.fillRect(0, 0, W, H); }
    this.drawHud(c);
    c.restore();
  }

  grad(c: CanvasRenderingContext2D, stops: string[], h = H) {
    const gradient = c.createLinearGradient(0, 0, 0, h);
    stops.forEach((s, i) => gradient.addColorStop(i / (stops.length - 1), s));
    c.fillStyle = gradient; c.fillRect(0, 0, W, h);
    c.fillStyle = "rgba(210,225,240,0.035)";
    for (let y = 0; y < h; y += 2) for (let x = y % 4; x < W; x += 4) c.fillRect(x, y, 0.5, 0.5);
  }

  // Balkenkreuz-style cross used as enemy insignia
  cross(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
    c.fillStyle = "#f0f0f0"; c.fillRect(x - s - 1, y - 2, s * 2 + 2, 4); c.fillRect(x - 2, y - s - 1, 4, s * 2 + 2);
    c.fillStyle = "#101010"; c.fillRect(x - s, y - 1, s * 2, 2); c.fillRect(x - 1, y - s, 2, s * 2);
  }
  banner(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    c.fillStyle = "#3a0808"; c.fillRect(x - 1, y, w + 2, h + 2);
    c.fillStyle = "#9a1414"; c.fillRect(x, y, w, h);
    c.fillStyle = "#c02020"; c.fillRect(x + 2, y, 2, h);
    c.fillStyle = "#c8a040"; c.fillRect(x - 3, y - 3, w + 6, 3);
    const cx = x + w / 2, cy = y + h * 0.35, r = Math.min(w * 0.36, 14);
    c.fillStyle = "#e8e0d0"; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
    c.fillStyle = "#101010"; c.fillRect(cx - r * 0.7, cy - 2, r * 1.4, 4); c.fillRect(cx - 2, cy - r * 0.7, 4, r * 1.4);
    c.fillStyle = "#6a0c0c"; for (let i = 0; i < w; i += 6) c.fillRect(x + i, y + h - 2, 3, 4);
  }
  searchlights(c: CanvasRenderingContext2D, baseY: number, n: number, alpha: number) {
    for (let i = 0; i < n; i++) {
      const bx = ((i * 157 - this.scroll * 0.5) % 700 + 700) % 700 - 100, a = -Math.PI / 2 + Math.sin(this.time * 0.012 + i * 2) * 0.6;
      c.fillStyle = `rgba(230,235,200,${alpha})`; c.beginPath(); c.moveTo(bx, baseY);
      c.lineTo(bx + Math.cos(a - 0.05) * 320, baseY + Math.sin(a - 0.05) * 320); c.lineTo(bx + Math.cos(a + 0.05) * 320, baseY + Math.sin(a + 0.05) * 320); c.fill();
    }
  }

  bgWall(c: CanvasRenderingContext2D) {
    // castle stone wall, Wolfenstein mood
    c.fillStyle = "#1e1e22"; c.fillRect(0, 0, W, H);
    for (let row = 0; row < H / 14 + 1; row++) {
      const off = row % 2 ? 0 : 18;
      for (let x = -off; x < W; x += 36) {
        const v = hash(row * 31 + Math.floor((x + off) / 36));
        c.fillStyle = v < 0.33 ? "#3a3a40" : v < 0.66 ? "#34343a" : "#404048";
        c.fillRect(x + 1, row * 14 + 1, 34, 12);
        c.fillStyle = "#4c4c54"; c.fillRect(x + 1, row * 14 + 1, 34, 1);
        c.fillStyle = "#28282c"; c.fillRect(x + 1, row * 14 + 12, 34, 1);
      }
    }
    this.searchlights(c, H, 3, 0.05);
    this.banner(c, 22, 18, 40, 170); this.banner(c, W - 62, 18, 40, 170);
    // torches
    for (const tx of [90, W - 94]) {
      c.fillStyle = "#5a4020"; c.fillRect(tx, 120, 4, 14);
      const f = Math.floor(this.time / 3) % 3;
      c.fillStyle = "#ff7a1a"; c.fillRect(tx - 2, 110 - f, 8, 10 + f); c.fillStyle = "#ffe66d"; c.fillRect(tx, 114, 4, 6);
      c.fillStyle = "rgba(255,140,40,0.08)"; c.beginPath(); c.arc(tx + 2, 116, 30, 0, 7); c.fill();
    }
    c.fillStyle = "rgba(0,0,0,0.35)"; c.fillRect(0, H - 30, W, 30);
  }

  houses(c: CanvasRenderingContext2D, par: number, base: number, color: string, seed: number, wdt: number, lit: string | null, landmark: (x: number, n: number) => void) {
    const u = this.scroll * par, start = Math.floor(u / wdt);
    for (let i = -1; i < W / wdt + 2; i++) {
      const n = start + i, x = n * wdt - u, h = 14 + hash(n * seed) * 26, kind = Math.floor(hash(n * seed + 9) * 6);
      c.fillStyle = color;
      if (kind === 0 && n % 7 === 0) { landmark(x, n); continue; }
      c.fillRect(x, base - h, wdt - 2, h + 60);
      c.fillStyle = "rgba(210,219,234,0.12)"; c.fillRect(x, base - h, 1, h); c.fillRect(x, base - h, wdt - 2, 1);
      c.fillStyle = "rgba(0,0,0,0.3)";
      for (let row = base - h + 8; row < base; row += 8) { c.fillRect(x, row, wdt - 2, 0.5); for (let col = x + ((row % 16) ? 3 : 7); col < x + wdt - 3; col += 8) c.fillRect(col, row, 0.5, 8); }
      c.fillStyle = color;
      if (kind <= 2) { c.beginPath(); c.moveTo(x - 1, base - h); c.lineTo(x + wdt / 2 - 1, base - h - 10); c.lineTo(x + wdt - 1, base - h); c.fill(); }
      else if (kind === 3) { c.fillRect(x + 4, base - h - 10, 4, 10); c.fillRect(x + wdt - 10, base - h - 8, 4, 8); }
      if (lit) { c.fillStyle = lit; for (let k = 4; k < wdt - 6; k += 8) for (let j = 6; j < h - 2; j += 9) if (hash(n * 13 + k + j * 3) > 0.7) c.fillRect(x + k, base - h + j, 3, 4); }
    }
  }

  bgLondon(c: CanvasRenderingContext2D) {
    this.grad(c, ["#05060f", "#080a1a", "#0c1024", "#10162e", "#141a36", "#1c1a34", "#2a1c30", "#3a2030"]);
    c.fillStyle = "#e8e4c8"; c.beginPath(); c.arc(380, 46, 14, 0, 7); c.fill(); c.fillStyle = "#c8c4a8"; c.fillRect(374, 42, 4, 3); c.fillRect(384, 50, 3, 2);
    for (let i = 0; i < 40; i++) { c.fillStyle = hash(i) > 0.5 ? "#8890b0" : "#4a5070"; c.fillRect(Math.floor(hash(i * 3) * W), Math.floor(hash(i * 7) * 120), 1, 1); }
    this.searchlights(c, H - 30, 4, 0.07);
    // fire glow over the burning city
    c.fillStyle = "rgba(255,90,30,0.12)"; c.fillRect(0, H - 90, W, 70); c.fillStyle = "rgba(255,120,40,0.1)"; c.fillRect(0, H - 60, W, 40);
    this.houses(c, 0.25, H - 40, "#141428", 1, 26, null, (x) => {
      // Big Ben clock tower
      c.fillStyle = "#141428"; c.fillRect(x, H - 120, 14, 90); c.beginPath(); c.moveTo(x - 1, H - 120); c.lineTo(x + 7, H - 146); c.lineTo(x + 15, H - 120); c.fill();
      c.fillStyle = "#ffe8a0"; c.beginPath(); c.arc(x + 7, H - 108, 4, 0, 7); c.fill(); c.fillStyle = "#141428"; c.fillRect(x + 7, H - 111, 1, 3);
    });
    this.houses(c, 0.55, H - 26, "#0c0c18", 2, 30, "#ffcf60", (x) => {
      // St Paul's dome
      c.fillStyle = "#0c0c18"; c.fillRect(x - 6, H - 60, 42, 40); c.beginPath(); c.arc(x + 15, H - 60, 16, Math.PI, 0); c.fill(); c.fillRect(x + 13, H - 86, 4, 12);
    });
  }

  bgNorway(c: CanvasRenderingContext2D) {
    this.grad(c, ["#2a3448", "#38445a", "#4a566a", "#5e6a7a", "#76808a", "#8c9098", "#a0a0a0"], H - 30);
    // snowy mountains, two parallax layers
    const mtn = (par: number, base: number, hgt: number, col: string, snow: string, seed: number) => {
      const u = this.scroll * par, wd = 90, st = Math.floor(u / wd);
      for (let i = -1; i < W / wd + 2; i++) {
        const n = st + i, x = n * wd - u, h = hgt * (0.6 + hash(n * seed) * 0.5);
        c.fillStyle = col; c.beginPath(); c.moveTo(x - 30, base); c.lineTo(x + wd / 2, base - h); c.lineTo(x + wd + 30, base); c.fill();
        c.fillStyle = snow; c.beginPath(); c.moveTo(x + wd / 2 - h * 0.25, base - h * 0.7); c.lineTo(x + wd / 2, base - h); c.lineTo(x + wd / 2 + h * 0.25, base - h * 0.7); c.lineTo(x + wd / 2 + 4, base - h * 0.76); c.fill();
      }
    };
    mtn(0.15, H - 40, 140, "#4a5466", "#d8e0e8", 3);
    mtn(0.35, H - 30, 90, "#2e3644", "#b8c4d0", 5);
    // sea
    const sy = H - 30;
    ["#1a3048", "#1e3a54", "#234260", "#284a6a", "#2c5272"].forEach((col, i) => { c.fillStyle = col; c.fillRect(0, sy + i * 6, W, 6); });
    c.fillStyle = "#6a90b0"; const wo = (this.scroll * 1.1) % 20;
    for (let x = -wo; x < W; x += 20) { c.fillRect(x, sy + 2, 8, 1); c.fillRect(x + 10, sy + 12, 6, 1); c.fillRect(x + 4, sy + 22, 7, 1); }
    // light snowfall
    c.fillStyle = "#e8eef4";
    for (let i = 0; i < 30; i++) { const fx = ((hash(i) * W - this.scroll * 0.8 - this.time * 0.3) % W + W) % W, fy = (hash(i * 5) * H + this.time * (0.4 + hash(i * 9) * 0.4)) % (H - 30); c.fillRect(Math.floor(fx), Math.floor(fy), 1, 1); }
  }

  bgParis(c: CanvasRenderingContext2D) {
    this.grad(c, ["#5a5e66", "#6a6e76", "#7a7e84", "#8a8c90", "#9a9a9a", "#a8a49c", "#b0a898"]);
    const co = (this.scroll * 0.12) % 700;
    for (let i = 0; i < 7; i++) { const x = ((i * 120 - co) % 840 + 840) % 840 - 160; c.fillStyle = "rgba(70,72,80,0.5)"; c.fillRect(x, 30 + (i % 3) * 26, 130, 12); c.fillRect(x + 20, 22 + (i % 3) * 26, 80, 8); c.fillStyle = "rgba(200,200,200,0.2)"; c.fillRect(x + 20, 22 + (i % 3) * 26, 80, 2); }
    this.houses(c, 0.25, H - 44, "#5a5a64", 4, 30, null, (x) => {
      // Eiffel tower
      c.fillStyle = "#4a4a54";
      c.beginPath(); c.moveTo(x - 14, H - 40); c.lineTo(x + 12, H - 190); c.lineTo(x + 16, H - 190); c.lineTo(x + 42, H - 40); c.lineTo(x + 32, H - 40); c.lineTo(x + 14, H - 110); c.lineTo(x - 4, H - 40); c.fill();
      c.fillRect(x + 2, H - 110, 24, 4); c.fillRect(x + 8, H - 150, 12, 3); c.fillRect(x + 13, H - 204, 2, 16);
    });
    // Haussmann blocks with mansard roofs
    const u = this.scroll * 0.55, wd = 54, st = Math.floor(u / wd);
    for (let i = -1; i < W / wd + 2; i++) {
      const n = st + i, x = n * wd - u, h = 34 + hash(n * 2.3) * 12, base = H - 24;
      c.fillStyle = "#c8bca4"; c.fillRect(x, base - h, wd - 3, h);
      c.fillStyle = "#4a5060"; c.fillRect(x - 1, base - h - 8, wd - 1, 8); c.fillRect(x + 6, base - h - 13, 4, 5); c.fillRect(x + wd - 16, base - h - 13, 4, 5);
      c.fillStyle = "#5a5050"; for (let k = 4; k < wd - 8; k += 9) for (let j = 5; j < h - 6; j += 10) c.fillRect(x + k, base - h + j, 4, 6);
      c.fillStyle = "#2a2a2a"; c.fillRect(x, base - h + 14, wd - 3, 1);
      if (n % 3 === 0) this.banner(c, x + wd / 2 - 7, base - h + 2, 14, 30);
    }
  }

  bgBerlin(c: CanvasRenderingContext2D) {
    this.grad(c, ["#1a0a0a", "#2a0e0c", "#3e140e", "#561c10", "#702612", "#8a3414", "#a04418", "#7a3014"]);
    // smoke columns
    for (let i = 0; i < 5; i++) { const x = ((i * 110 - this.scroll * 0.2) % 600 + 600) % 600 - 60; c.fillStyle = "rgba(20,10,10,0.5)"; for (let k = 0; k < 6; k++) c.fillRect(x + Math.sin(this.time * 0.02 + k) * 6 - k * 4, 160 - k * 26, 26 + k * 6, 26); }
    this.searchlights(c, H - 30, 5, 0.06);
    // Flakturm silhouettes and colonnades
    const u = this.scroll * 0.3, wd = 80, st = Math.floor(u / wd);
    for (let i = -1; i < W / wd + 2; i++) {
      const n = st + i, x = n * wd - u;
      if (n % 3 === 0) { // concrete flak tower
        c.fillStyle = "#2a2222"; c.fillRect(x, H - 150, 60, 130); c.fillRect(x - 4, H - 158, 14, 10); c.fillRect(x + 50, H - 158, 14, 10); c.fillRect(x - 4, H - 100, 68, 4);
        c.fillStyle = "#1a1414"; for (let k = 8; k < 54; k += 12) c.fillRect(x + k, H - 136, 4, 8);
        c.fillStyle = "#3a3030"; c.fillRect(x + 2, H - 158, 4, 8);
      } else {
        c.fillStyle = "#241c1c"; c.fillRect(x, H - 90, wd - 6, 70); c.fillRect(x - 3, H - 96, wd, 6);
        c.fillStyle = "#3a2e2a"; for (let k = 4; k < wd - 8; k += 10) c.fillRect(x + k, H - 88, 4, 64);
      }
    }
    // near: fortress walls with banners
    const u2 = this.scroll, wd2 = 64, st2 = Math.floor(u2 / wd2);
    for (let i = -1; i < W / wd2 + 2; i++) {
      const n = st2 + i, x = n * wd2 - u2, base = H - 24, h = 30;
      c.fillStyle = "#3a3434"; c.fillRect(x, base - h, wd2 - 2, h);
      c.fillStyle = "#4a4444"; for (let k = 0; k < wd2; k += 12) c.fillRect(x + k, base - h - 6, 7, 6);
      c.fillStyle = "#2a2424"; c.fillRect(x, base - h + 10, wd2 - 2, 1); c.fillRect(x, base - h + 20, wd2 - 2, 1);
      if (n % 2 === 0) this.banner(c, x + 24, base - h + 2, 14, 24);
      c.fillStyle = "#ffcf60"; if (hash(n) > 0.5) c.fillRect(x + 8, base - h + 12, 3, 4);
    }
  }

  fgStage(c: CanvasRenderingContext2D) {
    const gy = groundY(this.stage);
    if (this.stage === 1) return; // sea is part of the background
    const cols = [["#1a1416", "#3a2a22"], [], ["#3a3632", "#5a544a"], ["#1e1816", "#4a3426"]][this.stage] ?? ["#222", "#444"];
    c.fillStyle = cols[0] ?? "#222"; c.fillRect(0, gy, W, H - gy); c.fillStyle = cols[1] ?? "#444"; c.fillRect(0, gy, W, 2);
    const off = this.scroll % 16; c.fillStyle = "rgba(0,0,0,0.35)"; for (let x = -off; x < W; x += 16) c.fillRect(x, gy + 8, 8, 2);
    if (this.stage === 0 || this.stage === 3) { // fires along the street
      for (let i = 0; i < 6; i++) { const x = ((i * 97 - this.scroll) % 580 + 580) % 580 - 40, f = Math.floor(this.time / 3 + i) % 3; c.fillStyle = "#ff6b1a"; c.fillRect(x, gy - 6 - f, 8, 6 + f); c.fillStyle = "#ffd23d"; c.fillRect(x + 2, gy - 3, 4, 3); }
    }
  }

  drawNuke(c: CanvasRenderingContext2D) {
    const k = 1 - this.nukeT / NUKE_FRAMES, r = 20 + k * 360;
    c.globalAlpha = Math.max(0, 0.35 * (1 - k));
    c.fillStyle = "#ffe0a0"; c.fillRect(0, 0, W, H);
    c.globalAlpha = Math.max(0, 0.8 - k); c.strokeStyle = "#fff8d0"; c.lineWidth = 4; c.beginPath(); c.arc(W / 2, H / 2, r, 0, 7); c.stroke();
    c.strokeStyle = "#ff7a1a"; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, r * 0.7, 0, 7); c.stroke(); c.lineWidth = 1;
    c.globalAlpha = 1;
  }

  drawCapsule(c: CanvasRenderingContext2D, u: Capsule) {
    const bob = Math.round(Math.sin(u.t * 0.12) * 2), x = Math.round(u.x), y = Math.round(u.y) + bob;
    c.fillStyle = "#2a2018"; c.fillRect(x - 7, y - 5, 14, 10);
    c.fillStyle = u.blue ? "#3d8cff" : "#ff7a1a"; c.fillRect(x - 6, y - 4, 12, 8);
    c.fillStyle = u.blue ? "#9dd0ff" : "#ffd080"; c.fillRect(x - 5, y - 3, 6, 2);
    c.fillStyle = "#c8a040"; c.fillRect(x - 8, y - 2, 2, 4); c.fillRect(x + 6, y - 2, 2, 4);
  }

  drawBullet(c: CanvasRenderingContext2D, b: Bullet) {
    const x = Math.round(b.x), y = Math.round(b.y);
    if (b.kind === "enemy") { c.fillStyle = "#200"; c.fillRect(x - 3, y - 3, 6, 6); c.fillStyle = b.color; c.fillRect(x - 2, y - 2, 4, 4); c.fillStyle = "#fff"; c.fillRect(x - 1, y - 1, 2, 2); return; }
    if (b.kind === "laser") { c.fillStyle = "#a04010"; c.fillRect(x - 10, y - 2, 18, 4); c.fillStyle = b.color; c.fillRect(x - 8, y - 1, 16, 2); c.fillStyle = "#fff"; c.fillRect(x + 4, y - 1, 4, 2); return; }
    if (b.kind === "missile") { c.fillStyle = "#5a5a50"; c.fillRect(x - 5, y - 1, 9, 3); c.fillStyle = "#303030"; c.fillRect(x + 3, y - 1, 2, 3); c.fillStyle = Math.random() < 0.5 ? "#ffe66d" : "#ff7a1a"; c.fillRect(x - 8, y, 3, 1); return; }
    if (b.kind === "charge") { const r = b.r + Math.sin(this.time) * 2; c.fillStyle = "#ff6b3d"; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = b.color; c.beginPath(); c.arc(x + 2, y, r * 0.7, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(x + 3, y, r * 0.35, 0, 7); c.fill(); return; }
    // tracer round
    const dir = b.vx < 0 ? -1 : 1;
    c.fillStyle = "rgba(255,200,80,0.5)"; c.fillRect(x - 7 * dir - (dir < 0 ? 0 : 0), y, 7, 1);
    c.fillStyle = b.color; c.fillRect(x - 2, y - (b.r > 3 ? 1 : 0), 5, b.r > 3 ? 3 : 2);
  }

  // player crafts, facing right
  drawShip(c: CanvasRenderingContext2D, id: ShipId, x: number, y: number, t: number) {
    drawCraft(c, id, x, y, t);
  }

  drawPlayer(c: CanvasRenderingContext2D) {
    const p = this.player;
    for (let i = 0; i < this.options; i++) {
      const o = this.optionPos(i); if (!o) continue;
      const x = Math.round(o.x), y = Math.round(o.y), f = Math.floor(this.time / 2) % 2;
      // escort drone: small brass propeller pod
      c.fillStyle = "#3a2a1a"; c.fillRect(x - 5, y - 3, 10, 6); c.fillStyle = "#c8a040"; c.fillRect(x - 4, y - 2, 8, 4); c.fillStyle = "#fff8d0"; c.fillRect(x - 1, y - 1, 2, 2);
      c.fillStyle = "#e0e0e0"; c.fillRect(x + 5, f ? y - 5 : y - 2, 1, f ? 10 : 4);
    }
    if (!p.alive || this.state === "over" || this.state === "win" || (p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0)) return;
    const cloak = this.cloaked();
    if (cloak) c.globalAlpha = Math.floor(this.time / 3) % 2 ? 0.35 : 0.9;
    this.drawShip(c, this.ship.id, Math.round(p.x), Math.round(p.y), this.time);
    c.globalAlpha = 1;
    const x = Math.round(p.x), y = Math.round(p.y);
    if (this.shield > 0) { c.strokeStyle = this.shield > 2 ? "#ffd060" : "#c8a040"; c.beginPath(); c.arc(x + 4, y, 18, -1.2, 1.2); c.stroke(); c.beginPath(); c.arc(x + 4, y, 20, -1, 1); c.stroke(); }
    if (this.fury()) { c.fillStyle = Math.floor(this.time / 3) % 2 ? "#ff7a1a" : "#ffe66d"; c.fillRect(x - 18, y - 1, 3, 2); }
    if (this.charge > 10) { const k = this.charge / 70; c.fillStyle = this.charge >= 50 ? (Math.floor(this.time / 3) % 2 ? "#fff" : "#ffd23d") : "#ff7a1a"; c.beginPath(); c.arc(x + 24, y, 2 + k * 6, 0, 7); c.fill(); }
  }

  drawEnemy(c: CanvasRenderingContext2D, e: Enemy) {
    const x = Math.round(e.x), y = Math.round(e.y), dmg = e.hp < e.maxHp && Math.floor(this.time / 3) % 2 === 0;
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    if (e.kind === "plane" || e.kind === "bomber" || e.kind === "zeppelin") {
      drawCraft(c, e.kind === "zeppelin" ? "de" : "us", x, y, e.t, true, e.kind !== "plane");
      this.damageDetail(c, e, x, y);
      if (e.kind !== "plane") this.hpBar(c, e, x - 24, y - 24, 48);
      return;
    }
    switch (e.kind) {
      case "balloon": { // barrage balloon with cable
        c.strokeStyle = "#5a5a5a"; c.beginPath(); c.moveTo(x, y + 6); c.lineTo(x + 4, groundY(this.stage)); c.stroke();
        c.fillStyle = "#2a2a2e"; c.beginPath(); c.ellipse(x, y, 13, 7, 0, 0, 7); c.fill();
        c.fillStyle = "#8a8a90"; c.beginPath(); c.ellipse(x, y - 1, 12, 5.5, 0, 0, 7); c.fill();
        R(-6, -5, 10, 1, "#b0b0b8"); R(9, -8, 5, 5, "#6a6a70"); R(9, 3, 5, 5, "#6a6a70"); break;
      }
      case "flak": { // concrete flak emplacement
        R(-12, 0, 24, 10, "#2a2828"); R(-11, 1, 22, 2, "#5a5650"); R(-10, 8, 20, 3, "#141414");
        R(-2, -12, 3, 13, "#4a4a40"); R(2, -10, 3, 11, "#4a4a40"); R(-6, -2, 12, 3, "#3a3a32"); R(-1, -13, 2, 1, "#ffcf60"); break;
      }
      case "ship": { // battleship on the fjord
        c.fillStyle = "#141820"; c.beginPath(); c.moveTo(x - 34, y - 2); c.lineTo(x + 30, y - 2); c.lineTo(x + 26, y + 6); c.lineTo(x - 28, y + 6); c.fill();
        R(-32, -2, 60, 2, "#6a7280"); R(-30, 2, 54, 2, "#3a4250");
        R(-10, -12, 18, 10, "#4a5260"); R(-6, -20, 8, 8, "#5a6270"); R(-4, -26, 2, 6, "#3a3a3a"); R(4, -16, 4, 6, "#2a2a2a");
        R(-26, -6, 10, 4, "#5a6270"); R(-32, -5, 8, 1, "#2a2a2a"); R(14, -6, 10, 4, "#5a6270"); R(22, -5, 8, 1, "#2a2a2a");
        R(-8, -10, 2, 2, "#ffcf60"); R(0, -10, 2, 2, "#ffcf60"); R(-1, 4, 3, 1, "#c02020");
        if (Math.random() < 0.3) this.parts.push({ x: x + 6, y: y - 18, vx: 0.6, vy: -0.5, life: 30, max: 30, color: "#3a3a3a", size: 3 });
        this.hpBar(c, e, x - 20, y - 32, 40); break;
      }
      case "boat": { // S-boat
        c.fillStyle = "#1a1e24"; c.beginPath(); c.moveTo(x - 12, y - 3); c.lineTo(x + 10, y - 3); c.lineTo(x + 8, y + 2); c.lineTo(x - 9, y + 2); c.fill();
        R(-11, -3, 20, 1, "#7a8290"); R(-2, -7, 6, 4, "#4a5260"); R(-8, -5, 3, 2, "#2a2a2a"); break;
      }
      case "v2": {
        const a = e.t < 80 ? -Math.PI / 2 : Math.atan2(e.vy, e.vx);
        c.save(); c.translate(x, y); c.rotate(a);
        c.fillStyle = "#101010"; c.fillRect(-10, -3, 20, 6);
        for (let k = -9; k < 9; k += 4) { c.fillStyle = (k / 4) % 2 ? "#e0e0d0" : "#202020"; c.fillRect(k, -2, 4, 4); }
        c.fillStyle = "#202020"; c.fillRect(-11, -5, 4, 10); c.fillStyle = "#c03030"; c.fillRect(9, -1, 3, 2);
        c.restore(); break;
      }
      case "boss": this.drawBoss(c, e, x, y); break;
    }
    if (dmg && e.kind !== "boss" && e.kind !== "ship") { c.globalAlpha = 0.45; c.fillStyle = "#fff"; c.fillRect(x - e.r, y - e.r * 0.6, e.r * 2, e.r * 1.2); c.globalAlpha = 1; }
  }

  damageDetail(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number) {
    const boss = e.kind === "boss", lost = 1 - e.hp / e.maxHp;
    if ((e.hitFlash ?? 0) > 0) {
      c.save(); c.globalAlpha = (e.hitFlash ?? 0) / 6 * 0.65; c.strokeStyle = "#fff3bd"; c.lineWidth = 1;
      c.beginPath(); c.ellipse(x, y, boss ? 78 : e.r + 4, boss ? 26 : 6, 0, 0, Math.PI * 2); c.stroke(); c.restore();
    }
    for (let i = 0; i < Math.floor(lost * (boss ? 9 : 3)); i++) {
      const xx = x + (hash(i * 5 + 2) - 0.5) * (boss ? 125 : 25), yy = y + (hash(i * 7 + 1) - 0.5) * (boss ? 33 : 8);
      c.fillStyle = "#191b24"; c.fillRect(xx - 3, yy - 1, 6, 3); c.fillStyle = "#c55432"; c.fillRect(xx, yy, 2, 1);
      for (let puff = 0; puff < 3; puff++) {
        const k = ((this.time * 0.035 + i * 0.3 + puff / 3) % 1);
        c.save(); c.globalAlpha = (1 - k) * 0.55; c.fillStyle = "#484952";
        c.beginPath(); c.arc(xx + k * 9, yy - k * 20, 1.5 + k * 5, 0, Math.PI * 2); c.fill(); c.restore();
      }
      if (boss && lost > 0.4) { c.fillStyle = Math.floor(this.time / 3 + i) % 2 ? "#ffc857" : "#f4782a"; c.fillRect(xx - 1, yy - 3 - Math.sin(this.time + i) * 2, 2, 4); }
    }
  }

  hpBar(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number, w: number) { if (e.hp >= e.maxHp) return; c.fillStyle = "#200"; c.fillRect(x, y, w, 3); c.fillStyle = "#ff3d3d"; c.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 3); }

  drawBoss(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number) {
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    const core = e.hp < e.maxHp / 2 && Math.floor(this.time / 6) % 2 ? "#ff3d3d" : "#ffb347";
    const pf = Math.floor(this.time / 2) % 2;
    if (this.stage === 0 || this.stage === 3) { // armoured zeppelins
      const big = this.stage === 3 ? 1.25 : 1;
      c.fillStyle = "#18181c"; c.beginPath(); c.ellipse(x, y, 80 * big, 28 * big, 0, 0, 7); c.fill();
      c.fillStyle = this.stage === 3 ? "#4a4448" : "#5a5a64"; c.beginPath(); c.ellipse(x, y - 4, 78 * big, 23 * big, 0, 0, 7); c.fill();
      c.fillStyle = "#8a8a94"; c.fillRect(x - 66 * big, y - 22 * big, 130 * big, 4);
      c.fillStyle = "#3a3a44"; for (let k = -66; k < 70; k += 12) c.fillRect(x + k * big, y - 26 * big, 2, 48 * big);
      c.fillStyle = "#8a1010"; c.fillRect(x - 70 * big, y + 2, 140 * big, 5);
      R(54 * big, -34 * big, 26, 10, "#3a3a44"); R(54 * big, 24 * big, 26, 10, "#3a3a44"); R(70 * big, -40 * big, 6, 80 * big, "#2a2a34");
      this.cross(c, x + 72 * big, y - 34 * big, 6);
      R(-40, 22 * big, 70, 16, "#2a1e18"); R(-38, 23 * big, 66, 3, "#c8a040"); for (let k = -36; k < 26; k += 10) R(k, 28 * big, 5, 4, "#ffcf60");
      R(-30, 38 * big, 8, 6, "#404040"); R(10, 38 * big, 8, 6, "#404040");
      if (this.stage === 3) { this.banner(c, x - 20, y - 18, 16, 30); this.banner(c, x + 14, y - 18, 16, 30); for (let k = -50; k < 40; k += 18) R(k, -32, 4, 8, "#2a2a2a"); }
      R(-96 * big, -8, 14, 16, "#2a2a34"); R(-98 * big, -4, 8, 8, core); R(-96 * big, -2, 4, 4, "#fff");
      R(80 * big + 4, pf ? -10 : -3, 2, pf ? 20 : 6, "#d0d0d0");
    } else if (this.stage === 1) { // Ironclad cruiser on the water
      c.fillStyle = "#10141c"; c.beginPath(); c.moveTo(x - 100, y - 6); c.lineTo(x + 90, y - 6); c.lineTo(x + 80, y + 14); c.lineTo(x - 86, y + 14); c.fill();
      R(-96, -6, 184, 3, "#6a7280"); R(-90, 2, 170, 3, "#2a323e"); R(-60, 8, 120, 2, "#8a1010");
      R(-30, -30, 50, 24, "#3a4250"); R(-20, -46, 26, 16, "#4a5260"); R(-14, -60, 10, 14, "#5a6270"); R(10, -44, 10, 14, "#2a2a2a"); R(26, -40, 10, 10, "#2a2a2a");
      for (const tx of [-80, -56, 46, 70]) { R(tx, -14, 18, 8, "#4a5260"); R(tx - 14, -12, 16, 2, "#202020"); R(tx - 14, -9, 16, 2, "#202020"); }
      for (let k = -26; k < 18; k += 8) R(k, -24, 3, 3, "#ffcf60");
      this.cross(c, x + 60, y + 4, 4);
      R(-104, -2, 8, 8, core);
    } else { // Aerial super-fortress: giant flying wing
      c.fillStyle = "#121214"; c.beginPath(); c.moveTo(x - 90, y); c.lineTo(x + 40, y - 44); c.lineTo(x + 70, y - 40); c.lineTo(x + 40, y); c.lineTo(x + 70, y + 40); c.lineTo(x + 40, y + 44); c.fill();
      c.fillStyle = "#3e4040"; c.beginPath(); c.moveTo(x - 84, y); c.lineTo(x + 40, y - 40); c.lineTo(x + 62, y - 37); c.lineTo(x + 34, y); c.lineTo(x + 62, y + 37); c.lineTo(x + 40, y + 40); c.fill();
      c.fillStyle = "#5a5e5e"; c.beginPath(); c.moveTo(x - 84, y); c.lineTo(x + 40, y - 40); c.lineTo(x + 46, y - 38); c.lineTo(x - 70, y); c.fill();
      R(-70, -6, 70, 12, "#2a2c2c"); R(-80, -3, 14, 6, "#9ad0ff");
      for (const ey of [-30, -18, 18, 30]) { R(36, ey - 3, 14, 6, "#2a2a2a"); R(50, pf ? ey - 8 : ey - 3, 2, pf ? 16 : 6, "#d0d0d0"); }
      this.cross(c, x + 20, y - 24, 5); this.cross(c, x + 20, y + 24, 5);
      for (let k = -60; k < 0; k += 12) R(k, 8, 4, 3, "#ffcf60");
      R(-92, -4, 8, 8, core); R(-90, -2, 4, 4, "#fff");
    }
    // Polished hull seams, rivets, glowing ports and localised battle damage.
    c.save(); c.translate(x, y);
    if (this.stage === 0 || this.stage === 3) {
      const big = this.stage === 3 ? 1.25 : 1;
      c.beginPath(); c.ellipse(0, -3, 77 * big, 23 * big, 0, 0, Math.PI * 2); c.clip();
      for (let row = -24; row < 24; row += 6) {
        c.fillStyle = "rgba(210,232,233,0.22)"; c.fillRect(-90 * big, row * big, 180 * big, 0.5);
        c.fillStyle = "rgba(9,18,26,0.32)"; c.fillRect(-90 * big, row * big + 0.5, 180 * big, 0.5);
        for (let col = -70; col < 75; col += 8) { c.fillStyle = "#b0babb"; c.fillRect(col * big, row * big + 2, 0.7, 0.7); }
      }
      const shine = c.createLinearGradient(0, -28 * big, 0, 22 * big); shine.addColorStop(0, "rgba(207,234,238,0.45)"); shine.addColorStop(0.5, "rgba(120,155,166,0.08)"); shine.addColorStop(1, "rgba(0,9,18,0.45)"); c.fillStyle = shine; c.fillRect(-100 * big, -30 * big, 200 * big, 60 * big);
    } else {
      for (let col = -65; col < 50; col += 10) { c.fillStyle = "#8b9ca1"; c.fillRect(col, -3, 5, 0.5); c.fillRect(col, 5, 0.5, 0.5); }
    }
    c.restore(); this.damageDetail(c, e, x, y);
    // boss hp bar with name
    c.fillStyle = "#200"; c.fillRect(W / 2 - 90, 24, 180, 5); c.fillStyle = "#ff3d3d"; c.fillRect(W / 2 - 90, 24, 180 * Math.max(0, e.hp / e.maxHp), 5);
    this.text(c, STAGES[this.stage]?.boss ?? "", W / 2, 38, 6, "#ffcf60", "center");
  }

  text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size = 8, color = "#fff", align: CanvasTextAlign = "left") {
    c.font = `${size}px "Press Start 2P", monospace`; c.textAlign = align;
    c.fillStyle = "#000"; c.fillText(s, x + 1, y + 1); c.fillStyle = color; c.fillText(s, x, y);
  }

  drawTitle(c: CanvasRenderingContext2D, y: number) {
    this.text(c, "THE REIGN OF THE", W / 2, y, 10, "#c8c0b0", "center");
    this.text(c, "ZEPPELINES", W / 2 + 2, y + 32, 26, "#3a0808", "center");
    this.text(c, "ZEPPELINES", W / 2, y + 30, 26, "#c02020", "center");
    c.fillStyle = "#c8a040"; c.fillRect(W / 2 - 150, y + 38, 300, 2);
  }

  drawHud(c: CanvasRenderingContext2D) {
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (this.state === "title") {
      c.fillStyle = "rgba(0,0,0,0.55)"; c.fillRect(70, 52, W - 140, 60);
      this.drawTitle(c, 74);
      this.drawShip(c, "de", W / 2, 134, this.time);
      if (blink) this.text(c, "PRESS START", W / 2, 166, 10, "#ffe66d", "center");
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(70, 180, W - 140, 64);
      this.text(c, "MOVE ARROWS/WASD/STICK   FIRE SPACE/Z/A", W / 2, 194, 6, "#c8c0b0", "center");
      this.text(c, "POWER-UP X/SHIFT/B   SPECIAL C/RB", W / 2, 208, 6, "#c8c0b0", "center");
      this.text(c, "PAUSE P/START  MUTE M  FULLSCREEN F11", W / 2, 222, 6, "#c8c0b0", "center");
      this.text(c, `HI ${String(this.hi).padStart(8, "0")}`, W / 2, 238, 7, "#ffcf60", "center");
      return;
    }
    if (this.state === "select") {
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(66, 8, W - 132, 22);
      this.text(c, "CHOOSE YOUR NATION", W / 2, 24, 10, "#ffcf60", "center");
      SHIPS.forEach((s, i) => {
        const px = 74 + i * 112, py = 38, pw = 106, ph = 196, sel = i === this.shipSel;
        c.fillStyle = sel ? "rgba(60,10,10,0.9)" : "rgba(0,0,0,0.75)"; c.fillRect(px, py, pw, ph);
        c.strokeStyle = sel ? (blink ? "#ffcf60" : "#c02020") : "#4a4a50"; c.lineWidth = sel ? 2 : 1; c.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1); c.lineWidth = 1;
        this.text(c, s.nation, px + pw / 2, py + 14, 7, sel ? "#ffcf60" : "#c8c0b0", "center");
        c.save(); c.translate(px + pw / 2, py + 44); c.scale(2, 2); this.drawShip(c, s.id, 0, 0, this.time); c.restore();
        this.text(c, s.name, px + pw / 2, py + 76, 6, "#fff", "center");
        this.text(c, s.craft, px + pw / 2, py + 88, 5, "#a0a0a0", "center");
        ["SPEED", "POWER", "ARMOR"].forEach((lbl, k) => {
          const yy = py + 104 + k * 12;
          this.text(c, lbl, px + 8, yy, 5, "#c8c0b0");
          for (let b = 0; b < 5; b++) { c.fillStyle = b < (s.stats[k] ?? 0) ? "#c02020" : "#2a2a2a"; c.fillRect(px + 52 + b * 9, yy - 5, 7, 5); }
        });
        this.text(c, `HITS ${s.hp}`, px + pw / 2, py + 148, 5, "#c8c0b0", "center");
        this.text(c, "SPECIAL", px + pw / 2, py + 164, 5, "#ffcf60", "center");
        this.text(c, s.specialName, px + pw / 2, py + 176, 6, "#fff", "center");
        this.text(c, s.specialDesc, px + pw / 2, py + 188, 5, "#a0a0a0", "center");
      });
      this.text(c, "LEFT/RIGHT CHOOSE   FIRE CONFIRM", W / 2, 252, 6, blink ? "#ffe66d" : "#c8c0b0", "center");
      return;
    }
    if (this.state === "diff") {
      c.fillStyle = "rgba(0,0,0,0.7)"; c.fillRect(90, 40, W - 180, 190);
      this.text(c, "DIFFICULTY", W / 2, 66, 12, "#ffcf60", "center");
      DIFFS.forEach((d, i) => {
        const yy = 100 + i * 36, sel = i === this.diffSel;
        if (sel) { c.fillStyle = "rgba(160,20,20,0.6)"; c.fillRect(110, yy - 14, W - 220, 30); }
        this.text(c, (sel ? "> " : "  ") + d.name, W / 2, yy, 10, sel ? "#fff" : "#8a8a8a", "center");
        this.text(c, d.desc, W / 2, yy + 11, 5, sel ? "#ffcf60" : "#6a6a6a", "center");
      });
      this.text(c, "UP/DOWN CHOOSE  FIRE START  X BACK", W / 2, 216, 6, blink ? "#ffe66d" : "#c8c0b0", "center");
      return;
    }
    // in-game HUD
    c.fillStyle = "rgba(0,0,0,0.45)"; c.fillRect(0, 0, W, 17);
    this.text(c, `1P ${String(this.score).padStart(8, "0")}`, 6, 11, 7);
    this.text(c, `HI ${String(this.hi).padStart(8, "0")}`, W - 6, 11, 7, "#ffe66d", "right");
    // lives
    for (let i = 0; i < Math.max(0, Math.min(6, this.lives - 1)); i++) { c.fillStyle = "#c02020"; c.fillRect(122 + i * 9, 4, 6, 6); c.fillStyle = "#ffcf60"; c.fillRect(124 + i * 9, 6, 2, 2); }
    // armour bar
    this.text(c, "ARMOR", 186, 11, 6, "#c8c0b0");
    for (let i = 0; i < this.ship.hp; i++) { c.fillStyle = "#200"; c.fillRect(220 + i * 10, 4, 8, 7); c.fillStyle = i < this.hp ? (this.hp === 1 && blink ? "#ff3d3d" : "#50c050") : "#3a1010"; c.fillRect(221 + i * 10, 5, 6, 5); }
    // special
    const sx = 276;
    this.text(c, this.ship.special === "nuke" ? "NUKE" : "SPC", sx, 11, 6, "#ffcf60");
    if (this.specialT > 0) { c.fillStyle = "#200"; c.fillRect(sx + 28, 5, 40, 5); c.fillStyle = "#ffcf60"; c.fillRect(sx + 28, 5, 40 * (this.specialT / SPECIAL_FRAMES), 5); }
    else for (let i = 0; i < this.special; i++) { c.fillStyle = "#ffcf60"; c.beginPath(); c.arc(sx + 32 + i * 9, 7, 3, 0, 7); c.fill(); }
    // Gradius power bar
    const bw = 54, bx = W / 2 - (bw * SLOTS.length) / 2, by = H - 12;
    SLOTS.forEach((s, i) => {
      const x = bx + i * bw, sel = i === this.cursor;
      const owned = (s === "SPEED" && this.speed >= 5) || (s === "MISSILE" && this.missile) || (s === "DOUBLE" && this.weapon === "double") || (s === "CANNON" && this.weapon === "laser") || (s === "OPTION" && this.options >= 4) || (s === "?" && this.shield > 0);
      c.fillStyle = sel ? (blink ? "#c02020" : "#ff4a2a") : "#1a1410"; c.fillRect(x + 1, by, bw - 2, 10);
      c.strokeStyle = "#c8a040"; c.strokeRect(x + 1.5, by + 0.5, bw - 3, 9);
      if (!owned || sel) this.text(c, s, x + bw / 2, by + 8, 6, sel ? "#fff" : "#e0d0a0", "center");
    });
    if (this.state === "intro") {
      const st = STAGES[this.stage];
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(0, H / 2 - 34, W, 58);
      c.fillStyle = "#8a1010"; c.fillRect(0, H / 2 - 34, W, 2); c.fillRect(0, H / 2 + 22, W, 2);
      this.text(c, `STAGE ${this.stage + 1}`, W / 2, H / 2 - 12, 14, "#ffcf60", "center");
      this.text(c, st?.name ?? "", W / 2, H / 2 + 4, 9, "#fff", "center");
      this.text(c, st?.sub ?? "", W / 2, H / 2 + 16, 6, "#a0a0a0", "center");
    }
    if (this.state === "pause") this.text(c, "PAUSE", W / 2, H / 2, 16, "#fff", "center");
    if (this.state === "over") {
      this.text(c, "GAME OVER", W / 2, H / 2 - 10, 20, "#c02020", "center");
      if (blink) this.text(c, "PRESS START", W / 2, H / 2 + 20, 8, "#ffe66d", "center");
    }
    if (this.state === "win") {
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(0, H / 2 - 40, W, 80);
      this.text(c, "MISSION COMPLETE", W / 2, H / 2 - 14, 16, "#ffcf60", "center");
      this.text(c, "THE IRON KAISER HAS FALLEN", W / 2, H / 2 + 4, 8, "#c8c0b0", "center");
      this.text(c, `FINAL SCORE ${this.score}`, W / 2, H / 2 + 20, 8, "#fff", "center");
      if (blink) this.text(c, "PRESS START", W / 2, H / 2 + 34, 8, "#ffe66d", "center");
    }
  }
}
