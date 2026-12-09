// The Reign of the Zeppelines: 16-bit style side-scrolling shoot 'em up (canvas 2D + WebAudio FM synth).
export const W = 480;
export const H = 270;

type Vec = { x: number; y: number };
type Bullet = Vec & { vx: number; vy: number; dmg: number; r: number; kind: "shot" | "laser" | "missile" | "charge" | "enemy"; color: string; dead: boolean; hits?: Set<Enemy> };
type Kind = "fighter" | "asteroid" | "drone" | "turret" | "walker" | "plane" | "zeppelin" | "v2" | "flak" | "boss";
type Enemy = Vec & { kind: Kind; hp: number; maxHp: number; t: number; r: number; baseY: number; vx: number; vy: number; score: number; fire: number; drop: boolean; ceil: boolean };
type Particle = Vec & { vx: number; vy: number; life: number; max: number; color: string; size: number };
type Capsule = Vec & { t: number; blue: boolean };

const SLOTS = ["SPEED", "MISSILE", "DOUBLE", "LASER", "OPTION", "?"] as const;
const STAGE_NAMES = ["DEEP SPACE", "IRON CITADEL", "REICH OF STEEL"];
const STAGE_LEN = 2800;

const KEYS: Record<string, string> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right", Space: "fire", KeyZ: "fire", KeyJ: "fire",
  KeyX: "power", KeyK: "power", ShiftLeft: "power", ShiftRight: "power",
  KeyP: "pause", Escape: "pause", Enter: "start", KeyM: "mute",
};

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const N = (semi: number) => 440 * Math.pow(2, (semi - 9) / 12); // semitone from C4

// --- FM synth, Mega Drive flavoured -------------------------------------------------
class Audio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  music = -1; step = 0; nextT = 0;
  ensure() {
    if (!this.ctx) { this.ctx = new AudioContext(); this.master = this.ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(this.ctx.destination); }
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
  noise(dur: number, vol: number, cutoff = 1200, at = 0) {
    const c = this.ctx, m = this.master; if (!c || !m) return;
    const t = at || c.currentTime;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = "lowpass"; f.frequency.value = cutoff; g.gain.value = vol;
    s.buffer = buf; s.connect(f).connect(g).connect(m); s.start(t);
  }
  // sound effects
  shot() { this.fm(1400, 0.06, 2, 3, 0.05, 0, -900, "square"); }
  laser() { this.fm(2200, 0.05, 1.5, 2, 0.035, 0, -400, "sawtooth"); }
  hit() { this.fm(600, 0.04, 3.5, 4, 0.04); }
  boom(big: boolean) { this.noise(big ? 1.1 : 0.35, big ? 0.6 : 0.3, big ? 700 : 1600); this.fm(big ? 90 : 160, big ? 0.7 : 0.25, 0.5, 8, 0.25, 0, -60); }
  capsule() { this.fm(N(24), 0.08, 2, 1.5, 0.12, 0); this.fm(N(31), 0.12, 2, 1.5, 0.12, (this.ctx?.currentTime ?? 0) + 0.07); }
  power() { const t = this.ctx?.currentTime ?? 0; [12, 16, 19, 24].forEach((s, i) => this.fm(N(s + 12), 0.1, 1, 2, 0.12, t + i * 0.05, 0, "square")); }
  charge() { this.fm(160, 0.5, 0.5, 6, 0.3, 0, -100, "sawtooth"); this.noise(0.4, 0.2, 500); }
  die() { this.noise(1.4, 0.7, 900); this.fm(400, 1.2, 1.41, 10, 0.25, 0, -360); }

  // music sequencer: 16th-note steps, bass / lead / drums per stage
  songs: { bpm: number; bass: (number | null)[]; lead: (number | null)[]; kick: string; snare: string }[] = [
    { bpm: 138, // deep space: brooding minor
      bass: [-15, null, -15, -3, -15, null, -15, -8, -17, null, -17, -5, -17, null, -10, -12, -19, null, -19, -7, -19, null, -19, -12, -20, null, -20, -8, -17, null, -15, -13],
      lead: [9, null, null, 12, null, 16, null, 14, 12, null, null, null, 9, null, 7, null, 5, null, null, 9, null, 12, null, 10, 8, null, 7, null, 4, null, null, null],
      kick: "x...x...x...x...x...x...x...x.x.", snare: "....x.......x.......x.......x..x" },
    { bpm: 152, // fortress: driving metal
      bass: [-12, -12, 0, -12, -12, 0, -12, -10, -12, -12, 0, -12, -9, -8, -7, -5, -14, -14, -2, -14, -14, -2, -14, -12, -15, -15, -3, -15, -13, -12, -10, -8],
      lead: [12, null, 15, null, 17, null, 19, 17, 15, null, 12, null, 10, null, 12, null, 14, null, 17, null, 19, null, 22, 21, 19, null, 17, null, 15, 14, 12, null],
      kick: "x..xx...x..xx...x..xx...x..x.xx.", snare: "....x.......x.......x.......xxxx" },
    { bpm: 132, // reich of steel: martial march
      bass: [-15, null, -8, null, -15, null, -8, null, -20, null, -13, null, -20, null, -13, null, -17, null, -10, null, -17, null, -10, null, -15, null, -10, null, -8, null, -5, null],
      lead: [9, 9, 12, null, 16, 16, 14, 12, 11, null, 8, null, 4, null, 8, 11, 12, 12, 14, null, 16, 17, 19, null, 21, null, 17, 16, 14, null, 12, null],
      kick: "x...x...x...x...x...x...x...x...", snare: "..x...xx..x...x...x...xx..x.xxxx" },
  ];
  playSong(i: number) { this.music = i; this.step = 0; this.nextT = (this.ctx?.currentTime ?? 0) + 0.05; }
  stopSong() { this.music = -1; }
  tick() {
    const c = this.ctx; const song = this.songs[this.music]; if (!c || !song) return;
    const dt = 60 / song.bpm / 4;
    if (this.nextT < c.currentTime - 0.2) this.nextT = c.currentTime;
    while (this.nextT < c.currentTime + 0.12) {
      const i = this.step % 32, t = this.nextT;
      const b = song.bass[i]; if (b !== null && b !== undefined) this.fm(N(b), dt * 1.8, 1, 2.2, 0.16, t, 0, "sawtooth");
      const l = song.lead[i]; if (l !== null && l !== undefined) { this.fm(N(l), dt * 2.6, 2, 1.2, 0.07, t, 0, "square"); this.fm(N(l) * 1.006, dt * 2.6, 3, 0.8, 0.04, t); }
      if (song.kick[i] === "x") this.fm(140, 0.12, 0.5, 4, 0.35, t, -90);
      if (song.snare[i] === "x") this.noise(0.12, 0.25, 4000, t);
      if (i % 2 === 0) this.noise(0.03, 0.05, 9000, t);
      this.step++; this.nextT += dt;
    }
  }
}

export class Game {
  ctx: CanvasRenderingContext2D;
  input = new Set<string>();
  au = new Audio();
  state: "title" | "intro" | "play" | "pause" | "over" | "win" = "title";
  player = { x: 70, y: H / 2, inv: 0, alive: true, respawn: 0 };
  // Gradius power bar
  cursor = -1; speed = 0; missile = false; weapon: "shot" | "double" | "laser" = "shot"; options = 0; shield = 0;
  lives = 3; score = 0; hi = 0; stage = 0;
  charge = 0; cool = 0; mcool = 0; firePrev = false;
  bullets: Bullet[] = []; enemies: Enemy[] = []; parts: Particle[] = []; caps: Capsule[] = [];
  trail: Vec[] = [];
  scroll = 0; time = 0; spawnT = 0; bossOn = false; shake = 0; flash = 0; introT = 0;
  stars: { x: number; y: number; z: number }[] = [];
  raf = 0; last = 0;

  constructor(public canvas: HTMLCanvasElement) {
    const c = canvas.getContext("2d");
    if (!c) throw new Error("Canvas not supported");
    this.ctx = c; c.imageSmoothingEnabled = false;
    this.hi = Number(localStorage.getItem("starlance-hi") ?? 0) || 0;
    for (let i = 0; i < 120; i++) this.stars.push({ x: Math.random() * W, y: Math.random() * H, z: Math.random() * 3 + 0.3 });
  }

  start() { window.addEventListener("keydown", this.kd); window.addEventListener("keyup", this.ku); this.last = performance.now(); this.raf = requestAnimationFrame(this.loop); }
  stop() { cancelAnimationFrame(this.raf); window.removeEventListener("keydown", this.kd); window.removeEventListener("keyup", this.ku); this.au.stopSong(); }

  kd = (e: KeyboardEvent) => {
    const k = KEYS[e.code]; if (!k) return;
    e.preventDefault(); this.au.ensure();
    if (e.repeat) return;
    if (k === "mute") this.au.toggleMute();
    if (k === "pause" && (this.state === "play" || this.state === "pause")) this.state = this.state === "play" ? "pause" : "play";
    if ((k === "start" || k === "fire") && (this.state === "title" || this.state === "over" || this.state === "win")) { this.reset(); return; }
    if (k === "power" && this.state === "play") this.activatePower();
    this.input.add(k);
  };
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
      if (b(1) || b(3) || b(5) || b(4)) now.add("power");
      if (b(9)) now.add("start");
      if (b(8)) now.add("mute");
    }
    const pressed = (k: string) => now.has(k) && !this.padPrev.has(k);
    if (now.size) this.au.ensure();
    if (pressed("mute")) this.au.toggleMute();
    if (pressed("start") || pressed("fire")) {
      if (this.state === "title" || this.state === "over" || this.state === "win") { this.reset(); this.padPrev = now; return; }
    }
    if (pressed("start") && (this.state === "play" || this.state === "pause")) this.state = this.state === "play" ? "pause" : "play";
    if (pressed("power") && this.state === "play") this.activatePower();
    for (const k of ["up", "down", "left", "right", "fire"]) {
      if (now.has(k)) { this.input.add(k); this.padHeld.add(k); }
      else if (this.padHeld.has(k)) { this.input.delete(k); this.padHeld.delete(k); }
    }
    this.padPrev = now;
  }
  ku = (e: KeyboardEvent) => { const k = KEYS[e.code]; if (k) this.input.delete(k); };

  reset() {
    this.lives = 3; this.score = 0; this.stage = 0; this.losePowers();
    this.beginStage();
  }
  losePowers() { this.cursor = -1; this.speed = 0; this.missile = false; this.weapon = "shot"; this.options = 0; this.shield = 0; }
  beginStage() {
    this.state = "intro"; this.introT = 150;
    this.bullets = []; this.enemies = []; this.parts = []; this.caps = []; this.trail = [];
    this.player = { x: 70, y: H / 2, inv: 120, alive: true, respawn: 0 };
    this.scroll = 0; this.spawnT = 60; this.bossOn = false; this.input.clear();
    this.au.playSong(this.stage);
  }

  loop = (now: number) => {
    let dt = (now - this.last) / 16.667; this.last = now;
    if (dt > 3) dt = 3;
    this.au.tick();
    this.pollPad();
    if (this.state === "intro") { this.introT -= dt; this.time += dt; this.scroll += 1.2 * dt; this.updateStars(dt); if (this.introT <= 0) this.state = "play"; }
    else if (this.state === "play") this.update(dt);
    else if (this.state !== "pause") { this.time += dt * 0.5; this.scroll += 0.6 * dt; this.updateStars(dt * 0.5); }
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  updateStars(dt: number) { for (const s of this.stars) { s.x -= s.z * dt * (this.stage === 0 ? 1.4 : 0.5); if (s.x < 0) { s.x = W; s.y = Math.random() * H; } } }

  // collision bounds per stage
  top(x: number) {
    const u = x + this.scroll;
    if (this.stage === 1) return 16 + Math.floor(hash(Math.floor(u / 48)) * 3) * 12;
    return 14;
  }
  bot(x: number) {
    const u = x + this.scroll;
    if (this.stage === 1) return H - 18 - Math.floor(hash(Math.floor(u / 48) + 50) * 3) * 12;
    if (this.stage === 2) return H - 26;
    return H - 14;
  }

  update(dt: number) {
    this.time += dt; this.scroll += (this.bossOn ? 0.4 : 1.2) * dt;
    this.updateStars(dt);
    const p = this.player, inp = this.input;
    if (this.shake > 0) this.shake -= dt; if (this.flash > 0) this.flash -= dt;

    if (p.alive) {
      const sp = (1.5 + this.speed * 0.55) * dt;
      if (inp.has("up")) p.y -= sp; if (inp.has("down")) p.y += sp;
      if (inp.has("left")) p.x -= sp; if (inp.has("right")) p.x += sp;
      p.x = Math.max(12, Math.min(W - 20, p.x));
      p.y = Math.max(14, Math.min(H - 10, p.y));
      if (p.inv > 0) p.inv -= dt;
      const lastT = this.trail[0];
      if (!lastT || Math.abs(lastT.x - p.x) + Math.abs(lastT.y - p.y) > 0.5) { this.trail.unshift({ x: p.x, y: p.y }); if (this.trail.length > 80) this.trail.pop(); }

      const fire = inp.has("fire");
      this.cool -= dt; this.mcool -= dt;
      if (fire) {
        this.charge = Math.min(70, this.charge + dt);
        if (this.cool <= 0) { this.shoot(); this.cool = this.weapon === "laser" ? 4 : 7; }
      } else if (this.firePrev && this.charge >= 50) {
        this.bullets.push({ x: p.x + 14, y: p.y, vx: 7, vy: 0, dmg: 6, r: 12, kind: "charge", color: "#ffd23d", dead: false, hits: new Set() });
        this.au.charge(); this.shake = 6;
      }
      if (!fire) this.charge = 0;
      this.firePrev = fire;
    } else {
      p.respawn -= dt;
      if (p.respawn <= 0) {
        if (this.lives <= 0) { this.state = "over"; this.au.stopSong(); this.au.fm(300, 1.5, 1, 4, 0.2, 0, -250, "sawtooth"); return; }
        p.alive = true; p.x = 70; p.y = H / 2; p.inv = 150; this.trail = [];
      }
    }

    this.spawn(dt);

    for (const b of this.bullets) {
      if (b.kind === "missile") {
        const floor = this.bot(b.x) - 4;
        if (b.y >= floor) { b.y = floor; b.vy = 0; b.vx = 3.2; } else { b.vy = Math.min(3, b.vy + 0.15 * dt); }
      }
      if (b.kind === "enemy" && b.vy !== 0 && Math.abs(b.vx) < 0.01 && b.color === "#c8c8c8") b.vy += 0.05 * dt; // flak shells arc
      b.x += b.vx * dt; b.y += b.vy * dt;
    }

    for (const e of this.enemies) this.updateEnemy(e, dt);

    for (const b of this.bullets) {
      if (b.kind === "enemy" || b.dead) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0 || b.hits?.has(e)) continue;
        const rx = b.kind === "laser" ? 14 : b.r;
        if (Math.abs(b.x - e.x) < rx + e.r && Math.abs(b.y - e.y) < b.r + e.r) {
          e.hp -= b.dmg; this.spark(b.x, b.y);
          if (b.hits) b.hits.add(e); else b.dead = true;
          if (e.hp <= 0) this.kill(e); else this.au.hit();
          if (!b.hits) break;
        }
      }
      if (b.kind !== "charge" && b.kind !== "missile" && (b.y < this.top(b.x) || b.y > this.bot(b.x))) b.dead = true;
    }
    this.bullets = this.bullets.filter((b) => !b.dead && b.x > -20 && b.x < W + 30 && b.y > -20 && b.y < H + 20);

    if (p.alive && p.inv <= 0) {
      let hit = p.y < this.top(p.x) + 3 || p.y > this.bot(p.x) - 3;
      for (const b of this.bullets) if (b.kind === "enemy" && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 < (b.r + 3) ** 2) { b.dead = true; hit = true; }
      for (const e of this.enemies) if (e.hp > 0 && Math.abs(e.x - p.x) < e.r + 6 && Math.abs(e.y - p.y) < e.r * (e.kind === "zeppelin" || e.kind === "boss" ? 0.6 : 1) + 4) { hit = true; if (e.kind !== "boss" && e.kind !== "zeppelin") { e.hp = 0; this.kill(e); } }
      if (hit) this.hurt();
    }
    for (const u of this.caps) {
      u.x -= 0.9 * dt; u.t += dt;
      if (p.alive && Math.abs(u.x - p.x) < 12 && Math.abs(u.y - p.y) < 12) {
        u.x = -99; this.score += 100; this.au.capsule();
        if (u.blue) { for (const e of this.enemies) if (e.kind !== "boss" && e.kind !== "zeppelin") { e.hp = 0; this.kill(e); } this.flash = 10; }
        else this.cursor = (this.cursor + 1) % SLOTS.length;
      }
    }
    this.caps = this.caps.filter((u) => u.x > -20);
    this.enemies = this.enemies.filter((e) => e.hp > 0 && e.x > -80 && e.y < H + 60 && e.y > -60);

    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.95; q.vy *= 0.95; q.life -= dt; }
    this.parts = this.parts.filter((q) => q.life > 0);
  }

  activatePower() {
    const s = SLOTS[this.cursor]; if (!s) return;
    let ok = true;
    if (s === "SPEED") { if (this.speed < 5) this.speed++; else ok = false; }
    else if (s === "MISSILE") { if (!this.missile) this.missile = true; else ok = false; }
    else if (s === "DOUBLE") { if (this.weapon !== "double") this.weapon = "double"; else ok = false; }
    else if (s === "LASER") { if (this.weapon !== "laser") this.weapon = "laser"; else ok = false; }
    else if (s === "OPTION") { if (this.options < 4) this.options++; else ok = false; }
    else { if (this.shield <= 0) this.shield = 5; else ok = false; }
    if (ok) { this.cursor = -1; this.au.power(); }
  }

  optionPos(i: number): Vec | undefined { return this.trail[Math.min(this.trail.length - 1, (i + 1) * 16)]; }

  shoot() {
    const p = this.player;
    const sources: Vec[] = [{ x: p.x + 12, y: p.y }];
    for (let i = 0; i < this.options; i++) { const o = this.optionPos(i); if (o) sources.push({ x: o.x + 6, y: o.y }); }
    for (const s of sources) {
      if (this.weapon === "laser") this.bullets.push({ x: s.x + 10, y: s.y, vx: 11, vy: 0, dmg: 1, r: 2, kind: "laser", color: "#5ef0ff", dead: false, hits: new Set() });
      else {
        this.bullets.push({ x: s.x, y: s.y, vx: 8, vy: 0, dmg: 1, r: 3, kind: "shot", color: "#ffe66d", dead: false });
        if (this.weapon === "double") this.bullets.push({ x: s.x, y: s.y, vx: 5.7, vy: -5.7, dmg: 1, r: 3, kind: "shot", color: "#ffe66d", dead: false });
      }
      if (this.missile && this.mcool <= 0) this.bullets.push({ x: s.x - 4, y: s.y + 4, vx: 1.2, vy: 1, dmg: 2, r: 4, kind: "missile", color: "#ff9d3d", dead: false });
    }
    if (this.missile && this.mcool <= 0) this.mcool = 28;
    if (this.weapon === "laser") this.au.laser(); else this.au.shot();
  }

  spawn(dt: number) {
    if (this.bossOn) return;
    if (this.scroll > STAGE_LEN) {
      this.bossOn = true;
      const hp = [220, 320, 420][this.stage] ?? 300;
      this.mk("boss", W + 90, H / 2, hp, 30, 10000, false);
      this.au.fm(60, 1.6, 0.5, 6, 0.3, 0, 30, "sawtooth");
      return;
    }
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const prog = this.scroll / STAGE_LEN;
    this.spawnT = Math.max(30, 85 - prog * 30 - this.stage * 8);
    const r = Math.random(), y = 50 + Math.random() * (H - 110), hpB = this.stage;
    if (this.stage === 0) {
      if (r < 0.45) this.wave("fighter", y, 1 + hpB);
      else if (r < 0.7) for (let i = 0; i < 3; i++) this.mk("asteroid", W + 20 + i * 40, 30 + Math.random() * (H - 60), 5, 11, 200, false);
      else this.wave("drone", y, 2, 3);
    } else if (this.stage === 1) {
      if (r < 0.35) this.wave("fighter", y, 2);
      else if (r < 0.65) { const ceil = Math.random() < 0.5; this.mk("turret", W + 20, 0, 6, 9, 300, Math.random() < 0.4, ceil); }
      else if (r < 0.85) this.mk("walker", W + 20, this.bot(W) - 14, 14, 13, 600, true);
      else this.wave("drone", y, 3, 4);
    } else {
      if (r < 0.4) this.wave("plane", y, 2);
      else if (r < 0.6) this.mk("v2", 140 + Math.random() * 280, H - 20, 3, 7, 400, false);
      else if (r < 0.8) this.mk("flak", W + 20, H - 32, 8, 10, 300, Math.random() < 0.4);
      else if (prog > 0.15 && !this.enemies.some((e) => e.kind === "zeppelin")) this.mk("zeppelin", W + 70, 60 + Math.random() * 70, 40, 34, 2000, true);
      else this.wave("plane", y, 2);
    }
  }
  wave(kind: Kind, y: number, hp: number, n = 5) { for (let i = 0; i < n; i++) this.mk(kind, W + 20 + i * 24, y, hp, 8, 100, i === n - 1); }
  mk(kind: Kind, x: number, y: number, hp: number, r: number, score: number, drop: boolean, ceil = false) {
    this.enemies.push({ kind, x, y, baseY: y, hp, maxHp: hp, t: Math.random() * 6, r, vx: 0, vy: kind === "v2" ? 0 : 0, score, fire: 50 + Math.random() * 80, drop, ceil });
  }

  updateEnemy(e: Enemy, dt: number) {
    e.t += dt; const p = this.player;
    const aim = () => Math.atan2(p.y - e.y, p.x - e.x);
    if (e.kind === "fighter") { e.x -= 2.1 * dt; e.y = e.baseY + Math.sin(e.t * 0.07) * 34; }
    else if (e.kind === "plane") { e.x -= 2.4 * dt; e.y = e.baseY + Math.sin(e.t * 0.05) * 18 + (e.x < W * 0.5 ? (p.y - e.y) * 0.01 : 0); }
    else if (e.kind === "asteroid") { e.x -= 1.4 * dt; e.y += Math.sin(e.t * 0.02) * 0.3; }
    else if (e.kind === "drone") { e.x -= 1.7 * dt; if (e.x < W - 90) e.y += Math.sign(p.y - e.y) * 1.1 * dt; }
    else if (e.kind === "turret") { e.x -= 1.2 * dt; e.y = e.ceil ? this.top(e.x) + 6 : this.bot(e.x) - 6; }
    else if (e.kind === "walker") { e.x -= 0.8 * dt; e.y = this.bot(e.x) - 14 + Math.abs(Math.sin(e.t * 0.1)) * -2; }
    else if (e.kind === "flak") { e.x -= 1.2 * dt; }
    else if (e.kind === "zeppelin") { if (e.x > W - 120) e.x -= 0.9 * dt; else e.x -= 0.25 * dt; e.y = e.baseY + Math.sin(e.t * 0.015) * 10; }
    else if (e.kind === "v2") {
      if (e.t < 70) { e.vy = Math.max(-4, e.vy - 0.12 * dt); e.y += e.vy * dt; e.vx = 0; }
      else { if (e.vx === 0) { const a = aim(); e.vx = Math.cos(a) * 3.2; e.vy = Math.sin(a) * 3.2; this.au.fm(300, 0.3, 2, 3, 0.06, 0, 300); } e.x += e.vx * dt; e.y += e.vy * dt; }
      if (Math.random() < 0.6) this.parts.push({ x: e.x, y: e.y + (e.t < 70 ? 8 : 0), vx: (Math.random() - 0.5) * 0.4, vy: 0.4, life: 22, max: 22, color: Math.random() < 0.5 ? "#c8c8c8" : "#ffb347", size: 3 });
      return;
    } else { // boss
      if (e.x > W - (this.stage === 2 ? 115 : 90)) e.x -= 0.7 * dt;
      e.y = H / 2 + Math.sin(e.t * 0.018) * (this.stage === 1 ? 50 : 70);
    }
    e.fire -= dt;
    if (e.fire > 0 || e.x > W - 4 || !p.alive) return;
    const s = 1.7 + this.stage * 0.3;
    const shot = (a: number, c = "#ff6b3d", sp = s) => this.bullets.push({ x: e.x - e.r * 0.5, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: 1, r: 3, kind: "enemy", color: c, dead: false });
    if (e.kind === "boss") {
      const phase = Math.floor(e.t / 220) % 3, a = aim();
      if (phase === 0) for (let i = -3; i <= 3; i++) shot(Math.PI + i * 0.2);
      else if (phase === 1) for (let i = 0; i < 3; i++) shot(a + (i - 1) * 0.12, "#ff3dd0", s * 1.3);
      else for (let i = 0; i < 14; i++) shot((i / 14) * Math.PI * 2 + e.t * 0.05, "#ffd23d");
      if (this.stage === 2 && Math.random() < 0.4) this.mk("v2", e.x - 20, e.y + 20, 3, 7, 400, false);
      e.fire = e.hp < e.maxHp / 2 ? 32 : 48;
    } else if (e.kind === "zeppelin") { for (let i = 0; i < 3; i++) shot(aim() + (i - 1) * 0.25); e.fire = 70; }
    else if (e.kind === "flak") { const a = -Math.PI / 2 - 0.5 - Math.random() * 0.6; this.bullets.push({ x: e.x, y: e.y - 8, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, dmg: 1, r: 3, kind: "enemy", color: "#ffd23d", dead: false }); e.fire = 60; this.au.fm(220, 0.08, 1, 3, 0.05); }
    else if (e.kind === "asteroid") e.fire = 9999;
    else if (e.kind === "fighter" || e.kind === "plane") { if (Math.random() < 0.3) shot(aim()); e.fire = 110; }
    else { shot(aim()); e.fire = 100 + Math.random() * 60 - this.stage * 12; }
  }

  kill(e: Enemy) {
    this.score += e.score;
    if (this.score > this.hi) { this.hi = this.score; localStorage.setItem("starlance-hi", String(this.hi)); }
    const big = e.kind === "boss" || e.kind === "zeppelin" || e.kind === "walker";
    this.explode(e.x, e.y, big ? 3 : 1);
    if (e.kind === "boss") for (let i = 0; i < 8; i++) setTimeout(() => this.explode(e.x + (Math.random() - 0.5) * 70, e.y + (Math.random() - 0.5) * 70, 2), i * 120);
    this.au.boom(big);
    if (big) this.shake = e.kind === "boss" ? 34 : 10;
    if (e.drop || (e.kind !== "boss" && Math.random() < 0.04)) this.caps.push({ x: e.x, y: e.y, t: 0, blue: Math.random() < 0.08 });
    if (e.kind === "asteroid" && e.r > 7) for (let i = 0; i < 2; i++) { this.mk("asteroid", e.x, e.y + (i ? 8 : -8), 2, 6, 50, false); }
    if (e.kind === "boss") {
      this.bossOn = false; this.flash = 25; this.bullets = this.bullets.filter((b) => b.kind !== "enemy");
      this.score += 20000; this.au.stopSong();
      setTimeout(() => {
        if (this.state !== "play") return;
        if (this.stage >= 2) { this.state = "win"; return; }
        this.stage++; this.beginStage();
      }, 2500);
    }
  }

  hurt() {
    const p = this.player;
    if (this.shield > 0) { this.shield--; p.inv = 50; this.au.fm(500, 0.2, 1.5, 3, 0.15, 0, -200); return; }
    this.explode(p.x, p.y, 2); this.au.die(); this.shake = 20;
    p.alive = false; p.respawn = 110; this.lives--; this.charge = 0;
    for (let i = 0; i < this.options; i++) { const o = this.optionPos(i); if (o) this.caps.push({ x: o.x, y: o.y, t: 0, blue: false }); }
    this.losePowers();
  }

  spark(x: number, y: number) { for (let i = 0; i < 3; i++) this.parts.push({ x, y, vx: Math.random() * 2 - 2, vy: Math.random() * 2 - 1, life: 8, max: 8, color: "#fff", size: 2 }); }
  explode(x: number, y: number, scale: number) {
    const cols = ["#fff8d0", "#ffe66d", "#ffb347", "#ff6b3d", "#c0392b", "#555"];
    for (let i = 0; i < 18 * scale; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * 2.4 * scale + 0.4;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 18 + Math.random() * 26, max: 44, color: cols[Math.floor(Math.random() * cols.length)] ?? "#fff", size: Math.random() < 0.4 ? 4 : 2 });
    }
  }

  // ---------------------------------------------------------------- rendering
  draw() {
    const c = this.ctx;
    c.save();
    if (this.shake > 0) c.translate(Math.round((Math.random() - 0.5) * this.shake * 0.5), Math.round((Math.random() - 0.5) * this.shake * 0.5));
    if (this.state === "title") this.bgSpace(c); else [this.bgSpace, this.bgFortress, this.bgReich][this.stage]?.call(this, c);
    for (const u of this.caps) this.drawCapsule(c, u);
    for (const e of this.enemies) this.drawEnemy(c, e);
    for (const b of this.bullets) this.drawBullet(c, b);
    if (this.state !== "title") this.drawPlayer(c);
    for (const q of this.parts) { c.globalAlpha = Math.max(0, Math.min(1, q.life / q.max * 1.5)); c.fillStyle = q.color; c.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size); }
    c.globalAlpha = 1;
    if (this.state !== "title") this.fgStage(c);
    c.restore();
    if (this.flash > 0) { c.fillStyle = `rgba(255,255,255,${this.flash / 25})`; c.fillRect(0, 0, W, H); }
    this.drawHud(c);
  }

  grad(c: CanvasRenderingContext2D, stops: string[]) {
    // banded gradient, 16-bit style (no smooth blend)
    const band = Math.ceil(H / stops.length);
    stops.forEach((s, i) => { c.fillStyle = s; c.fillRect(0, i * band, W, band + 1); });
  }

  bgSpace(c: CanvasRenderingContext2D) {
    this.grad(c, ["#05030f", "#080520", "#0c082e", "#120a3a", "#170c44", "#120a3a", "#0c082e", "#080520"]);
    // nebula
    const nx = 300 - (this.scroll * 0.08) % 900;
    for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? "rgba(140,40,160,0.10)" : "rgba(40,90,200,0.10)"; c.beginPath(); c.ellipse(nx + i * 26, 110 + Math.sin(i) * 30, 70 - i * 3, 34, 0.3, 0, 7); c.fill(); }
    // ringed planet
    const px = 400 - (this.scroll * 0.04) % 800;
    c.fillStyle = "#3a2a6e"; c.beginPath(); c.arc(px, 70, 34, 0, 7); c.fill();
    c.fillStyle = "#56409a"; c.beginPath(); c.arc(px - 8, 62, 24, 0, 7); c.fill();
    c.fillStyle = "#7a63c8"; c.fillRect(px - 20, 52, 12, 4);
    c.strokeStyle = "#b39ae0"; c.lineWidth = 2; c.beginPath(); c.ellipse(px, 70, 56, 9, -0.25, 0, 7); c.stroke(); c.lineWidth = 1;
    for (const s of this.stars) { c.fillStyle = s.z > 2.4 ? "#ffffff" : s.z > 1.4 ? "#a0b4ff" : "#4a4a90"; const len = this.stage === 0 && s.z > 2.4 ? 4 : 1; c.fillRect(Math.round(s.x), Math.round(s.y), len, 1); }
  }

  bgFortress(c: CanvasRenderingContext2D) {
    this.grad(c, ["#0a0a12", "#10101c", "#151526", "#1a1a30", "#151526", "#10101c"]);
    // far girder lattice
    const off = (this.scroll * 0.35) % 64;
    c.strokeStyle = "#262640";
    for (let x = -off; x < W + 64; x += 64) { c.strokeRect(x, 40, 64, 190); c.beginPath(); c.moveTo(x, 40); c.lineTo(x + 64, 230); c.moveTo(x + 64, 40); c.lineTo(x, 230); c.stroke(); }
    // mid pipes
    const off2 = (this.scroll * 0.6) % 120;
    for (let x = -off2; x < W + 120; x += 120) { c.fillStyle = "#2c2c48"; c.fillRect(x, 0, 14, H); c.fillStyle = "#3c3c60"; c.fillRect(x + 3, 0, 3, H); c.fillStyle = "#e0a030"; c.fillRect(x - 2, 120, 18, 6); }
  }

  bgReich(c: CanvasRenderingContext2D) {
    this.grad(c, ["#2a1838", "#4a2440", "#7a3440", "#a84a38", "#d06c34", "#e89040", "#f0b050", "#c07840"]);
    c.fillStyle = "#ffe0a0"; c.beginPath(); c.arc(330, 170, 26, 0, 7); c.fill();
    c.fillStyle = "#ffd070"; c.fillRect(304, 176, 52, 3); c.fillRect(306, 184, 48, 2);
    // clouds
    const co = (this.scroll * 0.15) % 600;
    for (let i = 0; i < 6; i++) { const x = ((i * 130 - co) % 780 + 780) % 780 - 150; c.fillStyle = "rgba(120,60,80,0.55)"; c.fillRect(x, 50 + (i % 3) * 22, 110, 8); c.fillRect(x + 15, 44 + (i % 3) * 22, 70, 6); c.fillStyle = "rgba(255,190,140,0.35)"; c.fillRect(x + 15, 44 + (i % 3) * 22, 70, 2); }
    // distant city silhouette (gabled roofs, spires, chimneys)
    this.city(c, 0.3, 200, "#4a2a3a", 1);
    this.city(c, 0.6, 222, "#2e1a26", 2);
  }

  city(c: CanvasRenderingContext2D, par: number, base: number, color: string, seed: number) {
    const u = this.scroll * par, wdt = 28, start = Math.floor(u / wdt);
    c.fillStyle = color;
    for (let i = -1; i < W / wdt + 2; i++) {
      const n = start + i, x = n * wdt - u, h = 18 + hash(n * seed) * 34, kind = Math.floor(hash(n * seed + 9) * 6);
      c.fillRect(x, base - h, wdt - 2, h + 60);
      if (kind === 0) { c.fillRect(x + 10, base - h - 26, 6, 26); c.beginPath(); c.moveTo(x + 8, base - h - 26); c.lineTo(x + 13, base - h - 44); c.lineTo(x + 18, base - h - 26); c.fill(); }
      else if (kind <= 2) { c.beginPath(); c.moveTo(x - 1, base - h); c.lineTo(x + wdt / 2 - 1, base - h - 14); c.lineTo(x + wdt - 1, base - h); c.fill(); }
      else if (kind === 3) { c.fillRect(x + 4, base - h - 20, 5, 20); c.fillRect(x + 16, base - h - 14, 5, 14); }
      else if (kind === 4) { c.fillRect(x + 2, base - h - 8, wdt - 6, 8); c.fillRect(x + 8, base - h - 16, 10, 8); }
    }
  }

  fgStage(c: CanvasRenderingContext2D) {
    if (this.stage === 1) {
      for (let x = 0; x < W; x += 4) {
        const t = this.top(x), b = this.bot(x);
        c.fillStyle = "#4a4a68"; c.fillRect(x, 0, 4, t); c.fillRect(x, b, 4, H - b);
        c.fillStyle = "#8888a8"; c.fillRect(x, t - 3, 4, 3); c.fillRect(x, b, 4, 3);
        c.fillStyle = "#26263a"; c.fillRect(x, t - 1, 4, 1); c.fillRect(x, b + 3, 4, 1);
      }
      // rivets + hazard stripes
      const off = this.scroll % 24;
      for (let x = -off; x < W; x += 24) {
        c.fillStyle = "#b0b0c8"; c.fillRect(x + 4, this.top(x + 4) - 8, 2, 2); c.fillRect(x + 4, this.bot(x + 4) + 7, 2, 2);
        c.fillStyle = "#e0a030"; c.fillRect(x, H - 6, 12, 6); c.fillStyle = "#202020"; c.fillRect(x + 12, H - 6, 12, 6);
      }
    } else if (this.stage === 2) {
      // near ground: German-style buildings with lit windows
      const u = this.scroll, wdt = 46, start = Math.floor(u / wdt);
      for (let i = -1; i < W / wdt + 2; i++) {
        const n = start + i, x = n * wdt - u, h = 20 + hash(n * 3.7) * 26, base = H - 24;
        c.fillStyle = "#5a3a30"; c.fillRect(x, base - h, wdt - 4, h + 30);
        c.fillStyle = "#3a2420"; for (let k = 0; k < wdt - 4; k += 12) c.fillRect(x + k, base - h, 2, h); // timber frame
        c.fillStyle = "#2a1a1a"; c.beginPath(); c.moveTo(x - 3, base - h); c.lineTo(x + (wdt - 4) / 2, base - h - 18); c.lineTo(x + wdt - 1, base - h); c.fill();
        c.fillStyle = "#ffcf60"; for (let k = 6; k < wdt - 10; k += 12) if (hash(n + k) > 0.4) c.fillRect(x + k, base - h + 8, 4, 5);
      }
      c.fillStyle = "#3a2a22"; c.fillRect(0, H - 24, W, 24); c.fillStyle = "#6a4a34"; c.fillRect(0, H - 24, W, 2);
      const off = this.scroll % 16; c.fillStyle = "#2a1c18"; for (let x = -off; x < W; x += 16) c.fillRect(x, H - 16, 8, 2);
    }
  }

  drawCapsule(c: CanvasRenderingContext2D, u: Capsule) {
    const bob = Math.round(Math.sin(u.t * 0.12) * 2), x = Math.round(u.x), y = Math.round(u.y) + bob;
    c.fillStyle = "#3a2a2a"; c.fillRect(x - 7, y - 5, 14, 10);
    c.fillStyle = u.blue ? "#3d8cff" : "#ff7a1a"; c.fillRect(x - 6, y - 4, 12, 8);
    c.fillStyle = u.blue ? "#9dd0ff" : "#ffd080"; c.fillRect(x - 5, y - 3, 6, 2);
    c.fillStyle = "#c0c0c0"; c.fillRect(x - 8, y - 2, 2, 4); c.fillRect(x + 6, y - 2, 2, 4);
  }

  drawBullet(c: CanvasRenderingContext2D, b: Bullet) {
    const x = Math.round(b.x), y = Math.round(b.y);
    if (b.kind === "enemy") { c.fillStyle = "#fff"; c.fillRect(x - 3, y - 3, 6, 6); c.fillStyle = b.color; c.fillRect(x - 2, y - 2, 4, 4); return; }
    if (b.kind === "laser") { c.fillStyle = "#1a8cff"; c.fillRect(x - 16, y - 2, 28, 4); c.fillStyle = b.color; c.fillRect(x - 16, y - 1, 28, 2); return; }
    if (b.kind === "missile") { c.fillStyle = "#888"; c.fillRect(x - 5, y - 1, 8, 3); c.fillStyle = b.color; c.fillRect(x + 3, y - 1, 2, 3); c.fillStyle = "#ffe66d"; c.fillRect(x - 7, y, 2, 1); return; }
    if (b.kind === "charge") { const r = b.r + Math.sin(this.time) * 2; c.fillStyle = "#ff6b3d"; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = b.color; c.beginPath(); c.arc(x + 2, y, r * 0.7, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(x + 3, y, r * 0.35, 0, 7); c.fill(); return; }
    c.fillStyle = "#fff"; c.fillRect(x - 4, y - 1, 8, 3); c.fillStyle = b.color; c.fillRect(x - 6, y - 1, 3, 3);
  }

  drawPlayer(c: CanvasRenderingContext2D) {
    const p = this.player;
    for (let i = 0; i < this.options; i++) {
      const o = this.optionPos(i); if (!o) continue;
      const x = Math.round(o.x), y = Math.round(o.y), f = Math.floor(this.time / 4) % 2;
      c.fillStyle = "#802000"; c.fillRect(x - 5, y - 4, 10, 8); c.fillStyle = f ? "#ff7a1a" : "#ffb347"; c.fillRect(x - 4, y - 3, 8, 6); c.fillStyle = "#fff8d0"; c.fillRect(x - 2, y - 2, 3, 3);
    }
    if (!p.alive || this.state === "over" || this.state === "win" || (p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0)) return;
    const x = Math.round(p.x), y = Math.round(p.y);
    // exhaust
    c.fillStyle = Math.random() < 0.5 ? "#ff9d3d" : "#ffe66d"; c.fillRect(x - 17 - Math.floor(Math.random() * 4), y - 1, 6, 3);
    // body: steel fuselage with brass trim (steampunk fighter)
    c.fillStyle = "#2a2a3a"; c.fillRect(x - 12, y - 4, 22, 9);
    c.fillStyle = "#8a90a8"; c.fillRect(x - 11, y - 3, 20, 6);
    c.fillStyle = "#c8d0e8"; c.fillRect(x - 10, y - 3, 18, 2);
    c.fillStyle = "#b08030"; c.fillRect(x - 11, y + 2, 20, 1);
    // wings
    c.fillStyle = "#5a6078"; c.fillRect(x - 8, y - 9, 10, 5); c.fillRect(x - 8, y + 5, 10, 5);
    c.fillStyle = "#c8d0e8"; c.fillRect(x - 8, y - 9, 10, 1);
    c.fillStyle = "#b08030"; c.fillRect(x - 12, y - 7, 4, 3); c.fillRect(x - 12, y + 5, 4, 3);
    // cockpit
    c.fillStyle = "#5ef0ff"; c.fillRect(x - 2, y - 5, 5, 2);
    // nose + propeller
    c.fillStyle = "#b08030"; c.fillRect(x + 10, y - 2, 3, 5);
    const pf = Math.floor(this.time / 2) % 2;
    c.fillStyle = "#e0e0e0"; if (pf) c.fillRect(x + 13, y - 7, 2, 15); else c.fillRect(x + 13, y - 3, 2, 7);
    if (this.shield > 0) { c.strokeStyle = this.shield > 2 ? "#5ef0ff" : "#3d8cff"; c.beginPath(); c.arc(x + 2, y, 15, -1.2, 1.2); c.stroke(); c.beginPath(); c.arc(x + 2, y, 17, -1, 1); c.stroke(); }
    if (this.charge > 10) { const k = this.charge / 70; c.fillStyle = this.charge >= 50 ? (Math.floor(this.time / 3) % 2 ? "#fff" : "#ffd23d") : "#ff7a1a"; c.beginPath(); c.arc(x + 18, y, 2 + k * 6, 0, 7); c.fill(); }
  }

  drawEnemy(c: CanvasRenderingContext2D, e: Enemy) {
    const x = Math.round(e.x), y = Math.round(e.y), dmg = e.hp < e.maxHp && Math.floor(this.time / 3) % 2 === 0;
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    switch (e.kind) {
      case "fighter":
        R(-8, -2, 16, 5, "#401020"); R(-7, -1, 14, 3, e.drop ? "#ff4040" : "#c03050"); R(-2, -6, 6, 4, "#802040"); R(-2, 3, 6, 4, "#802040"); R(-6, -1, 3, 1, "#ffd0d0"); R(6, -1, 3, 3, "#ffe66d"); break;
      case "drone": {
        R(-6, -6, 12, 12, "#203040"); R(-5, -5, 10, 10, "#406080"); R(-3, -3, 4, 4, "#ff4d6d");
        const f = Math.floor(e.t / 3) % 2; R(-8, f ? -8 : 6, 16, 2, "#a0c0e0"); break;
      }
      case "asteroid": {
        const r = e.r; c.fillStyle = "#3a2e28"; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
        c.fillStyle = "#6a5848"; c.beginPath(); c.arc(x - 2, y - 2, r * 0.75, 0, 7); c.fill();
        c.fillStyle = "#3a2e28"; c.fillRect(x + Math.round(Math.cos(e.t * 0.05) * r * 0.4), y - 2, 3, 3); c.fillStyle = "#9a8470"; c.fillRect(x - r / 2, y - r / 2, 3, 2); break;
      }
      case "turret": {
        const s = e.ceil ? -1 : 1;
        R(-10, -2 * s - (s < 0 ? 4 : 0), 20, 6, "#505060"); R(-6, -6 * s - (s < 0 ? 4 : 0), 12, 4, "#707088");
        const a = Math.atan2(this.player.y - y, this.player.x - x);
        c.strokeStyle = "#c0c0d0"; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); c.stroke(); c.lineWidth = 1;
        R(-2, -2, 4, 4, "#ff4d6d"); break;
      }
      case "walker": {
        const st = Math.floor(e.t / 8) % 2;
        R(-14, -12, 28, 14, "#3a3a50"); R(-13, -11, 26, 4, "#7070a0"); R(-16, -6, 6, 4, "#c0c0d0"); R(-4, -9, 8, 4, "#ff4d6d");
        R(-10, 2, 4, st ? 12 : 10, "#505070"); R(6, 2, 4, st ? 10 : 12, "#505070"); R(-12, st ? 13 : 11, 8, 2, "#7070a0"); R(4, st ? 11 : 13, 8, 2, "#7070a0"); break;
      }
      case "plane": {
        R(-10, -2, 20, 5, "#3a4a2a"); R(-9, -1, 18, 2, "#6a7a4a"); R(-3, -6, 7, 13, "#4a5a34"); R(-3, -6, 7, 1, "#8a9a6a");
        R(7, -4, 3, 3, "#3a4a2a"); R(6, -1, 3, 1, "#202020"); R(-1, -1, 3, 3, "#d0d0d0"); R(-1, 0, 1, 1, "#202020");
        const pf = Math.floor(e.t / 2) % 2; R(-12, pf ? -5 : -2, 2, pf ? 11 : 5, "#d0d0d0"); if (e.drop) R(-8, -1, 3, 2, "#ff4040"); break;
      }
      case "v2": {
        const a = e.t < 70 ? -Math.PI / 2 : Math.atan2(e.vy, e.vx);
        c.save(); c.translate(x, y); c.rotate(a);
        c.fillStyle = "#202020"; c.fillRect(-9, -3, 18, 6); c.fillStyle = "#e0e0d0"; c.fillRect(-8, -2, 16, 4);
        c.fillStyle = "#202020"; c.fillRect(-4, -2, 4, 4); c.fillRect(-10, -5, 4, 10); c.fillStyle = "#c03030"; c.fillRect(8, -1, 3, 2);
        c.restore(); break;
      }
      case "flak": {
        R(-12, 0, 24, 10, "#4a4030"); R(-11, 1, 22, 2, "#7a6a50"); R(-10, 8, 20, 3, "#202020");
        R(-2, -12, 4, 13, "#606050"); R(2, -10, 3, 11, "#606050"); R(-6, -2, 12, 3, "#5a5040"); break;
      }
      case "zeppelin": {
        c.fillStyle = "#3a3a40"; c.beginPath(); c.ellipse(x, y, 46, 16, 0, 0, 7); c.fill();
        c.fillStyle = "#8a8a90"; c.beginPath(); c.ellipse(x, y - 2, 44, 13, 0, 0, 7); c.fill();
        c.fillStyle = "#b0b0b8"; c.fillRect(x - 36, y - 10, 70, 3);
        c.fillStyle = "#5a5a60"; for (let k = -36; k < 40; k += 10) c.fillRect(x + k, y - 13, 1, 24);
        R(30, -14, 14, 6, "#5a5a60"); R(30, 8, 14, 6, "#5a5a60"); R(38, -18, 4, 36, "#4a4a50");
        R(-14, 12, 26, 7, "#4a3a30"); R(-12, 14, 4, 2, "#ffcf60"); R(-4, 14, 4, 2, "#ffcf60"); R(4, 14, 4, 2, "#ffcf60");
        R(-46, -2, 4, 4, "#ff4d6d");
        this.hpBar(c, e, x - 30, y - 24, 60); break;
      }
      case "boss": this.drawBoss(c, e, x, y); break;
    }
    if (dmg && e.kind !== "boss" && e.kind !== "zeppelin") { c.globalAlpha = 0.5; c.fillStyle = "#fff"; c.fillRect(x - e.r, y - e.r, e.r * 2, e.r * 2); c.globalAlpha = 1; }
  }

  hpBar(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number, w: number) { c.fillStyle = "#200"; c.fillRect(x, y, w, 3); c.fillStyle = "#ff3d6d"; c.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 3); }

  drawBoss(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number) {
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    const hurtCol = e.hp < e.maxHp / 2 && Math.floor(this.time / 6) % 2 ? "#ff3d3d" : "#ffb347";
    if (this.stage === 0) { // space battlecruiser
      R(-60, -16, 110, 32, "#20203a"); R(-58, -14, 106, 10, "#5050a0"); R(-58, -14, 106, 2, "#9090e0"); R(-58, 4, 106, 8, "#30305a");
      R(-30, -32, 50, 16, "#30305a"); R(-26, -30, 42, 4, "#7070c0"); R(-10, -40, 14, 8, "#5050a0");
      R(-30, 16, 50, 14, "#30305a"); R(50, -10, 14, 20, "#3a3a60"); R(62, -6, 6, 12, Math.random() < 0.5 ? "#5ef0ff" : "#fff");
      for (let k = -50; k < 40; k += 14) R(k, -2, 6, 3, "#ffcf60");
      R(-66, -5, 10, 10, hurtCol); R(-64, -3, 4, 4, "#fff");
    } else if (this.stage === 1) { // fortress core
      R(-44, -50, 70, 100, "#2a2a3a"); R(-42, -48, 66, 96, "#4a4a68"); R(-42, -48, 66, 3, "#9090b0");
      for (let k = -40; k < 44; k += 16) { R(-50, k, 8, 8, "#707088"); R(-54, k + 2, 4, 4, "#c0c0d0"); }
      R(-34, -16, 30, 32, "#1a1a2a"); const pr = 10 + Math.sin(e.t * 0.2) * 2;
      c.fillStyle = hurtCol; c.beginPath(); c.arc(x - 19, y, pr, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(x - 19, y, pr / 3, 0, 7); c.fill();
      for (let k = -24; k <= 24; k += 12) R(-36, k > 0 ? 16 : -20, 40, 2, "#e0a030");
    } else { // giant armoured zeppelin dreadnought
      c.fillStyle = "#2a2a30"; c.beginPath(); c.ellipse(x, y, 80, 30, 0, 0, 7); c.fill();
      c.fillStyle = "#6a6a74"; c.beginPath(); c.ellipse(x, y - 4, 78, 25, 0, 0, 7); c.fill();
      c.fillStyle = "#9a9aa4"; c.fillRect(x - 66, y - 22, 130, 4);
      c.fillStyle = "#4a4a54"; for (let k = -66; k < 70; k += 12) c.fillRect(x + k, y - 26, 2, 48);
      R(54, -34, 26, 10, "#4a4a54"); R(54, 24, 26, 10, "#4a4a54"); R(70, -40, 6, 80, "#3a3a44");
      R(-40, 24, 70, 16, "#3a2a24"); for (let k = -36; k < 26; k += 10) R(k, 28, 5, 4, "#ffcf60");
      R(-30, 40, 8, 6, "#505050"); R(10, 40, 8, 6, "#505050");
      R(-88, -8, 14, 16, "#3a3a44"); R(-90, -4, 8, 8, hurtCol); R(-88, -2, 4, 4, "#fff");
    }
    // boss hp bar
    c.fillStyle = "#200"; c.fillRect(W / 2 - 90, H - 12, 180, 5); c.fillStyle = "#ff3d6d"; c.fillRect(W / 2 - 90, H - 12, 180 * Math.max(0, e.hp / e.maxHp), 5);
  }

  text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size = 8, color = "#fff", align: CanvasTextAlign = "left") {
    c.font = `${size}px "Press Start 2P", monospace`; c.textAlign = align;
    c.fillStyle = "#000"; c.fillText(s, x + 1, y + 1); c.fillStyle = color; c.fillText(s, x, y);
  }

  drawHud(c: CanvasRenderingContext2D) {
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (this.state === "title") {
      c.fillStyle = "rgba(0,0,0,0.35)"; c.fillRect(0, 60, W, 70);
      this.text(c, "THE REIGN OF THE", W / 2, 80, 12, "#c8d0e8", "center");
      this.text(c, "ZEPPELINES", W / 2 + 2, 112, 26, "#802000", "center");
      this.text(c, "ZEPPELINES", W / 2, 110, 26, "#ffb347", "center");
      if (blink) this.text(c, "PRESS START", W / 2, 158, 10, "#ffe66d", "center");
      this.text(c, "MOVE ARROWS/WASD/PAD  FIRE SPACE/Z/A (HOLD=CHARGE)", W / 2, 192, 6, "#c8d0e8", "center");
      this.text(c, "POWER-UP X/SHIFT/B  PAUSE P/START  MUTE M  FULLSCREEN F11", W / 2, 206, 6, "#c8d0e8", "center");
      this.text(c, "COLLECT ORANGE CAPSULES TO MOVE THE POWER BAR", W / 2, 222, 6, "#ff9d3d", "center");
      this.text(c, `HI ${String(this.hi).padStart(8, "0")}`, W / 2, 250, 8, "#fff", "center");
      return;
    }
    this.text(c, `1P ${String(this.score).padStart(8, "0")}`, 6, 12);
    this.text(c, `HI ${String(this.hi).padStart(8, "0")}`, W - 6, 12, 8, "#ffe66d", "right");
    for (let i = 0; i < Math.max(0, this.lives); i++) { c.fillStyle = "#c8d0e8"; c.fillRect(8 + i * 12, 18, 8, 4); c.fillStyle = "#b08030"; c.fillRect(16 + i * 12, 18, 2, 4); }
    // Gradius power bar
    const bw = 54, bx = W / 2 - (bw * SLOTS.length) / 2, by = H - 12;
    SLOTS.forEach((s, i) => {
      const x = bx + i * bw, sel = i === this.cursor;
      const owned = (s === "SPEED" && this.speed >= 5) || (s === "MISSILE" && this.missile) || (s === "DOUBLE" && this.weapon === "double") || (s === "LASER" && this.weapon === "laser") || (s === "OPTION" && this.options >= 4) || (s === "?" && this.shield > 0);
      c.fillStyle = sel ? (blink ? "#ff7a1a" : "#ffb347") : "#10204a"; c.fillRect(x + 1, by, bw - 2, 10);
      c.strokeStyle = "#5070c0"; c.strokeRect(x + 1.5, by + 0.5, bw - 3, 9);
      if (!owned || sel) this.text(c, s, x + bw / 2, by + 8, 6, sel ? "#200" : "#c8d8ff", "center");
    });
    if (this.state === "intro") {
      c.fillStyle = "rgba(0,0,0,0.5)"; c.fillRect(0, H / 2 - 26, W, 44);
      this.text(c, `STAGE ${this.stage + 1}`, W / 2, H / 2 - 6, 14, "#ffb347", "center");
      this.text(c, STAGE_NAMES[this.stage] ?? "", W / 2, H / 2 + 10, 8, "#c8d0e8", "center");
    }
    if (this.state === "pause") this.text(c, "PAUSE", W / 2, H / 2, 16, "#fff", "center");
    if (this.state === "over") {
      this.text(c, "GAME OVER", W / 2, H / 2 - 10, 20, "#ff4d6d", "center");
      if (blink) this.text(c, "PRESS START TO RETRY", W / 2, H / 2 + 20, 8, "#ffe66d", "center");
    }
    if (this.state === "win") {
      c.fillStyle = "rgba(0,0,0,0.5)"; c.fillRect(0, H / 2 - 40, W, 80);
      this.text(c, "MISSION COMPLETE", W / 2, H / 2 - 14, 16, "#ffb347", "center");
      this.text(c, "THE IRON EMPIRE HAS FALLEN", W / 2, H / 2 + 4, 8, "#c8d0e8", "center");
      this.text(c, `FINAL SCORE ${this.score}`, W / 2, H / 2 + 20, 8, "#fff", "center");
      if (blink) this.text(c, "PRESS START", W / 2, H / 2 + 34, 8, "#ffe66d", "center");
    }
  }
}
