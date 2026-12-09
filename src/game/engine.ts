// Retro side-scrolling shoot 'em up engine (canvas 2D, no dependencies).
export const W = 480;
export const H = 270;

type Vec = { x: number; y: number };
type Bullet = Vec & { vx: number; vy: number; dmg: number; r: number; pierce: boolean; enemy: boolean; color: string };
type EnemyKind = "flier" | "diver" | "turret" | "tank" | "boss";
type Enemy = Vec & { kind: EnemyKind; hp: number; maxHp: number; t: number; r: number; baseY: number; vx: number; score: number; fire: number; drop: boolean };
type Particle = Vec & { vx: number; vy: number; life: number; max: number; color: string; size: number };
type PowerUp = Vec & { kind: "S" | "W" | "O" | "B"; t: number };

const KEYS: Record<string, string> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right", Space: "fire", KeyZ: "fire", KeyJ: "fire",
  KeyP: "pause", Escape: "pause", Enter: "start", KeyM: "mute",
};

class Sfx {
  ctx: AudioContext | null = null;
  muted = false;
  ensure() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  tone(freq: number, dur: number, type: OscillatorType, vol = 0.08, slide = 0) {
    if (this.muted || !this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
  }
  noise(dur: number, vol = 0.15) {
    if (this.muted || !this.ctx) return;
    const c = this.ctx, buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 900; g.gain.value = vol;
    s.buffer = buf; s.connect(f).connect(g).connect(c.destination); s.start();
  }
}

export class Game {
  ctx: CanvasRenderingContext2D;
  input = new Set<string>();
  sfx = new Sfx();
  state: "title" | "play" | "pause" | "over" | "win" = "title";
  player = { x: 60, y: H / 2, inv: 0, alive: true, respawn: 0 };
  speed = 1; weapon = 0; options = 0; shield = 0;
  lives = 3; score = 0; hi = 0; stage = 1;
  charge = 0; cool = 0; firePrev = false;
  bullets: Bullet[] = []; enemies: Enemy[] = []; parts: Particle[] = []; pups: PowerUp[] = [];
  trail: Vec[] = [];
  scroll = 0; time = 0; spawnT = 0; bossOn = false; shake = 0; flash = 0;
  stars: { x: number; y: number; z: number }[] = [];
  raf = 0; last = 0;

  constructor(public canvas: HTMLCanvasElement) {
    const c = canvas.getContext("2d");
    if (!c) throw new Error("Canvas not supported");
    this.ctx = c;
    this.hi = Number(localStorage.getItem("starlance-hi") ?? 0) || 0;
    for (let i = 0; i < 90; i++) this.stars.push({ x: Math.random() * W, y: Math.random() * H, z: Math.random() * 3 + 0.3 });
  }

  start() {
    window.addEventListener("keydown", this.kd); window.addEventListener("keyup", this.ku);
    this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.kd); window.removeEventListener("keyup", this.ku);
  }
  kd = (e: KeyboardEvent) => {
    const k = KEYS[e.code]; if (!k) return;
    e.preventDefault(); this.sfx.ensure();
    if (e.repeat) return;
    if (k === "mute") this.sfx.muted = !this.sfx.muted;
    if (k === "pause" && (this.state === "play" || this.state === "pause")) this.state = this.state === "play" ? "pause" : "play";
    if ((k === "start" || k === "fire") && (this.state === "title" || this.state === "over" || this.state === "win")) { this.reset(); return; }
    this.input.add(k);
  };
  ku = (e: KeyboardEvent) => { const k = KEYS[e.code]; if (k) this.input.delete(k); };

  reset() {
    this.state = "play"; this.lives = 3; this.score = 0; this.stage = 1;
    this.speed = 1; this.weapon = 0; this.options = 0; this.shield = 0;
    this.bullets = []; this.enemies = []; this.parts = []; this.pups = []; this.trail = [];
    this.player = { x: 60, y: H / 2, inv: 120, alive: true, respawn: 0 };
    this.scroll = 0; this.time = 0; this.spawnT = 0; this.bossOn = false; this.input.clear();
    this.sfx.tone(440, 0.15, "square", 0.06, 440);
  }

  loop = (now: number) => {
    let dt = (now - this.last) / 16.667; this.last = now;
    if (dt > 3) dt = 3;
    if (this.state === "play") this.update(dt);
    else this.updateStars(dt * 0.5);
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  updateStars(dt: number) {
    for (const s of this.stars) { s.x -= s.z * dt; if (s.x < 0) { s.x = W; s.y = Math.random() * H; } }
  }

  terrainTop(x: number) { const u = x + this.scroll; return 18 + Math.sin(u * 0.013) * 10 + Math.sin(u * 0.041) * 5; }
  terrainBot(x: number) { const u = x + this.scroll; return H - 22 - Math.sin(u * 0.011 + 2) * 12 - Math.sin(u * 0.037) * 5; }

  update(dt: number) {
    this.time += dt; this.scroll += (this.bossOn ? 0.6 : 1.2) * dt;
    this.updateStars(dt);
    const p = this.player, inp = this.input;
    if (this.shake > 0) this.shake -= dt; if (this.flash > 0) this.flash -= dt;

    if (p.alive) {
      const sp = (1.6 + this.speed * 0.5) * dt;
      if (inp.has("up")) p.y -= sp; if (inp.has("down")) p.y += sp;
      if (inp.has("left")) p.x -= sp; if (inp.has("right")) p.x += sp;
      p.x = Math.max(10, Math.min(W - 20, p.x));
      p.y = Math.max(this.terrainTop(p.x) + 6, Math.min(this.terrainBot(p.x) - 6, p.y));
      if (p.inv > 0) p.inv -= dt;
      this.trail.unshift({ x: p.x, y: p.y }); if (this.trail.length > 40) this.trail.pop();

      // firing: tap = shots, hold = charge beam on release
      const fire = inp.has("fire");
      this.cool -= dt;
      if (fire) {
        this.charge = Math.min(60, this.charge + dt);
        if (this.cool <= 0) { this.shoot(); this.cool = 7; }
      } else if (this.firePrev && this.charge >= 45) {
        this.bullets.push({ x: p.x + 12, y: p.y, vx: 8, vy: 0, dmg: 12, r: 9, pierce: true, enemy: false, color: "#7df9ff" });
        this.sfx.tone(180, 0.4, "sawtooth", 0.1, -120); this.shake = 6;
      }
      if (!fire) this.charge = 0;
      this.firePrev = fire;
    } else {
      p.respawn -= dt;
      if (p.respawn <= 0) {
        if (this.lives <= 0) { this.gameOver(); return; }
        p.alive = true; p.x = 60; p.y = H / 2; p.inv = 150; this.trail = [];
      }
    }

    this.spawn(dt);

    for (const b of this.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
    this.bullets = this.bullets.filter((b) => b.x > -10 && b.x < W + 20 && b.y > -10 && b.y < H + 10 && b.dmg > 0);

    for (const e of this.enemies) this.updateEnemy(e, dt);

    // collisions: player bullets vs enemies
    for (const b of this.bullets) {
      if (b.enemy) continue;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if ((b.x - e.x) ** 2 + (b.y - e.y) ** 2 < (b.r + e.r) ** 2) {
          e.hp -= b.dmg; this.burst(b.x, b.y, 3, "#fff");
          if (!b.pierce) b.dmg = 0;
          if (e.hp <= 0) this.kill(e); else this.sfx.tone(900, 0.03, "square", 0.02);
          if (!b.pierce) break;
        }
      }
      // terrain eats shots
      if (b.y < this.terrainTop(b.x) || b.y > this.terrainBot(b.x)) if (!b.pierce) b.dmg = 0;
    }
    // player hits
    if (p.alive && p.inv <= 0) {
      let hit = p.y < this.terrainTop(p.x) + 4 || p.y > this.terrainBot(p.x) - 4;
      for (const b of this.bullets) if (b.enemy && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 < (b.r + 4) ** 2) { b.dmg = 0; hit = true; }
      for (const e of this.enemies) if (e.hp > 0 && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (e.r + 5) ** 2) { hit = true; if (e.kind !== "boss") { e.hp = 0; this.kill(e); } }
      if (hit) this.hurt();
    }
    // powerups
    for (const u of this.pups) {
      u.x -= 0.8 * dt; u.t += dt;
      if (p.alive && Math.abs(u.x - p.x) < 12 && Math.abs(u.y - p.y) < 12) { this.collect(u.kind); u.x = -99; }
    }
    this.pups = this.pups.filter((u) => u.x > -20);
    this.enemies = this.enemies.filter((e) => e.hp > 0 && e.x > -40);

    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.96; q.vy *= 0.96; q.life -= dt; }
    this.parts = this.parts.filter((q) => q.life > 0);
  }

  shoot() {
    const p = this.player, mk = (x: number, y: number, vx: number, vy: number, c = "#ffe66d", dmg = 1) =>
      this.bullets.push({ x, y, vx, vy, dmg, r: 3, pierce: false, enemy: false, color: c });
    if (this.weapon === 0) mk(p.x + 12, p.y, 7, 0);
    else if (this.weapon === 1) { mk(p.x + 12, p.y, 7, 0); mk(p.x + 10, p.y - 3, 6.8, -1.2); mk(p.x + 10, p.y + 3, 6.8, 1.2); }
    else { this.bullets.push({ x: p.x + 14, y: p.y, vx: 10, vy: 0, dmg: 2, r: 4, pierce: true, enemy: false, color: "#ff5ec8" }); mk(p.x + 10, p.y - 4, 6.8, -1.6); mk(p.x + 10, p.y + 4, 6.8, 1.6); }
    for (let i = 0; i < this.options; i++) { const t = this.trail[Math.min(this.trail.length - 1, (i + 1) * 14)]; if (t) mk(t.x + 6, t.y, 7, 0, "#9dff7a"); }
    this.sfx.tone(1200, 0.05, "square", 0.025, -600);
  }

  spawn(dt: number) {
    if (this.bossOn) return;
    const bossAt = 2400 + this.stage * 300;
    if (this.scroll > bossAt) {
      this.bossOn = true;
      const hp = 160 + this.stage * 80;
      this.enemies.push({ kind: "boss", x: W + 60, y: H / 2, baseY: H / 2, hp, maxHp: hp, t: 0, r: 26, vx: 0, score: 5000, fire: 60, drop: false });
      this.sfx.tone(80, 1.2, "sawtooth", 0.12, 40);
      return;
    }
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const diff = Math.min(1, this.scroll / bossAt) * 0.5 + this.stage * 0.25;
    this.spawnT = Math.max(28, 90 - diff * 40);
    const roll = Math.random(), y = 50 + Math.random() * (H - 100);
    const mk = (kind: EnemyKind, x: number, yy: number, hp: number, r: number, score: number, drop = false) =>
      this.enemies.push({ kind, x, y: yy, baseY: yy, hp, maxHp: hp, t: Math.random() * 6, r, vx: 0, score, fire: 60 + Math.random() * 80, drop });
    if (roll < 0.45) for (let i = 0; i < 5; i++) mk("flier", W + 20 + i * 22, y, 1 + this.stage, 7, 100, i === 4 && Math.random() < 0.7);
    else if (roll < 0.7) for (let i = 0; i < 3; i++) mk("diver", W + 20 + i * 30, 30 + Math.random() * (H - 60), 2 + this.stage, 8, 150);
    else if (roll < 0.88) mk(Math.random() < 0.5 ? "turret" : "tank", W + 20, 0, 6 + this.stage * 2, 10, 300, Math.random() < 0.5);
    else mk("tank", W + 20, y, 14 + this.stage * 4, 14, 600, true);
  }

  updateEnemy(e: Enemy, dt: number) {
    e.t += dt; const p = this.player;
    if (e.kind === "flier") { e.x -= 2 * dt; e.y = e.baseY + Math.sin(e.t * 0.08) * 30; }
    else if (e.kind === "diver") { e.x -= 1.6 * dt; if (e.x < W - 80) e.y += Math.sign(p.y - e.y) * 1.2 * dt; }
    else if (e.kind === "turret") { e.x -= 1.2 * dt; e.y = e.baseY === 0 ? this.terrainBot(e.x) - 8 : e.baseY; if (e.baseY === 0) e.baseY = -1; if (e.baseY === -1) e.y = this.terrainBot(e.x) - 8; }
    else if (e.kind === "tank") { e.x -= 0.9 * dt; if (e.baseY === 0) e.baseY = H / 2; e.y = e.baseY + Math.sin(e.t * 0.03) * 20; }
    else {
      if (e.x > W - 70) e.x -= 0.8 * dt;
      e.y = H / 2 + Math.sin(e.t * 0.02) * 70;
    }
    e.fire -= dt;
    if (e.fire <= 0 && e.x < W - 10 && p.alive) {
      const ang = Math.atan2(p.y - e.y, p.x - e.x), s = 1.6 + this.stage * 0.3;
      const shot = (a: number, c = "#ff6b3d") => this.bullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, dmg: 1, r: 3, pierce: false, enemy: true, color: c });
      if (e.kind === "boss") {
        const phase = Math.floor(e.t / 200) % 3;
        if (phase === 0) for (let i = -3; i <= 3; i++) shot(Math.PI + i * 0.22);
        else if (phase === 1) for (let i = 0; i < 3; i++) shot(ang + (i - 1) * 0.12, "#ff3dd0");
        else for (let i = 0; i < 12; i++) shot((i / 12) * Math.PI * 2 + e.t * 0.05, "#ffd23d");
        e.fire = e.hp < e.maxHp / 2 ? 30 : 45;
      } else if (e.kind !== "flier" || Math.random() < 0.3) { shot(ang); e.fire = 90 + Math.random() * 90 - this.stage * 10; }
      else e.fire = 120;
    }
  }

  kill(e: Enemy) {
    this.score += e.score;
    if (this.score > this.hi) { this.hi = this.score; localStorage.setItem("starlance-hi", String(this.hi)); }
    const big = e.kind === "boss" || e.kind === "tank";
    this.burst(e.x, e.y, big ? 60 : 14, "#ffb347"); this.burst(e.x, e.y, big ? 30 : 6, "#fff");
    this.sfx.noise(big ? 0.8 : 0.25, big ? 0.3 : 0.12);
    if (big) this.shake = big && e.kind === "boss" ? 30 : 8;
    if (e.drop || (e.kind !== "boss" && Math.random() < 0.06)) {
      const kinds: PowerUp["kind"][] = ["S", "W", "O", "B"];
      this.pups.push({ x: e.x, y: e.y, kind: kinds[Math.floor(Math.random() * 4)] ?? "W", t: 0 });
    }
    if (e.kind === "boss") {
      this.bossOn = false; this.flash = 20; this.bullets = this.bullets.filter((b) => !b.enemy);
      if (this.stage >= 3) { this.state = "win"; return; }
      this.stage++; this.scroll = 0; this.spawnT = 120; this.score += 10000;
    }
  }

  collect(k: PowerUp["kind"]) {
    if (k === "S") this.speed = Math.min(4, this.speed + 1);
    if (k === "W") this.weapon = Math.min(2, this.weapon + 1);
    if (k === "O") this.options = Math.min(2, this.options + 1);
    if (k === "B") this.shield = 3;
    this.score += 500;
    this.sfx.tone(660, 0.08, "square", 0.06); setTimeout(() => this.sfx.tone(990, 0.12, "square", 0.06), 80);
  }

  hurt() {
    const p = this.player;
    if (this.shield > 0) { this.shield--; p.inv = 60; this.sfx.tone(300, 0.2, "triangle", 0.1, 300); return; }
    this.burst(p.x, p.y, 50, "#7df9ff"); this.sfx.noise(1, 0.35); this.shake = 20;
    p.alive = false; p.respawn = 90; this.lives--;
    this.weapon = Math.max(0, this.weapon - 1); this.options = 0; this.speed = 1; this.charge = 0;
  }

  gameOver() { this.state = "over"; this.sfx.tone(300, 1.2, "sawtooth", 0.1, -250); }

  burst(x: number, y: number, n: number, color: string) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * 3 + 0.5;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 20 + Math.random() * 25, max: 45, color, size: Math.random() < 0.3 ? 3 : 2 });
    }
  }

  // ---------- rendering ----------
  draw() {
    const c = this.ctx;
    c.save();
    c.fillStyle = "#07041a"; c.fillRect(0, 0, W, H);
    if (this.shake > 0) c.translate((Math.random() - 0.5) * this.shake * 0.6, (Math.random() - 0.5) * this.shake * 0.6);
    for (const s of this.stars) { c.fillStyle = s.z > 2 ? "#fff" : s.z > 1 ? "#8a8fd6" : "#3c3a78"; c.fillRect(s.x | 0, s.y | 0, s.z > 2 ? 2 : 1, 1); }
    // distant planet
    c.fillStyle = "#1d1450"; c.beginPath(); c.arc(380 - (this.scroll * 0.05) % 700, 90, 40, 0, 7); c.fill();

    if (this.state !== "title") this.drawTerrain(c);
    for (const u of this.pups) {
      const col = { S: "#3df58a", W: "#ff5ec8", O: "#9dff7a", B: "#3db8ff" }[u.kind];
      c.fillStyle = col; c.fillRect(u.x - 6, u.y - 6 + Math.sin(u.t * 0.1) * 2, 12, 12);
      c.fillStyle = "#000"; c.font = "bold 9px monospace"; c.textAlign = "center"; c.fillText(u.kind, u.x, u.y + 3 + Math.sin(u.t * 0.1) * 2);
    }
    for (const e of this.enemies) this.drawEnemy(c, e);
    for (const b of this.bullets) {
      c.fillStyle = b.color;
      if (b.enemy) { c.beginPath(); c.arc(b.x, b.y, b.r, 0, 7); c.fill(); }
      else if (b.r > 6) { c.globalAlpha = 0.5; c.fillRect(b.x - 18, b.y - b.r, 30, b.r * 2); c.globalAlpha = 1; c.fillStyle = "#fff"; c.fillRect(b.x - 14, b.y - 3, 26, 6); }
      else c.fillRect(b.x - 4, b.y - 1, 8, b.r > 3 ? 3 : 2);
    }
    if (this.state === "play" || this.state === "pause") this.drawPlayer(c);
    for (const q of this.parts) { c.globalAlpha = Math.max(0, q.life / q.max); c.fillStyle = q.color; c.fillRect(q.x, q.y, q.size, q.size); }
    c.globalAlpha = 1;
    c.restore();
    if (this.flash > 0) { c.fillStyle = `rgba(255,255,255,${this.flash / 20})`; c.fillRect(0, 0, W, H); }
    this.drawHud(c);
  }

  drawTerrain(c: CanvasRenderingContext2D) {
    c.fillStyle = "#2a1a5e";
    c.beginPath(); c.moveTo(0, 0); for (let x = 0; x <= W; x += 6) c.lineTo(x, this.terrainTop(x)); c.lineTo(W, 0); c.fill();
    c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 6) c.lineTo(x, this.terrainBot(x)); c.lineTo(W, H); c.fill();
    c.strokeStyle = "#6c4cff"; c.lineWidth = 1;
    c.beginPath(); for (let x = 0; x <= W; x += 6) c.lineTo(x, this.terrainTop(x)); c.stroke();
    c.beginPath(); for (let x = 0; x <= W; x += 6) c.lineTo(x, this.terrainBot(x)); c.stroke();
  }

  drawPlayer(c: CanvasRenderingContext2D) {
    const p = this.player;
    for (let i = 0; i < this.options; i++) {
      const t = this.trail[Math.min(this.trail.length - 1, (i + 1) * 14)];
      if (t) { c.fillStyle = "#9dff7a"; c.beginPath(); c.arc(t.x, t.y, 4 + Math.sin(this.time * 0.3) , 0, 7); c.fill(); c.fillStyle = "#fff"; c.fillRect(t.x - 1, t.y - 1, 2, 2); }
    }
    if (!p.alive || (p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0)) return;
    const x = p.x, y = p.y;
    c.fillStyle = Math.random() < 0.5 ? "#ff9d3d" : "#ffe66d"; c.fillRect(x - 14 - Math.random() * 4, y - 2, 6, 4);
    c.fillStyle = "#c9d6ff"; c.beginPath(); c.moveTo(x + 12, y); c.lineTo(x - 10, y - 7); c.lineTo(x - 6, y); c.lineTo(x - 10, y + 7); c.closePath(); c.fill();
    c.fillStyle = "#4a63ff"; c.fillRect(x - 8, y - 2, 10, 4);
    c.fillStyle = "#7df9ff"; c.fillRect(x + 1, y - 2, 4, 2);
    if (this.shield > 0) { c.strokeStyle = `rgba(61,184,255,${0.4 + this.shield * 0.15})`; c.beginPath(); c.arc(x, y, 14, 0, 7); c.stroke(); }
    if (this.charge > 10) { c.fillStyle = this.charge >= 45 ? "#7df9ff" : "#3c6cff"; c.beginPath(); c.arc(x + 14, y, (this.charge / 60) * 6 + Math.random() * 2, 0, 7); c.fill(); }
  }

  drawEnemy(c: CanvasRenderingContext2D, e: Enemy) {
    const { x, y } = e;
    if (e.kind === "flier") {
      c.fillStyle = "#ff4d6d"; c.beginPath(); c.moveTo(x - 8, y); c.lineTo(x + 6, y - 6); c.lineTo(x + 3, y); c.lineTo(x + 6, y + 6); c.fill();
      c.fillStyle = "#ffe66d"; c.fillRect(x - 3, y - 1, 3, 2);
    } else if (e.kind === "diver") {
      c.fillStyle = "#ffb347"; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill();
      c.fillStyle = "#3a0d0d"; c.fillRect(x - 5, y - 1, 6, 2); c.fillStyle = "#ff4d6d"; c.fillRect(x - 9, y - 6, 3, 12);
    } else if (e.kind === "turret") {
      c.fillStyle = "#8a7cff"; c.fillRect(x - 9, y - 4, 18, 10);
      const a = Math.atan2(this.player.y - y, this.player.x - x);
      c.strokeStyle = "#d6ccff"; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 11, y + Math.sin(a) * 11); c.stroke(); c.lineWidth = 1;
    } else if (e.kind === "tank") {
      c.fillStyle = "#5a2d82"; c.fillRect(x - e.r, y - e.r * 0.7, e.r * 2, e.r * 1.4);
      c.fillStyle = "#c04dff"; c.fillRect(x - e.r + 3, y - 3, e.r * 2 - 6, 6);
      c.fillStyle = "#ffe66d"; c.beginPath(); c.arc(x - e.r + 4, y, 3, 0, 7); c.fill();
    } else {
      c.fillStyle = "#3a1d5e"; c.fillRect(x - 34, y - 40, 60, 80);
      c.fillStyle = "#7a3dff"; c.fillRect(x - 40, y - 24, 12, 48);
      c.fillStyle = "#c04dff"; for (let i = -1; i <= 1; i++) c.fillRect(x - 30, y + i * 26 - 3, 50, 6);
      const pulse = 8 + Math.sin(e.t * 0.2) * 2;
      c.fillStyle = e.hp < e.maxHp / 2 ? "#ff3d3d" : "#ff9d3d"; c.beginPath(); c.arc(x - 26, y, pulse, 0, 7); c.fill();
      c.fillStyle = "#fff"; c.beginPath(); c.arc(x - 26, y, pulse / 3, 0, 7); c.fill();
      c.fillStyle = "#222"; c.fillRect(W / 2 - 80, H - 10, 160, 4); c.fillStyle = "#ff3d6d"; c.fillRect(W / 2 - 80, H - 10, 160 * (e.hp / e.maxHp), 4);
    }
  }

  text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size = 8, color = "#fff", align: CanvasTextAlign = "left") {
    c.font = `bold ${size}px "Press Start 2P", monospace`; c.textAlign = align;
    c.fillStyle = "#000"; c.fillText(s, x + 1, y + 1); c.fillStyle = color; c.fillText(s, x, y);
  }

  drawHud(c: CanvasRenderingContext2D) {
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (this.state === "title") {
      this.text(c, "STARLANCE", W / 2, 90, 28, "#7df9ff", "center");
      this.text(c, "A RETRO SHOOT 'EM UP", W / 2, 112, 8, "#ff5ec8", "center");
      if (blink) this.text(c, "PRESS ENTER OR SPACE", W / 2, 160, 10, "#ffe66d", "center");
      this.text(c, "MOVE: ARROWS/WASD   FIRE: SPACE/Z (HOLD TO CHARGE)", W / 2, 200, 6, "#c9d6ff", "center");
      this.text(c, "P: PAUSE   M: MUTE   F11: FULLSCREEN", W / 2, 214, 6, "#c9d6ff", "center");
      this.text(c, "S SPEED  W WEAPON  O OPTION  B BARRIER", W / 2, 232, 6, "#9dff7a", "center");
      this.text(c, `HI ${String(this.hi).padStart(7, "0")}`, W / 2, 252, 8, "#fff", "center");
      return;
    }
    this.text(c, `1UP ${String(this.score).padStart(7, "0")}`, 6, 12);
    this.text(c, `HI ${String(this.hi).padStart(7, "0")}`, W / 2, 12, 8, "#ffe66d", "center");
    this.text(c, `STAGE ${this.stage}`, W - 6, 12, 8, "#7df9ff", "right");
    for (let i = 0; i < Math.max(0, this.lives); i++) { c.fillStyle = "#c9d6ff"; c.beginPath(); c.moveTo(10 + i * 14 + 8, H - 8); c.lineTo(10 + i * 14, H - 12); c.lineTo(10 + i * 14, H - 4); c.fill(); }
    const pw = ["SHOT", "SPREAD", "LASER"][this.weapon] ?? "SHOT";
    this.text(c, `${pw} SPD${this.speed}${this.shield ? " BARRIER" : ""}`, W - 6, H - 4, 6, "#9dff7a", "right");
    if (this.state === "pause") this.text(c, "PAUSED", W / 2, H / 2, 16, "#fff", "center");
    if (this.state === "over") {
      this.text(c, "GAME OVER", W / 2, H / 2 - 10, 20, "#ff4d6d", "center");
      if (blink) this.text(c, "PRESS ENTER TO RETRY", W / 2, H / 2 + 20, 8, "#ffe66d", "center");
    }
    if (this.state === "win") {
      this.text(c, "MISSION COMPLETE", W / 2, H / 2 - 10, 16, "#9dff7a", "center");
      this.text(c, `FINAL SCORE ${this.score}`, W / 2, H / 2 + 12, 8, "#fff", "center");
      if (blink) this.text(c, "PRESS ENTER TO PLAY AGAIN", W / 2, H / 2 + 32, 8, "#ffe66d", "center");
    }
  }
}
