// The Reign of the Zeppelines: 16-bit WW2 dieselpunk side-scrolling shoot 'em up (canvas 2D + WebAudio FM synth).
import { SHIPS, DIFFS, STAGES, UK, MEDIUM, SPECIAL_FRAMES, NUKE_FRAMES, STAGE_LENGTH, BOSS_SPECIALS, bossHealth, stageSong, enemyShotSpeed, armourAfterHit, type Ship, type Diff, type ShipId } from "./config";
import { TURRET_MAX_LEVEL, turretLevelUp, fireCooldown, rapidReady, RAPID_CHARGE, RAPID_TIME, SHIELD_HITS, shieldHit, SHAKE, COMBO_WINDOW, COMBO_MIN, comboBonus, rearAttackPoints, REAR_WARNING, INTRO_LEN, launchStyle, type LaunchStyle } from "./config";
import { impactSize } from "./combat";
import { GAME_VERSION, EDITION, TURRET_MOUNTS, mainShot, turretShot, stepHeat, heatState, jamChance, HEAT_WARN, HEAT_MAX, OVERHEAT_COOLDOWN, isCritical, shouldShoutCritical, BOSS_SONG, missileShot, bossDamageLevel, deathTimeScale, DEATH_PHASES, BOSS_DEATH_BURN, BOSS_DEATH_FINAL, PHASE_LENGTH, nextBossPhase, wavesAllowed, type BossPhase, type TurretSlot } from "./config";

import { RENDER_SCALE, FIRE, METAL, drawCraft, impactProfile } from "./visuals";
import { GameAudio } from "./audio";
import { GERMAN_LAUGHS, SHOUT_LINES } from "./voices";
import { MISSILE_MAX, MISSILE_SPEED, MISSILE_TURN, MINIBOSS_AT, DIRECT_UPGRADES, capsuleDrop, dropKind, biggestTarget, steerMissile, overlapsObstacle, stageObstacles, type Obstacle, type DropKind, type DirectUpgrade } from "./combat";

export const W = 480;
export const H = 270;

type Vec = { x: number; y: number };
type Bullet = Vec & { vx: number; vy: number; dmg: number; r: number; kind: "shot" | "enemy" | "homing"; color: string; dead: boolean; arc?: boolean; hits?: Set<Enemy>; heavy?: boolean };
type Popup = Vec & { text: string; life: number; max: number; color: string };
type Kind = "plane" | "interceptor" | "stuka" | "gunship" | "bomber" | "balloon" | "zeppelin" | "v2" | "flak" | "ship" | "boat" | "boss" | "miniboss" | "tank";
type Enemy = Vec & { rear?: boolean; kind: Kind; hp: number; maxHp: number; t: number; r: number; baseY: number; vx: number; vy: number; score: number; fire: number; drop: boolean; hitFlash?: number; special?: number; telegraph?: number };
type Particle = Vec & { vx: number; vy: number; life: number; max: number; color: string; size: number; g?: number };
type Pending = Vec & { at: number; scale: number; loud: boolean };
type Ring = Vec & { r: number; v: number; life: number; max: number; color: string };
type Blast = Vec & { life: number; max: number; scale: number };
type Capsule = Vec & { t: number; kind: DropKind };

// Patch 2: the laser is gone and MISSILE (refill) takes its place in the bar.
// v3.1 order: SPEED, MISSILE (unlock), DOUBLE (fire rate), CANNON (heavy), TURRET (3 levels), SHIELD (3 hits)
const SLOTS = ["SPEED", "MISSILE", "DOUBLE", "CANNON", "TURRET", "SHIELD"] as const;
const HULL_SPOTS: readonly (readonly [number, number])[] = [[-0.62, -0.35], [0.5, 0.2], [-0.15, 0.4], [0.72, -0.3], [0.08, -0.55], [-0.8, 0.12], [0.3, -0.12], [-0.4, -0.05], [0.88, 0.05], [-0.3, 0.6]];
const SAFE_PHASES: readonly BossPhase[] = ["death1", "death2", "death3", "aftermath", "victory", "clear"];
const groundY = (stage: number) => (stage === 1 ? H - 30 : H - 24);

const KEYS: Record<string, string> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right", Space: "fire", KeyZ: "fire", KeyJ: "fire",
  KeyX: "power", KeyK: "power", ShiftLeft: "power", ShiftRight: "power",
  KeyC: "special", KeyL: "special", Backspace: "back",
  KeyV: "secondary", KeyB: "secondary", KeyO: "settings", KeyP: "pause", Escape: "pause", Enter: "start", KeyM: "mute",
};

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const OPENING_LEN = 780;
const MOVE_EASE = 0.42;

export class Game {
  ctx: CanvasRenderingContext2D;
  input = new Set<string>();
  au = new GameAudio();
  state: "opening" | "title" | "stages" | "select" | "diff" | "intro" | "play" | "pause" | "over" | "win" | "settings" = "opening";
  settingsReturn: "title" | "pause" = "title";
  settingsSel = 0; titleSel = 0; pauseSel = 0; openT = 0; vel = { x: 0, y: 0 }; stageSel = 0; startStage = 0;
  secondary = MISSILE_MAX; secondaryPrev = false; miniDone = false; miniOn = false; stageClearing = false;
  obstacles: Obstacle[] = []; obstacleAt = 550; kills = 0; killTime = -999;
  shipSel = 0; diffSel = 1;
  ship: Ship = UK; diff: Diff = MEDIUM;
  player = { x: 70, y: H / 2, inv: 0, alive: true, respawn: 0 };
  hp = 3;
  special = 0; specialT = 0; nukeT = 0;
  cursor = -1; speed = 0; weapon: "shot" | "cannon" = "shot"; rateUp = false; missilesOn = false; shield = 0; shieldFlash = 0;
  rapidT = 0; comboN = 0; comboT = 0; popups: Popup[] = []; rearIdx = 0; rearWarnT = 0; rearY = 0;
  introStyle: LaunchStyle = "runway"; introRun = 0; introDrift = 0;
  // v3.0: turrets, cannon heat, critical damage and the boss sequence
  turretLevel = 0; tcool = 0; tflash = 0;
  get turretTop() { return this.turretLevel >= 1; }
  get turretBottom() { return this.turretLevel >= 2; }
  heat = 0; overheatT = 0; buzzT = 0; critShouted = false;
  bossPhase: BossPhase = "none"; phaseT = 0; dyingBoss: Enemy | null = null; bossBonus = 0; miniWarnT = 0;
  pending: Pending[] = []; rings: Ring[] = [];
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
  stop() { cancelAnimationFrame(this.raf); window.removeEventListener("keydown", this.kd); window.removeEventListener("keyup", this.ku); this.au.dispose(); }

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
    if (s === "opening") { this.state = "title"; this.au.ensure(); this.au.playSong(4); return; }
    if (s === "intro" && (k === "fire" || k === "start" || k === "power") && INTRO_LEN - this.introT > 30 && this.introT > 45) { // skip the mission intro
      this.introT = 45; this.player.x = 70; this.player.y = H / 2; this.introRun += 3000; this.introDrift += 3000; return;
    }
    if (s === "pause" && (k === "up" || k === "down")) { this.pauseSel = (this.pauseSel + (k === "down" ? 1 : 2)) % 3; this.au.menu(); return; }
    if (s === "pause" && (k === "fire" || k === "power" || k === "start")) {
      if (this.pauseSel === 1) { this.settingsReturn = "pause"; this.state = "settings"; return; }
      if (this.pauseSel === 2) { this.restartGame(); return; }
      this.state = "play"; return;
    }
    if (k === "settings" && (s === "title" || s === "play" || s === "pause")) {
      this.settingsReturn = s === "title" ? "title" : "pause"; this.state = "settings"; this.input.clear(); return;
    }
    if (s === "settings") {
      if (k === "up") this.settingsSel = (this.settingsSel + 3) % 4;
      if (k === "down") this.settingsSel = (this.settingsSel + 1) % 4;
      const channel = (["music", "effects", "voice"] as const)[this.settingsSel];
      if (channel && (k === "left" || k === "right")) { this.au.setLevel(channel, this.au.levels[channel] + (k === "right" ? 0.1 : -0.1)); this.au.menu(); }
      if (k === "back" || k === "pause" || k === "settings" || ((k === "start" || k === "fire") && this.settingsSel === 3)) this.state = this.settingsReturn;
      return;
    }
    if (s === "title" && (k === "up" || k === "down")) { this.titleSel = (this.titleSel + (k === "down" ? 1 : 2)) % 3; this.au.menu(); return; }
    if (s === "title" && this.titleSel === 1 && (k === "start" || k === "fire")) { this.state = "stages"; this.au.ensure(); this.au.menu(); this.au.playSong(4); return; }
    if (s === "stages") {
      const n = STAGES.length;
      if (k === "up" || k === "left") { this.stageSel = (this.stageSel + n - 1) % n; this.au.menu(); }
      if (k === "down" || k === "right") { this.stageSel = (this.stageSel + 1) % n; this.au.menu(); }
      if (k === "fire" || k === "start") { this.startStage = this.stageSel; this.state = "select"; this.au.power(); }
      if (k === "back" || k === "power") this.state = "title";
      return;
    }
    if (s === "title" && this.titleSel === 2 && (k === "start" || k === "fire")) { this.settingsReturn = "title"; this.state = "settings"; this.au.ensure(); this.au.playSong(4); return; }
    if (s === "title") { if (k === "start" || k === "fire") { this.startStage = 0; this.state = "select"; this.au.menu(); this.au.playSong(4); } return; }
    if (s === "select") {
      if (k === "left" || k === "up") { this.shipSel = (this.shipSel + 2) % 3; this.au.setShip((SHIPS[this.shipSel] ?? UK).id); this.au.menu(); }
      if (k === "right" || k === "down") { this.shipSel = (this.shipSel + 1) % 3; this.au.setShip((SHIPS[this.shipSel] ?? UK).id); this.au.menu(); }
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
    if ((k === "pause" || k === "start") && (s === "play" || s === "pause")) { this.state = s === "play" ? "pause" : "play"; this.pauseSel = 0; return; }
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
      if (b(0) || b(7)) now.add("fire"); // A / RT: main cannon only
      if (b(1) || b(3)) now.add("power");
      if (b(5)) now.add("special");
      if (b(2) || b(4) || b(6)) now.add("secondary"); // X / LB / LT: missiles only
      if (b(9)) now.add("start");
      if (b(8)) now.add("mute");
    }
    if (now.size) this.au.ensure();
    for (const k of now) if (!this.padPrev.has(k)) this.press(k);
    for (const k of ["up", "down", "left", "right", "fire", "secondary"]) {
      if (now.has(k)) { this.input.add(k); this.padHeld.add(k); }
      else if (this.padHeld.has(k)) { this.input.delete(k); this.padHeld.delete(k); }
    }
    this.padPrev = now;
  }

  reset() {
    this.ship = SHIPS[this.shipSel] ?? UK; this.diff = DIFFS[this.diffSel] ?? MEDIUM;
    this.au.setShip(this.ship.id);
    this.lives = this.diff.lives; this.score = 0; this.stage = Math.max(0, Math.min(STAGES.length - 1, this.startStage)); this.losePowers();
    this.beginStage();
  }
  /** Pause-menu Restart Game: back to the very start, the aircraft opening, then the title. */
  restartGame() {
    this.pauseSel = 0; this.titleSel = 0; this.openT = 0; this.score = 0; this.stage = 0; this.startStage = 0; this.stageSel = 0;
    this.blasts = []; this.bullets = []; this.enemies = []; this.parts = []; this.caps = []; this.trail = []; this.bossOn = false; this.miniOn = false;
    this.bossPhase = "none"; this.phaseT = 0; this.dyingBoss = null; this.pending = []; this.heat = 0; this.overheatT = 0;
    this.input.clear(); this.au.stopSong(); this.state = "opening";
  }
  losePowers() { this.cursor = -1; this.speed = 0; this.weapon = "shot"; this.rateUp = false; this.missilesOn = false; this.secondary = 0; this.turretLevel = 0; this.shield = 0; this.rapidT = 0; this.charge = 0; }
  beginStage() {
    this.state = "intro"; this.introT = INTRO_LEN; this.introStyle = launchStyle(this.stage, this.ship.id); this.introRun = 0; this.introDrift = 0;
    this.blasts = []; this.bullets = []; this.enemies = []; this.parts = []; this.caps = []; this.trail = [];
    this.player = { ...this.introStart(), inv: 0, alive: true, respawn: 0 }; this.vel = { x: 0, y: 0 };
    this.hp = this.ship.hp; this.special = this.ship.charges; this.specialT = 0; this.nukeT = 0;
    this.secondary = this.missilesOn ? MISSILE_MAX : 0; this.miniDone = false; this.miniOn = false; this.stageClearing = false; this.obstacles = []; this.obstacleAt = 550;
    this.scroll = 0; this.spawnT = 60; this.bossOn = false; this.input.clear();
    this.bossPhase = "none"; this.phaseT = 0; this.dyingBoss = null; this.pending = []; this.rings = []; this.miniWarnT = 0;
    this.heat = 0; this.overheatT = 0; this.buzzT = 0; this.critShouted = false; this.tcool = 0;
    this.rapidT = 0; this.charge = 0; this.comboN = 0; this.comboT = 0; this.popups = []; this.rearIdx = 0; this.rearWarnT = 0;
    this.au.playSong(stageSong(this.stage)); if (this.stage === 0 || this.stage === 4) this.au.siren();
  }

  loop = (now: number) => {
    let dt = (now - this.last) / 16.667; this.last = now;
    if (dt > 3) dt = 3;
    this.au.tick(this.state === "pause" || (this.state === "settings" && this.settingsReturn === "pause"), this.miniOn);
    this.pollPad();
    if (this.state === "opening") { this.openT += dt; this.time += dt; if (this.openT >= OPENING_LEN) { this.state = "title"; this.au.playSong(4); } }
    else if (this.state === "intro") this.updateIntro(dt);
    else if (this.state === "play") this.update(dt * this.timeScale());
    else if (this.state !== "pause" && this.state !== "settings") { this.time += dt * 0.5; this.scroll += 0.6 * dt; }
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  cloaked() { return this.ship.special === "cloak" && this.specialT > 0; }
  fury() { return this.ship.special === "fury" && this.specialT > 0; }

  update(dt: number) {
    this.time += dt; this.scroll += this.scrollSpeed() * dt;
    const p = this.player, inp = this.input, gy = groundY(this.stage);
    this.updateBossPhase(dt);
    if (this.state !== "play") return;
    this.updatePending(dt);
    if (this.miniWarnT > 0) this.miniWarnT -= dt;
    if (this.shake > 0) this.shake -= dt; if (this.flash > 0) this.flash -= dt;
    if (this.specialT > 0) this.specialT -= dt;
    if (this.nukeT > 0) {
      this.nukeT -= dt;
      for (const e of this.enemies) if (e.kind !== "boss" && e.hp > 0) { e.hp = 0; this.kill(e); }
      this.bullets = this.bullets.filter((b) => b.kind !== "enemy");
    }

    if (p.alive) {
      // a touch of inertia: velocity eases toward the stick so the craft feels slightly softer
      const sp = this.ship.speed + this.speed * 0.45;
      const tx = (inp.has("right") ? sp : 0) - (inp.has("left") ? sp : 0);
      const ty = (inp.has("down") ? sp : 0) - (inp.has("up") ? sp : 0);
      const ease = 1 - Math.pow(1 - MOVE_EASE, dt);
      this.vel.x += (tx - this.vel.x) * ease; this.vel.y += (ty - this.vel.y) * ease;
      if (Math.abs(this.vel.x) < 0.02) this.vel.x = 0; if (Math.abs(this.vel.y) < 0.02) this.vel.y = 0;
      if (this.bossPhase === "clear" && this.phaseT < 120) { this.vel.x = Math.max(this.vel.x, 0); }
      const flyOff = this.bossPhase === "clear" && this.phaseT < 120;
      if (flyOff) { // classic stage-clear exit: the craft punches its throttle and leaves the screen
        this.vel.y *= 0.9; this.vel.x = Math.min(9, this.vel.x + 0.25 * dt);
        if (Math.random() < 0.8 * dt) this.parts.push({ x: p.x - 16, y: p.y + (Math.random() - 0.5) * 3, vx: -3, vy: 0, life: 14, max: 14, color: Math.random() < 0.5 ? "#ffd23f" : "#ff7a1a", size: 2 });
      }
      p.x += this.vel.x * dt; p.y += this.vel.y * dt;
      // screen edges just stop the craft, they never hurt it
      if (!flyOff) p.x = Math.max(16, Math.min(W - 22, p.x));
      p.y = Math.max(22, Math.min(gy - 8, p.y));
      if (p.inv > 0) p.inv -= dt;
      const lastT = this.trail[0];
      if (!lastT || Math.abs(lastT.x - p.x) + Math.abs(lastT.y - p.y) > 0.5) { this.trail.unshift({ x: p.x, y: p.y }); if (this.trail.length > 80) this.trail.pop(); }

      const fire = inp.has("fire") && this.bossPhase !== "clear";
      this.cool -= dt; this.mcool -= dt; this.tcool -= dt; if (this.tflash > 0) this.tflash -= dt;
      if (p.inv > 0 && this.shield <= 0 && Math.random() < 0.7 * dt) this.parts.push({ x: p.x - 4 + Math.random() * 6, y: p.y - 2, vx: -0.8 - Math.random(), vy: -0.4 - Math.random() * 0.5, life: 16, max: 16, color: Math.random() < 0.3 ? "#5a5048" : Math.random() < 0.5 ? "#ff7a1a" : "#ffd23f", size: 2 + (Math.random() * 2 | 0) });
      this.updateHeat(fire, dt);
      if (this.rapidT > 0) this.rapidT -= dt;
      if (this.shieldFlash > 0) this.shieldFlash -= dt;
      const rate = this.fireRate();
      if (fire) {
        // holding fire fills the rapid-fire meter (not while rapid fire is already running)
        if (this.rapidT <= 0) { const was = this.charge; this.charge = Math.min(RAPID_CHARGE, this.charge + dt); if (!rapidReady(was) && rapidReady(this.charge)) this.au.rapidReady(); }
        if (this.overheatT <= 0 && this.cool <= 0) {
          // in the 20-24 second warning window the gun struggles: rounds jam with a dry click
          if (Math.random() < jamChance(this.heat)) { this.au.gunClick(); this.cool = rate * 1.6; this.parts.push({ x: p.x + 16, y: p.y, vx: 0.4, vy: -0.6, life: 18, max: 18, color: "#9a9a9a", size: 2 }); }
          else { this.shoot(); this.cool = rate; this.tcool = rate; }
        } else if (this.overheatT > 0 && this.tcool <= 0) { this.fireTurrets(); this.tcool = rate; } // turrets keep firing while the cannon cools
      } else if (this.firePrev && rapidReady(this.charge)) this.startRapid(); // release a full meter: Rapid Fire Mode
      if (!fire) this.charge = 0;
      this.firePrev = fire;
      // missiles: their own trigger only, never automatic; holding it fires at half the cannon rate
      const missileTrigger = inp.has("secondary") && this.bossPhase !== "clear";
      if (missileTrigger) this.fireMissile(!this.secondaryPrev);
      this.secondaryPrev = missileTrigger;
    } else {
      p.respawn -= dt;
      if (p.respawn <= 0) {
        if (this.lives <= 0) { this.state = "over"; this.au.stopSong(); this.au.fm(300, 1.5, 1, 4, 0.2, 0, -250, "sawtooth"); return; }
        p.alive = true; p.x = 70; p.y = H / 2; p.inv = 150; this.trail = []; this.hp = this.ship.hp; this.critShouted = false; this.heat = 0; this.overheatT = 0;
      }
    }

    this.spawn(dt);
    this.updateRear(dt);
    if (this.comboT > 0) this.comboT -= dt;
    for (const q of this.popups) { q.y -= 0.35 * dt; q.life -= dt; }
    this.popups = this.popups.filter(q => q.life > 0);
    if (this.critical()) this.criticalEffects(dt);
    if (wavesAllowed(this.bossPhase) && !this.miniOn && !this.stageClearing && this.scroll > this.obstacleAt) {
      const additions = stageObstacles(this.stage, this.obstacleAt);
      this.obstacles.push(...additions);
      if (additions.some(o => o.cover)) this.mk(this.stage === 1 ? "flak" : "tank", W + 43, gy - 14, 18, 12, 700, false);
      this.obstacleAt += 550;
    }
    for (const o of this.obstacles) o.x -= (this.miniOn || this.stageClearing ? 0 : 1.1) * dt;
    this.obstacles = this.obstacles.filter(o => o.x + o.w > -20 && o.hp > 0);

    for (const b of this.bullets) {
      if (b.kind === "homing") { // missile: always chases the largest enemy on screen, with strong tracking
        const v = steerMissile(b.x, b.y, b.vx, b.vy, biggestTarget(this.enemies), dt, MISSILE_SPEED, MISSILE_TURN); b.vx = v.vx; b.vy = v.vy;
        if (Math.random() < 0.7) this.parts.push({ x: b.x - b.vx * 1.4, y: b.y - b.vy * 1.4, vx: -b.vx * 0.08, vy: -b.vy * 0.08 - 0.05, life: 16, max: 16, color: Math.random() < 0.3 ? "#ffb347" : "#c3ccd2", size: 2 });
      }
      if (b.arc) b.vy += 0.03 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
    }

    for (const e of this.enemies) this.updateEnemy(e, dt);

    for (const b of this.bullets) {
      if (b.kind === "enemy" || b.dead) continue;
      const wall = this.obstacles.find(o => overlapsObstacle(b.x, b.y, b.r, o));
      if (wall) {
        wall.hp -= b.dmg; b.dead = true;
        if (b.kind === "homing") { this.explode(b.x, b.y, 0.8); this.au.missileHit(false); }
        else { this.spark(b.x, b.y, false, false); this.au.hit(false, true); }
        if (wall.hp <= 0) {
          const tower = wall.kind === "eiffel";
          for (let i = 0; i < (tower ? 8 : 1); i++) this.explode(wall.x + wall.w / 2 + (tower ? (hash(i + 31) - 0.5) * wall.w : 0), wall.y + wall.h * (tower ? (i + 0.5) / 8 : 0.5), tower ? 2.2 : 1.8);
          this.au.boom(true); this.shake = tower ? 20 : 6; this.score += tower ? 1500 : 250;
        }
        continue;
      }
      for (const e of this.enemies) {
        if (e.hp <= 0 || b.hits?.has(e) || this.obstacles.some(o => o.cover && overlapsObstacle(e.x, e.y, 0, o))) continue;
        const rx = b.r;
        const ry = e.kind === "ship" || e.kind === "boss" ? e.r * 0.8 : e.r;
        if (Math.abs(b.x - e.x) < rx + e.r && Math.abs(b.y - e.y) < b.r + ry) {
          e.hp -= b.dmg; e.hitFlash = 6;
          const boss = e.kind === "boss" || e.kind === "miniboss", heavy = b.kind === "homing" || !!b.heavy;
          this.spark(b.x, b.y, boss, heavy);
          if (b.heavy) { this.spark(b.x + 2, b.y, boss, true); this.explode(b.x, b.y, 0.45); } // heavy cannon: bigger impact
          if (b.kind === "homing") { this.explode(b.x, b.y, boss ? 0.9 : 0.7); this.au.missileHit(boss); } else this.au.hit(boss, heavy);
          this.au.sizeImpact(impactSize(e.kind, e.r), heavy); // enemy size is felt through an extra impact layer
          if (boss) this.shake = Math.max(this.shake, heavy ? SHAKE.bossHeavyHit : SHAKE.bossHit);
          else if (heavy) this.shake = Math.max(this.shake, SHAKE.heavyHit);
          if (b.hits) b.hits.add(e); else b.dead = true;
          if (e.hp <= 0) this.kill(e);
          if (!b.hits) break;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead && b.x > -30 && b.x < W + 30 && b.y > -30 && b.y < H + 20);

    if (p.alive && p.inv <= 0 && !this.cloaked() && !SAFE_PHASES.includes(this.bossPhase)) {
      let hit = false; const hr = this.ship.hitR;
      for (const b of this.bullets) if (b.kind === "enemy" && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 < (b.r + hr) ** 2) { b.dead = true; hit = true; }
      for (const e of this.enemies) {
        const big = e.kind === "zeppelin" || e.kind === "boss" || e.kind === "ship" || e.kind === "bomber";
        if (e.hp > 0 && Math.abs(e.x - p.x) < e.r + hr + 2 && Math.abs(e.y - p.y) < e.r * (big ? 0.55 : 1) + hr) { hit = true; if (!big) { e.hp = 0; this.kill(e); } }
      }
      if (this.obstacles.some(o => overlapsObstacle(p.x, p.y, hr, o))) hit = true;
      if (hit) this.hurt();
    }
    for (const u of this.caps) {
      u.x -= 0.9 * dt; u.t += dt;
      if (p.alive && Math.abs(u.x - p.x) < 13 && Math.abs(u.y - p.y) < 13) {
        u.x = -99; this.score += 100; this.collectDrop(u.kind);
      }
    }
    this.caps = this.caps.filter((u) => u.x > -20);
    this.enemies = this.enemies.filter((e) => e.hp > 0 && e.x > -100 && !(e.rear && e.x > W + 60) && e.y < H + 60 && e.y > -60);

    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.95; q.vy *= 0.95; if (q.g) q.vy += q.g * dt; q.life -= dt; }
    for (const blast of this.blasts) blast.life -= dt;
    for (const ring of this.rings) { ring.r += ring.v * dt; ring.life -= dt; }
    this.rings = this.rings.filter(ring => ring.life > 0);
    this.blasts = this.blasts.filter((blast) => blast.life > 0);
    this.parts = this.parts.filter((q) => q.life > 0);
    if (this.parts.length > 1400) this.parts.splice(0, this.parts.length - 1400);
  }

  collectDrop(kind: DropKind) {
    if (kind === "capsule") { this.cursor = (this.cursor + 1) % SLOTS.length; this.au.capsule(); return; }
    if (kind === "blue") {
      for (const e of this.enemies) if (!["boss", "miniboss", "zeppelin"].includes(e.kind)) { e.hp = 0; this.kill(e); }
      this.flash = 10; this.au.capsule(); return;
    }
    if (kind === "life") { this.lives = Math.min(7, this.lives + 1); this.au.power(); this.au.say("yesway", true); return; }
    if (kind === "random") { this.applyDirect(DIRECT_UPGRADES[Math.floor(Math.random() * DIRECT_UPGRADES.length)] ?? "speed"); return; }
    this.applyDirect(kind);
  }

  applyDirect(upgrade: DirectUpgrade) {
    if (upgrade === "speed") this.speed = Math.min(5, this.speed + 1);
    else if (upgrade === "missile") { this.missilesOn = true; this.secondary = MISSILE_MAX; } // unlocks or refills the rack
    else if (upgrade === "double") this.rateUp = true;
    else if (upgrade === "cannon") this.weapon = "cannon";
    else if (upgrade === "turret") this.addTurret();
    else this.shield = SHIELD_HITS;
    this.au.power(); this.au.say(upgrade, true, 0.08);
  }

  activatePower() {
    const s = SLOTS[this.cursor]; if (!s) return;
    let ok = true;
    if (s === "SPEED") { if (this.speed < 5) this.speed++; else ok = false; }
    else if (s === "MISSILE") { if (!this.missilesOn || this.secondary < MISSILE_MAX) { this.missilesOn = true; this.secondary = MISSILE_MAX; } else ok = false; }
    else if (s === "DOUBLE") { if (!this.rateUp) this.rateUp = true; else ok = false; }
    else if (s === "CANNON") { if (this.weapon !== "cannon") this.weapon = "cannon"; else ok = false; }
    else if (s === "TURRET") ok = this.addTurret();
    else { if (this.shield < SHIELD_HITS) this.shield = SHIELD_HITS; else ok = false; }
    if (ok) { this.cursor = -1; this.au.power(); this.au.say(s.toLowerCase(), true, 0.08); }
    else this.au.say(this.ship.id === "de" ? "nein" : "noway");
  }

  /** One missile per trigger interval: 2x a cannon shell, half the cannon rate, 50-round rack. */
  fireMissile(first: boolean) {
    if (!this.missilesOn) return; // locked until the MISSILE upgrade
    if (this.secondary <= 0 || !this.player.alive || this.mcool > 0) { if (first && this.secondary <= 0) this.au.gunClick(); return; }
    const p = this.player, z = this.ship.id === "de", m = missileShot(this.ship.dmg, this.ship.rate);
    this.secondary--;
    const side = this.secondary % 2 ? -1 : 1; // alternate rails under the wings
    this.bullets.push({ x: p.x + (z ? 8 : 4), y: p.y + (z ? 10 : 5) * side * 0.6 + 3, vx: 3.2, vy: side * 0.9, dmg: m.dmg, r: 4, kind: "homing", color: "#ffd27a", dead: false });
    this.parts.push({ x: p.x, y: p.y + 4, vx: -1.2, vy: 0.3, life: 10, max: 10, color: "#d8d8d8", size: 2 });
    this.mcool = m.cooldown; this.au.missileLaunch(first);
    if (first) this.au.say("locked");
  }

  activateSpecial() {
    if (this.special <= 0 || !this.player.alive || this.specialT > 0 || this.nukeT > 0) return;
    this.special--;
    if (this.ship.special === "nuke") {
      this.nukeT = NUKE_FRAMES; this.flash = 30; this.shake = 40; this.au.nuke(); this.au.say("reich", true, 0.15);
      for (const e of this.enemies) if (e.kind === "boss") { e.hp -= e.maxHp * 0.12; if (e.hp <= 0) this.kill(e); }
    } else { this.specialT = SPECIAL_FRAMES; this.au.power(); this.au.siren(); this.au.say(this.ship.id === "us" ? "yeehaa" : "yesway", true, 0.15); }
  }

  turretPos(slot: TurretSlot): Vec { const m = TURRET_MOUNTS[this.ship.id][slot]; return { x: this.player.x + m.x, y: this.player.y + m.y }; }
  /** Fit the next free turret (top first, then bottom). Returns false when both are already fitted. */
  addTurret() {
    if (this.turretLevel >= TURRET_MAX_LEVEL) return false;
    this.turretLevel = turretLevelUp(this.turretLevel);
    if (this.turretLevel === TURRET_MAX_LEVEL) { this.flash = Math.max(this.flash, 5); this.popup(this.player.x, this.player.y - 14, "TURRETS MAX", "#72c5ef"); }
    return true;
  }
  /** Frames between trigger shots: DOUBLE, turret level 3, Rapid Fire and the US special all speed the guns up. */
  fireRate() { return fireCooldown(this.weapon, this.ship.dmg, this.ship.rate, { rateUp: this.rateUp, turretLevel: this.turretLevel, rapid: this.rapidT > 0, fury: this.fury() }); }
  startRapid() {
    const p = this.player;
    this.rapidT = RAPID_TIME; this.charge = 0; this.flash = Math.max(this.flash, 8);
    this.rings.push({ x: p.x, y: p.y, r: 6, v: 2.6, life: 22, max: 22, color: "#9fe8ff" });
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; this.parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * 2.4, vy: Math.sin(a) * 2.4, life: 16, max: 16, color: i % 2 ? "#e8fbff" : "#6fd6ff", size: 2 }); }
    this.popup(p.x, p.y - 16, "RAPID FIRE", "#9fe8ff"); this.au.rapidOn();
  }
  popup(x: number, y: number, text: string, color: string) { this.popups.push({ x, y, text, color, life: 50, max: 50 }); }
  /** Kill chain: several kills in quick succession give a small shake, a chime and bonus points. */
  registerKill(e: Enemy) {
    this.comboN = this.comboT > 0 ? this.comboN + 1 : 1; this.comboT = COMBO_WINDOW;
    if (this.comboN < COMBO_MIN) return;
    const bonus = comboBonus(this.comboN);
    this.score += bonus; this.shake = Math.max(this.shake, SHAKE.combo); this.flash = Math.max(this.flash, 2);
    this.popup(e.x, e.y - 8, `COMBO x${this.comboN}  +${bonus}`, "#ffe66d"); this.au.combo(this.comboN);
  }
  /** v3.1 turrets: extra forward guns that fire with the main cannon (75% of a main shell each). */
  fireTurrets() {
    if (this.turretLevel <= 0 || !this.player.alive) return;
    const t = turretShot(this.weapon, this.ship.dmg, this.ship.rate), big = this.weapon === "cannon";
    for (const slot of ["top", "bottom"] as const) {
      if (slot === "top" ? !this.turretTop : !this.turretBottom) continue;
      const o = this.turretPos(slot);
      this.bullets.push({ x: o.x + 9, y: o.y, vx: big ? 7.5 : 8.5, vy: (Math.random() - 0.5) * 0.15, dmg: t.dmg, r: big ? 5 : 2.5, kind: "shot", color: big ? "#ff9a50" : "#ffe9a6", dead: false, heavy: big });
    }
    this.tflash = 3; this.au.turretGun();
  }
  /** Cannon heat: buzzer from 10s, jams 10-12s, full overheat at 12s then 3s offline. */
  updateHeat(fire: boolean, dt: number) {
    const p = this.player, z = this.ship.id === "de";
    const h = stepHeat(this.heat, this.overheatT, fire && this.overheatT <= 0, dt);
    this.heat = h.heat; this.overheatT = h.cooldown;
    if (h.overheated) {
      this.au.overheat(); this.charge = 0; this.shake = Math.max(this.shake, 4);
      for (let i = 0; i < 16; i++) this.parts.push({ x: p.x + (z ? 20 : 12), y: p.y, vx: (Math.random() - 0.3) * 2, vy: -1 - Math.random() * 1.5, life: 30, max: 30, color: i % 3 ? "#e8f4ff" : "#9ec6e8", size: 2 + (i % 2) });
    }
    if (h.recovered) this.au.cooled();
    if (heatState(this.heat, this.overheatT) === "warning") { // 20-24s: buzzer pulses with mechanical clicks in between
      this.buzzT -= dt;
      if (this.buzzT <= 0) { this.au.heatBuzzer(); this.buzzT = 24; }
      else if (fire && this.buzzT > 11 && this.buzzT - dt <= 11 && Math.random() < 0.7) this.au.gunClick();
    }
    else this.buzzT = 0;
    if (this.overheatT > 0 && Math.random() < 0.6 * dt) // cooling steam off the barrel
      this.parts.push({ x: p.x + (z ? 18 : 10) + Math.random() * 6, y: p.y - 2, vx: -0.7 - Math.random() * 0.5, vy: -0.5 - Math.random() * 0.6, life: 26, max: 26, color: Math.random() < 0.5 ? "#dfefff" : "#a9cbe6", size: 2 + (Math.random() * 2 | 0) });
  }
  critical() { return (this.state === "play" || this.state === "pause") && isCritical(this.hp, this.player.alive); }
  /** Last armour bar: the craft burns, trails smoke and throws sparks until it dies or is repaired. */
  criticalEffects(dt: number) {
    const p = this.player, z = this.ship.id === "de", back = z ? -18 : -10;
    if (Math.random() < 0.9 * dt) this.parts.push({ x: p.x + back + Math.random() * 8, y: p.y - 2 + Math.random() * 4, vx: -0.9 - Math.random() * 0.6, vy: -0.3 - Math.random() * 0.5, life: 14 + Math.random() * 8, max: 22, color: FIRE[1 + (Math.random() * 4 | 0)] ?? "#ff862a", size: 2 + (Math.random() * 2 | 0) });
    if (Math.random() < 0.7 * dt) this.parts.push({ x: p.x + back - 4, y: p.y - 3, vx: -1.4 - Math.random() * 0.4, vy: -0.25 - Math.random() * 0.3, life: 44, max: 44, color: Math.random() < 0.5 ? "#3b3b40" : "#56565c", size: 3 + (Math.random() * 2 | 0) });
    if (Math.random() < 0.08 * dt) {
      const sx = p.x + (Math.random() - 0.5) * (z ? 36 : 22), sy = p.y + (Math.random() - 0.5) * 8;
      for (let i = 0; i < 6; i++) { const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.2; this.parts.push({ x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 8 + Math.random() * 8, max: 16, color: i % 2 ? "#fffce9" : "#9fd8ff", size: 1 }); }
      this.au.burst(0.04, 0.08, 6000, "highpass");
    }
  }

  shoot() {
    const p = this.player, z = this.ship.id === "de", m = mainShot(this.weapon, this.ship.dmg, this.ship.rate), big = this.weapon === "cannon";
    const tracer = z ? "#ffb347" : "#fff6b0", s0 = { x: p.x + (z ? 22 : 14), y: p.y + (z ? 3 : 0) };
    // a hot barrel sprays wider: up to five times the normal spread just before it overheats
    const unstable = this.heat >= HEAT_WARN ? 1 + ((this.heat - HEAT_WARN) / (HEAT_MAX - HEAT_WARN)) * 4 : 1;
    if (unstable > 1 && Math.random() < 0.5) this.parts.push({ x: p.x + (z ? 22 : 15), y: p.y - 1, vx: -0.6, vy: -0.5 - Math.random() * 0.4, life: 22, max: 22, color: Math.random() < 0.5 ? "#77777c" : "#a8a8a8", size: 2 });
    const jit = (Math.random() - 0.5) * 0.25 * unstable;
    if (big) { // heavy cannon: big slow shell, 3x damage
      this.bullets.push({ x: s0.x + 4, y: s0.y, vx: 7.5, vy: jit * 0.5, dmg: m.dmg, r: 7, kind: "shot", color: "#ff8040", dead: false, heavy: true });
      this.parts.push({ x: s0.x + 2, y: s0.y, vx: -0.5, vy: -0.3, life: 14, max: 14, color: "#8a8a8a", size: 3 });
    } else this.bullets.push({ x: s0.x, y: s0.y + (!z ? ((this.time | 0) % 2 ? -2 : 2) : 0), vx: 8.5, vy: jit, dmg: m.dmg, r: z ? 4 : 3, kind: "shot", color: tracer, dead: false });
    this.fireTurrets();
    if (this.fury()) this.bullets.push({ x: p.x - 14, y: p.y, vx: -8, vy: jit, dmg: m.dmg, r: 3, kind: "shot", color: "#ff9d3d", dead: false });
    this.au.gun(this.ship.id, big);
    this.parts.push({ x: p.x + (z ? 24 : 16), y: p.y + (z ? 3 : 0), vx: 0, vy: 0, life: 2, max: 2, color: this.rapidT > 0 ? "#bff2ff" : "#fff8d0", size: big ? 5 : 3 });
  }


  spawn(dt: number) {
    if (!wavesAllowed(this.bossPhase) || this.miniOn || this.stageClearing) return;
    if (!this.miniDone && this.scroll >= MINIBOSS_AT) {
      this.miniDone = true; this.miniOn = true; this.miniWarnT = 130;
      this.mk("miniboss", W + 45, 95, bossHealth(this.stage, this.diff) * 0.32, 38, 6000, false);
      this.au.siren(); this.au.say("holy"); return;
    }
    if (this.scroll > STAGE_LENGTH) { this.setBossPhase("calm"); return; } // waves stop: the calm before the boss
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const prog = this.scroll / STAGE_LENGTH, st = this.stage, gy = groundY(st);
    this.spawnT = Math.max(34, 92 - prog * 30 - st * 6) * this.diff.spawn;
    const r = Math.random(), y = 40 + Math.random() * (gy - 100);
    if (r < 0.14) { this.wave("interceptor", y, 2, 4); return; }
    if (r < 0.25) { this.mk("stuka", W + 30, 36 + Math.random() * 65, 5, 10, 500, Math.random() < 0.35); return; }
    if (r < 0.34) { this.mk("gunship", W + 45, 45 + Math.random() * 75, 10, 13, 900, true); return; }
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
    } else if (st === 4) { // Warszawa finale: everything at once
      if (r < 0.4) this.wave("plane", y, 3, 6);
      else if (r < 0.52) this.mk("v2", 160 + Math.random() * 280, gy, 3, 7, 400, false);
      else if (r < 0.66) this.mk("flak", W + 20, gy - 8, 11, 10, 300, Math.random() < 0.4);
      else if (r < 0.8) this.mk("bomber", W + 30, 40 + Math.random() * 90, 20, 16, 800, true);
      else if (noZep && prog > 0.08) this.mk("zeppelin", W + 70, 50 + Math.random() * 60, 54, 34, 2000, true);
      else this.wave("interceptor", y, 2, 5);
    } else if (st === 5) { // Hiroshima bay: dive bombers, gunships and shore batteries
      if (r < 0.42) this.wave("interceptor", y, 3, 5);
      else if (r < 0.56) this.mk("flak", W + 20, gy - 8, 12, 10, 300, Math.random() < 0.4);
      else if (r < 0.7) this.mk("stuka", W + 30, 36 + Math.random() * 65, 7, 10, 500, Math.random() < 0.35);
      else if (r < 0.84) this.mk("bomber", W + 30, 40 + Math.random() * 90, 22, 16, 800, true);
      else this.wave("plane", y, 3, 6);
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
    const h = (kind === "boss" || kind === "miniboss") ? hp : Math.max(1, Math.round(hp * this.diff.enemyHp));
    this.enemies.push({ kind, x, y, baseY: y, hp: h, maxHp: h, t: Math.random() * 6, r, vx: 0, vy: 0, score, fire: (60 + Math.random() * 80) * this.diff.fireDelay, drop, ...(kind === "boss" ? { special: 360 } : {}), telegraph: 0 });
  }

  updateEnemy(e: Enemy, dt: number) {
    e.hitFlash = Math.max(0, (e.hitFlash ?? 0) - dt);
    e.t += dt; const p = this.player, gy = groundY(this.stage);
    const aim = () => Math.atan2(p.y - e.y, p.x - e.x);
    if (e.kind === "plane") { e.x -= 2.3 * dt; e.y = e.baseY + Math.sin(e.t * 0.05) * 22 + (e.x < W * 0.5 ? (p.y - e.y) * 0.01 : 0); }
    else if (e.kind === "interceptor" && e.rear) { // v3.1: attacks from behind, overtakes the player, then breaks away
      e.x += (e.special ? 4.4 : 3.5) * dt;
      // steer toward the player's lane only while well behind, then commit to the line, so a quick dodge works
      if (e.x < p.x - 60) e.y += Math.max(-0.9, Math.min(0.9, (p.y - e.y) * 0.03)) * dt; else if (e.x > p.x + 20) e.y += (e.y < p.y ? -0.7 : 0.7) * dt;
      if (Math.random() < 0.5 * dt) this.parts.push({ x: e.x - 9, y: e.y, vx: -1, vy: 0, life: 10, max: 10, color: "#ffb347", size: 2 });
    }
    else if (e.kind === "interceptor") { e.x -= 3.4 * dt; e.y += Math.max(-1.8, Math.min(1.8, (p.y - e.y) * 0.035)) * dt; }
    else if (e.kind === "stuka") { e.x -= (e.x > W - 110 ? 1.3 : 2.1) * dt; if (e.x < W - 110) e.y = Math.min(gy - 20, e.y + 0.72 * dt); }
    else if (e.kind === "gunship") { e.x = Math.max(W - 105, e.x - 0.75 * dt); e.y = e.baseY + Math.sin(e.t * 0.035) * 12; }
    else if (e.kind === "bomber") { e.x -= (e.x > W - 140 ? 1.2 : 0.55) * dt; e.y = e.baseY + Math.sin(e.t * 0.02) * 6; }
    else if (e.kind === "balloon") { e.x -= 1.1 * dt; e.y = e.baseY + Math.sin(e.t * 0.03) * 4; }
    else if (e.kind === "flak" || e.kind === "ship" || e.kind === "tank") { e.x -= 1.1 * dt; e.y = e.baseY + (e.kind === "ship" ? Math.sin(e.t * 0.05) : 0); }
    else if (e.kind === "boat") { e.x -= 1.8 * dt; e.y = e.baseY + Math.sin(e.t * 0.2) * 0.6; if (Math.random() < 0.4) this.parts.push({ x: e.x + 10, y: e.y + 2, vx: 0.5, vy: -0.2, life: 14, max: 14, color: "#d8e8f0", size: 2 }); }
    else if (e.kind === "zeppelin") { if (e.x > W - 120) e.x -= 0.9 * dt; else e.x -= 0.25 * dt; e.y = e.baseY + Math.sin(e.t * 0.015) * 10; }
    else if (e.kind === "v2") {
      if (e.t < 80) { e.vy = Math.max(-3.2, e.vy - 0.1 * dt); e.y += e.vy * dt; e.vx = 0; if (e.y > gy) e.y = gy; }
      else { if (e.vx === 0) { const a = aim(), s = 2.4 * this.diff.bulletSpeed; e.vx = Math.cos(a) * s; e.vy = Math.sin(a) * s; this.au.fm(300, 0.3, 2, 3, 0.06, 0, 300); } e.x += e.vx * dt; e.y += e.vy * dt; }
      if (Math.random() < 0.6) this.parts.push({ x: e.x, y: e.y + (e.t < 80 ? 8 : 0), vx: (Math.random() - 0.5) * 0.4, vy: 0.4, life: 22, max: 22, color: Math.random() < 0.5 ? "#c8c8c8" : "#ffb347", size: 3 });
      return;
    } else if (e.kind === "miniboss") {
      e.x = Math.max(W - 95, e.x - dt); e.y = 112 + Math.sin(e.t * 0.02) * 45;
    } else { // boss
      if (e.x > W - (this.stage >= 3 ? 120 : 100)) e.x -= 0.7 * dt;
      if (this.stage === 1) e.y = e.baseY + Math.sin(e.t * 0.04) * 1.5;
      else e.y = H / 2 - 10 + Math.sin(e.t * 0.016) * (this.stage === 2 ? 45 : 60);
      if (this.stage === 1 && Math.random() < 0.3) this.parts.push({ x: e.x + 10, y: e.y - 40, vx: 0.6, vy: -0.6, life: 40, max: 40, color: "#3a3a3a", size: 4 });
    }
    if (e.kind === "boss") {
      this.bossDamageFx(e, dt);
      if ((e.telegraph ?? 0) > 0) {
        e.telegraph = Math.max(0, (e.telegraph ?? 0) - dt);
        if (e.telegraph === 0) this.bossSpecial(e);
        return;
      }
      e.special = (e.special ?? 360) - dt;
      if (e.special <= 0) { e.telegraph = 80; e.special = (430 + this.stage * 35) * this.diff.fireDelay; this.au.siren(); return; }
    }
    e.fire -= dt;
    if (e.fire > 0 || e.x > W - 4 || (e.rear && (e.x < 8 || e.x > p.x)) || !p.alive || this.nukeT > 0 || this.obstacles.some(o => o.cover && overlapsObstacle(e.x, e.y, 0, o))) return;
    this.au.enemyGun();
    const s = enemyShotSpeed(this.stage, this.diff), fd = this.diff.fireDelay;
    const shot = (a: number, c = "#ff6b3d", sp = s, ox = -e.r * 0.5, oy = 0) => this.bullets.push({ x: e.x + ox, y: e.y + oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: 1, r: 3, kind: "enemy", color: c, dead: false });
    const flak = (ox: number, oy: number) => { const a = -Math.PI / 2 - 0.4 - Math.random() * 0.6; this.bullets.push({ x: e.x + ox, y: e.y + oy, vx: Math.cos(a) * s * 1.8, vy: Math.sin(a) * s * 1.8, dmg: 1, r: 3, kind: "enemy", color: "#ffd23d", dead: false, arc: true }); };
    if (e.kind === "miniboss") {
      for (let i = -1; i <= 1; i++) shot(aim() + i * 0.22, "#70e4ea");
      e.fire = 85 * fd;
    } else if (e.kind === "boss") {
      const phase = Math.floor(e.t / 240) % 3, a = aim();
      if (this.stage === 1) { if (phase === 2) for (let i = 0; i < 4; i++) flak(-40 + i * 24, -24); else for (let i = 0; i < 3; i++) shot(a + (i - 1) * 0.14, "#ff3d3d", s * 1.2, -50, -18); }
      else if (phase === 0) for (let i = -2; i <= 2; i++) shot(Math.PI + i * 0.22);
      else if (phase === 1) for (let i = 0; i < 3; i++) shot(a + (i - 1) * 0.14, "#ff3d3d", s * 1.2);
      else for (let i = 0; i < 10; i++) shot((i / 10) * Math.PI * 2 + e.t * 0.05, "#ffd23d", s, 0);
      if (this.stage >= 3 && Math.random() < 0.35) this.mk("v2", e.x - 20, e.y + 20, 3, 7, 400, false);
      if (this.stage === 2 && Math.random() < 0.25) this.wave("plane", e.y, 2, 3);
      e.fire = (e.hp < e.maxHp / 2 ? 42 : 60) * fd;
    } else if (e.kind === "zeppelin") { for (let i = 0; i < 3; i++) shot(aim() + (i - 1) * 0.25); e.fire = 95 * fd; }
    else if (e.kind === "flak" || e.kind === "tank") { flak(0, -8); e.fire = 80 * fd; this.au.burst(0.08, 0.1, 900); }
    else if (e.kind === "ship") { flak(-10, -14); flak(10, -14); e.fire = 110 * fd; this.au.burst(0.1, 0.12, 700); }
    else if (e.kind === "balloon") e.fire = 9999;
    else if (e.kind === "plane" || e.kind === "interceptor") { if (Math.random() < (e.kind === "interceptor" ? 0.5 : 0.25)) shot(aim(), e.kind === "interceptor" ? "#ffcf60" : "#ff6b3d"); e.fire = (e.kind === "interceptor" ? 90 : 120) * fd; }
    else if (e.kind === "stuka") { this.bullets.push({ x: e.x, y: e.y + 8, vx: Math.cos(Math.PI / 2 - 0.25) * s * 1.5, vy: Math.sin(Math.PI / 2 - 0.25) * s * 1.5, dmg: 1, r: 4, kind: "enemy", color: "#ffd23d", dead: false, arc: true }); e.fire = 110 * fd; }
    else if (e.kind === "gunship") { for (let i = -1; i <= 1; i++) shot(aim() + i * 0.18, "#f48b55", s * 0.9); e.fire = 125 * fd; }
    else { shot(aim()); e.fire = (130 + Math.random() * 50) * fd; }
  }

  bossSpecial(e: Enemy) {
    const s = enemyShotSpeed(this.stage, this.diff) * 1.08;
    const shot = (a: number, oy = 0, arc = false) => this.bullets.push({ x: e.x - e.r * 0.6, y: e.y + oy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, dmg: 1, r: 4, kind: "enemy", color: this.stage === 1 ? "#ffd23d" : "#ff6547", dead: false, arc });
    if (this.stage === 0) {
      for (let i = -6; i <= 6; i++) shot(Math.PI + i * 0.105, (i % 3 - 1) * 9);
    } else if (this.stage === 1) {
      for (let i = 0; i < 8; i++) shot(-2.35 + i * 0.16, -18, true);
    } else if (this.stage === 2) {
      for (let i = 0; i < 5; i++) this.mk("interceptor", e.x + 25 + i * 18, 45 + i * 32, 2, 7, 250, i === 4);
    } else if (this.stage === 4) { // Inferno storm: double fan plus rockets
      for (let i = -8; i <= 8; i++) shot(Math.PI + i * 0.09, (i % 2) * 12);
      for (let i = 0; i < 6; i++) shot(-2.4 + i * 0.15, -20, true);
      for (let i = 0; i < 3; i++) this.mk("v2", e.x - 30 + i * 16, Math.min(groundY(4), e.y + 30), 3, 7, 400, false);
    } else if (this.stage === 5) { // Thunder barrage: full ring of shells plus diving escorts
      for (let i = 0; i < 18; i++) shot(i * Math.PI / 9, 0);
      for (let i = 0; i < 3; i++) this.mk("stuka", e.x + 20, 40 + i * 30, 7, 10, 500, i === 2);
    } else {
      for (let i = 0; i < 5; i++) this.mk("v2", e.x - 35 + i * 14, Math.min(groundY(3), e.y + 28 + i * 3), 3, 7, 400, false);
    }
    this.au.boom(true); this.shake = Math.max(this.shake, 10);
  }

  kill(e: Enemy) {
    this.score += e.score;
    this.kills = this.time - this.killTime < 180 ? this.kills + 1 : 1; this.killTime = this.time;
    if (e.kind === "boss") { /* the radio stays quiet until the wreck is gone; "Enemy down" follows the pause */ }
    else if (e.kind === "miniboss") this.au.say(this.ship.id === "de" ? (GERMAN_LAUGHS[Math.floor(Math.random() * GERMAN_LAUGHS.length)] ?? "laugh") : "bigdown", true);
    else if (this.kills >= 3) {
      const german = ["teufel", "schweinehund", "schwachsinnige", "nein", "fuehrer", "runterholen", "reich", "laugh", "laugh2", "laugh3", "ja", "punkte", "tod", "toeten", "fuckyeah"];
      const international = ["yeah", "alright", "fuck", "holy", "goddamn", "cowdung", "noway", "yesway", "yeehaa", "ohno", "fuckyeah", ...SHOUT_LINES, ...SHOUT_LINES];
      const lines = this.ship.id === "de" ? german : international;
      this.au.say(lines[Math.floor(Math.random() * lines.length)] ?? "yeah"); this.kills = 0;
    }
    else if (Math.random() < 0.15) {
      const de = ["ja", "punkte", "tod", "toeten", "down"], other = ["down", ...SHOUT_LINES];
      const pool = this.ship.id === "de" ? de : other;
      this.au.say(pool[Math.floor(Math.random() * pool.length)] ?? "down");
    }
    if (this.score > this.hi) { this.hi = this.score; localStorage.setItem("starlance-hi", String(this.hi)); }
    if (e.kind === "boss") { this.startBossDeath(e); return; }
    const big = e.kind === "zeppelin" || e.kind === "ship" || e.kind === "bomber";
    this.explode(e.x, e.y, big || e.kind === "miniboss" ? 3 : 1);
    if (e.kind === "miniboss") for (let i = 0; i < 9; i++) this.pending.push({ x: e.x + (hash(i * 3.1) - 0.5) * 70, y: e.y + (hash(i * 5.7) - 0.5) * 40, at: 6 + i * 7, scale: 1 + hash(i) * 1.2, loud: i % 3 === 0 });
    if (this.nukeT <= 0 || Math.random() < 0.15) this.au.boom(big);
    const size = impactSize(e.kind, e.r);
    if (size === "large") this.shake = Math.max(this.shake, SHAKE.largeDeath); else if (size === "medium") this.shake = Math.max(this.shake, SHAKE.mediumDeath);
    if (e.kind === "miniboss") this.shake = 22;
    this.registerKill(e);
    if (this.nukeT <= 0 && e.kind !== "miniboss" && capsuleDrop(e.drop, Math.random())) this.caps.push({ x: e.x, y: Math.min(e.y, groundY(this.stage) - 12), t: 0, kind: dropKind(Math.random()) });
    if (e.kind === "miniboss") { this.miniOn = false; this.flash = 15; this.miniWarnT = 0; this.bullets = this.bullets.filter(b => b.kind !== "enemy"); }
  }

  // ---------------------------------------------------------------- v3.0 boss presentation
  scrollSpeed() {
    if (this.stageClearing || this.miniOn) return 0;
    if (this.bossPhase === "fight") return 0.4;
    if (this.bossPhase === "warning") return 0.4 + 0.7 * Math.max(0, this.phaseT / (PHASE_LENGTH.warning ?? 1));
    return 1.1;
  }
  bossSize() {
    const big = this.stage === 5 ? 1.5 : this.stage === 4 ? 1.4 : this.stage === 3 ? 1.25 : 1;
    return this.stage === 1 ? { hw: 96, hh: 30, top: -55 } : this.stage === 2 ? { hw: 78, hh: 40, top: -40 } : { hw: 78 * big, hh: 26 * big, top: -28 * big };
  }
  setBossPhase(phase: BossPhase) {
    this.bossPhase = phase; this.phaseT = PHASE_LENGTH[phase] ?? 0;
    const p = this.player, e = this.dyingBoss, size = this.bossSize();
    if (phase === "calm") this.au.fadeOutSong((PHASE_LENGTH.calm ?? 150) / 60 * 0.9);
    else if (phase === "warning") { this.au.stopSong(); this.au.bossWarning(); this.flash = 6; }
    else if (phase === "fight") {
      this.bossOn = true;
      this.mk("boss", W + 100, this.stage === 1 ? groundY(1) - 22 : H / 2, bossHealth(this.stage, this.diff), 32, 20000, false);
      this.au.playSong(BOSS_SONG);
    } else if (phase === "death1" && e) { // phase 1: time slows, a huge blast tears through the hull, secondaries follow
      this.explode(e.x, e.y, 3.8); this.debris(e.x, e.y, 14, size.hw, size.hh);
      for (let i = 0; i < 7; i++) { const q = this.hullPoint(e, i + 3); this.pending.push({ x: q.x, y: q.y, at: 8 + i * 11, scale: 1.6 + hash(i) * 0.9, loud: i % 2 === 0 }); }
      this.rings.push({ x: e.x, y: e.y, r: 8, v: 3.2, life: 34, max: 34, color: "#fff2be" });
      this.flash = 26; this.shake = 34; this.au.heavyBoom(); this.au.fadeOutSong(1.8);
    } else if (phase === "death2" && e) { // phase 2: fire spreads, debris breaks away, heavier booms
      this.au.heavyBoom(); this.shake = Math.max(this.shake, 20);
    } else if (phase === "death3" && e) { // phase 3: final catastrophic explosion
      this.explode(e.x, e.y, 5.5);
      for (let i = 0; i < 10; i++) { const q = this.hullPoint(e, i); this.explode(q.x, q.y, 2 + hash(i * 2.3) * 1.6); }
      for (let i = 0; i < 10; i++) { const q = this.hullPoint(e, i + 20); this.pending.push({ x: q.x + (hash(i) - 0.5) * 40, y: q.y + (hash(i + 4) - 0.5) * 30, at: 5 + i * 7, scale: 1.5 + hash(i * 3) * 1.4, loud: i % 3 === 0 }); }
      this.debris(e.x, e.y, 50, size.hw * 1.6, size.hh * 1.4);
      for (const [r, v, life, color] of [[10, 5.5, 40, "#ffffff"], [6, 3.6, 55, "#ffc44e"], [4, 2.2, 70, "#ff862a"]] as const) this.rings.push({ x: e.x, y: e.y, r, v, life, max: life, color });
      this.flash = 45; this.shake = 56; this.au.catastrophe();
    } else if (phase === "aftermath") { // phase 4: brief silence
      this.dyingBoss = null; this.au.stopSong();
    } else if (phase === "victory") { // phase 5: "Enemy Down", then the victory melody, then the stage music
      this.au.say("enemydown", true);
    } else if (phase === "clear") {
      this.au.stopSong(); this.au.jingle(); p.inv = 0;
    }
  }
  /** Slow motion while the first death blast goes off. */
  timeScale() { return this.state === "play" ? deathTimeScale(this.bossPhase, this.phaseT) : 1; }
  updateBossPhase(dt: number) {
    if (this.bossPhase === "none" || this.bossPhase === "fight") return;
    const before = this.phaseT; this.phaseT -= dt;
    const crossed = (t: number) => before > t && this.phaseT <= t;
    if (DEATH_PHASES.includes(this.bossPhase)) this.dyingEffects(dt);
    if (this.bossPhase === "victory") {
      const len = PHASE_LENGTH.victory ?? 330;
      if (crossed(len - 60)) this.au.victoryTune();
      if (crossed(len - 205)) this.au.playSong(stageSong(this.stage), 1.8);
      if (this.ship.id === "de" && crossed(70)) this.au.say(GERMAN_LAUGHS[Math.floor(Math.random() * GERMAN_LAUGHS.length)] ?? "laugh", true);
    }
    if (this.phaseT > 0) return;
    const next = nextBossPhase(this.bossPhase);
    if (next) { this.setBossPhase(next); return; }
    // stage clear finished
    this.bossPhase = "none";
    if (this.stage >= STAGES.length - 1) { this.state = "win"; this.au.playSong(4, 1); return; }
    this.stage++; this.beginStage();
  }
  startBossDeath(e: Enemy) {
    this.bossOn = false; this.stageClearing = true; this.bossBonus = e.score;
    this.dyingBoss = { ...e, hp: 0, telegraph: 0 };
    this.enemies = this.enemies.filter(o => o !== e);
    this.bullets = this.bullets.filter(b => b.kind !== "enemy");
    for (const o of this.enemies) { this.score += o.score; this.explode(o.x, o.y, o.kind === "zeppelin" || o.kind === "bomber" ? 2 : 1); }
    this.enemies = [];
    if (this.score > this.hi) { this.hi = this.score; localStorage.setItem("starlance-hi", String(this.hi)); }
    this.setBossPhase("death1");
  }
  debris(x: number, y: number, n: number, hw: number, hh: number, big = false) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, v = (big ? 1 : 1.5) + Math.random() * 3.5;
      this.parts.push({ x: x + (Math.random() - 0.5) * hw, y: y + (Math.random() - 0.5) * hh, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.16, life: 60 + Math.random() * 50, max: 110, color: METAL[1 + (Math.random() * 4 | 0)] ?? "#526674", size: big ? 3 + (Math.random() * 3 | 0) : 2 + (Math.random() * 3 | 0) });
    }
  }
  /** Fixed spots on the boss hull (deterministic per index) where damage, fire and blasts appear. */
  hullPoint(e: Enemy, i: number): Vec {
    const { hw, hh } = this.bossSize();
    // the first spots are laid out by hand so early damage spreads over the whole hull, the rest are scattered
    const fixed = HULL_SPOTS[i];
    if (fixed) return this.stage === 1 ? { x: e.x + fixed[0] * hw * 0.85, y: e.y - 14 + fixed[1] * 32 } : { x: e.x + fixed[0] * hw * 0.85, y: e.y + fixed[1] * hh * 1.1 };
    const u = hash(i * 12.97 + 3.1), v = hash(i * 7.31 + 0.7);
    if (this.stage === 1) return { x: e.x + (u - 0.5) * hw * 1.7, y: e.y - 14 + (v - 0.5) * 36 };
    const a = u * Math.PI * 2, rr = Math.sqrt(v) * 0.82;
    return { x: e.x + Math.cos(a) * hw * rr, y: e.y + Math.sin(a) * hh * rr * (this.stage === 2 ? 1.2 : 0.95) };
  }
  /** How many hull fires burn: from the damage level in battle, spreading across the hull while it dies. */
  fireCount(e: Enemy) {
    if (e === this.dyingBoss) {
      const k = 1 - this.phaseT / (PHASE_LENGTH[this.bossPhase] ?? 1);
      return this.bossPhase === "death1" ? 6 : this.bossPhase === "death2" ? 6 + Math.floor(k * 14) : 20;
    }
    return [0, 0, 2, 4, 7][bossDamageLevel(e.hp, e.maxHp)] ?? 0;
  }
  fireParticle(q: Vec, heavy: boolean) {
    this.parts.push({ x: q.x + (Math.random() - 0.5) * 4, y: q.y, vx: -0.6 + (Math.random() - 0.5) * 0.4, vy: -0.5 - Math.random() * (heavy ? 1.1 : 0.7), life: 14 + Math.random() * (heavy ? 18 : 10), max: 32, color: FIRE[1 + (Math.random() * 4 | 0)] ?? "#ff862a", size: heavy ? 2 + (Math.random() * 3 | 0) : 2 });
  }
  smokeParticle(q: Vec, size: number) {
    const c = Math.random();
    this.parts.push({ x: q.x, y: q.y - 3, vx: -0.8 - Math.random() * 0.4, vy: -0.45 - Math.random() * 0.5, life: 40 + size * 6, max: 40 + size * 6, color: c < 0.35 ? "#3a3a40" : c < 0.7 ? "#64646c" : "#8c8c94", size });
  }
  /** Live boss reacts to damage: smoke at 75%, fire at 50%, fires/explosions/debris at 25%, heavy failure when critical. */
  bossDamageFx(e: Enemy, dt: number) {
    const lvl = bossDamageLevel(e.hp, e.maxHp); if (lvl === 0) return;
    const fires = this.fireCount(e), smokes = [0, 2, 3, 4, 6][lvl] ?? 0;
    for (let i = 0; i < smokes; i++) if (Math.random() < (lvl === 1 ? 0.22 : 0.32) * dt) this.smokeParticle(this.hullPoint(e, i), lvl === 1 ? 3 : lvl === 2 ? 5 : 6);
    for (let i = 0; i < fires; i++) if (Math.random() < (lvl >= 4 ? 0.5 : 0.3) * dt) this.fireParticle(this.hullPoint(e, i), lvl >= 4);
    if (lvl >= 3) {
      if (Math.random() < (lvl >= 4 ? 0.05 : 0.016) * dt) { const q = this.hullPoint(e, Math.floor(Math.random() * 12)); this.explode(q.x, q.y, lvl >= 4 ? 1.4 : 0.8); this.au.boom(lvl >= 4); if (lvl >= 4) this.shake = Math.max(this.shake, 8); }
      if (Math.random() < 0.012 * dt) { const q = this.hullPoint(e, Math.floor(Math.random() * 12)); this.debris(q.x, q.y, 4, 10, 6); }
    }
    if (lvl >= 4) {
      if (Math.random() < 0.12 * dt) { const q = this.hullPoint(e, Math.floor(Math.random() * 16)); for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.6; this.parts.push({ x: q.x, y: q.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 8 + Math.random() * 8, max: 16, color: i % 2 ? "#fffce9" : "#9fd8ff", size: 1 }); } }
      e.y += (Math.random() - 0.5) * 0.8 * dt; // failing engines make it lurch
    }
  }
  /** Boss death phases 1-3: slow-motion blast, spreading fire and debris, then the final catastrophe. */
  dyingEffects(dt: number) {
    const e = this.dyingBoss; if (!e) return;
    const ph = this.bossPhase, { hw, hh } = this.bossSize(), k = 1 - this.phaseT / (PHASE_LENGTH[ph] ?? 1);
    const before = this.phaseT + dt, every = (n: number) => Math.floor(before / n) !== Math.floor(this.phaseT / n);
    const pt = () => ({ x: e.x + (Math.random() - 0.5) * hw * 1.8, y: e.y + (Math.random() - 0.5) * hh * 1.7 });
    e.t += dt; e.hitFlash = Math.floor(this.time / 4) % 2 ? 6 : 0;
    e.x += (e.x > W - hw * 0.85 ? -0.9 : 0.03) * dt; // a boss killed while still entering drifts into view for its finale
    if (ph === "death1") {
      this.shake = Math.max(this.shake, 8);
      if (Math.random() < 0.1 * dt) { const q = pt(); this.explode(q.x, q.y, 0.9 + Math.random()); this.au.boom(Math.random() < 0.4); }
      if (every(26)) { const q = pt(); this.explode(q.x, q.y, 2.4); this.au.boom(true); this.shake = Math.max(this.shake, 20); }
    } else if (ph === "death2") {
      e.y += (this.stage === 1 ? 0.1 : 0.04 + k * 0.22) * dt;
      this.shake = Math.max(this.shake, 6 + k * 8);
      const split = Math.max(0, (k - 0.45) / 0.55);
      if (Math.random() < (0.13 - split * 0.05) * dt) { const q = split > 0 && Math.random() < 0.5 ? { x: e.x + (Math.random() - 0.5) * 16, y: e.y + (Math.random() - 0.5) * hh * 1.6 } : pt(); this.explode(q.x, q.y, 0.8 + Math.random() * 1.1); this.au.boom(Math.random() < 0.3); }
      if (every(40)) { const q = pt(); this.explode(q.x, q.y, 2.6 + k * 0.6); this.debris(q.x, q.y, 10, 22, 12); this.au.heavyBoom(); this.shake = Math.max(this.shake, 24); this.flash = Math.max(this.flash, 7); }
      if (every(31)) { const q = this.hullPoint(e, Math.floor(Math.random() * 20)); this.debris(q.x, q.y, 6, 8, 6, true); this.explode(q.x, q.y, 0.7); } // plates tear off
    } else if (ph === "death3") {
      this.shake = Math.max(this.shake, 30 * (1 - k));
      if (Math.random() < 0.6 * dt) this.smokeParticle({ x: e.x + (Math.random() - 0.5) * hw, y: e.y + (Math.random() - 0.5) * hh }, 5 + (Math.random() * 3 | 0));
      return;
    }
    const fires = this.fireCount(e);
    for (let i = 0; i < fires; i++) if (Math.random() < 0.3 * dt) this.fireParticle(this.hullPoint(e, i), true);
    if (Math.random() < 0.8 * dt) this.smokeParticle(this.hullPoint(e, Math.floor(Math.random() * fires)), 4 + (Math.random() * 3 | 0));
  }
  updatePending(dt: number) {
    if (!this.pending.length) return;
    for (const q of this.pending) { q.at -= dt; if (q.at <= 0) { this.explode(q.x, q.y, q.scale); if (q.loud) this.au.boom(true); this.shake = Math.max(this.shake, 10); } }
    this.pending = this.pending.filter(q => q.at > 0);
  }

  hurt() {
    const p = this.player;
    if (this.shield > 0) { // absorbs the first and second hit, shatters on the third
      const r = shieldHit(this.shield); this.shield = r.strength; p.inv = 50; this.shieldFlash = 12;
      if (r.broken) {
        this.au.shieldBreak(); this.flash = Math.max(this.flash, 6); this.shake = Math.max(this.shake, 6); this.popup(p.x, p.y - 16, "SHIELD DOWN", "#ff8a6a");
        for (let i = 0; i < 22; i++) { const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 2.5; this.parts.push({ x: p.x + Math.cos(a) * 16, y: p.y + Math.sin(a) * 10, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 20, max: 20, color: i % 2 ? "#bff2ff" : "#5fd0ff", size: 2 }); }
      } else this.au.shieldHit();
      return;
    }
    const before = this.hp;
    this.hp = armourAfterHit(this.hp, false);
    this.au.crash();
    // entering the final armour bar: one desperate shout, never repeated on later hits
    if (shouldShoutCritical(before, this.hp, this.critShouted)) { this.critShouted = true; this.au.say("kurwa", true, 0.1); }
    else this.au.say("warning", true, 0.22);
    this.au.raidSiren();
    if (this.hp > 0) { p.inv = 90; this.shake = 14; this.au.armour(); this.spark(p.x, p.y, true, true); this.explode(p.x, p.y, 1.3); this.explode(p.x + 6, p.y - 4, 0.8); for (let i = 0; i < 14; i++) { const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 3; this.parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 26, max: 26, color: i % 2 ? "#ffd27a" : "#c8c8c8", size: 2 }); } return; }
    this.explode(p.x, p.y, 2); this.au.die(); this.shake = 20;
    p.alive = false; p.respawn = 110; this.lives--; this.charge = 0; this.specialT = 0;
    for (const slot of ["top", "bottom"] as const) if (slot === "top" ? this.turretTop : this.turretBottom) { const o = this.turretPos(slot); this.caps.push({ x: o.x, y: o.y + (slot === "top" ? -10 : 10), t: 0, kind: "capsule" }); }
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
    const menu = this.state === "opening" || this.state === "title" || this.state === "stages" || this.state === "select" || this.state === "diff" || (this.state === "settings" && this.settingsReturn === "title");
    if (menu) this.bgWall(c);
    else {
      [this.bgLondon, this.bgNorway, this.bgParis, this.bgBerlin, this.bgWarsaw, this.bgHiroshima][this.stage]?.call(this, c);
      if (this.state === "intro") this.drawLaunch(c, "back");
      for (const u of this.caps) this.drawCapsule(c, u);
      for (const e of this.enemies) this.drawEnemy(c, e);
      if (this.dyingBoss) this.drawDyingBoss(c, this.dyingBoss);
      for (const o of this.obstacles) this.drawObstacle(c, o);
      for (const b of this.bullets) this.drawBullet(c, b);
      this.drawPlayer(c);
      if (this.state === "intro") this.drawLaunch(c, "front");
      for (const q of this.parts) { c.globalAlpha = Math.max(0, Math.min(1, q.life / q.max * 1.5)); c.fillStyle = q.color; c.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size); }
      c.globalAlpha = 1;
      for (const blast of this.blasts) this.drawBlast(c, blast);
      for (const ring of this.rings) { c.globalAlpha = Math.max(0, ring.life / ring.max); c.strokeStyle = ring.color; c.lineWidth = 2 + ring.life / ring.max * 3; c.beginPath(); c.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2); c.stroke(); }
      c.globalAlpha = 1; c.lineWidth = 1;
      for (const q of this.popups) { c.globalAlpha = Math.min(1, q.life / 15); this.text(c, q.text, Math.round(q.x), Math.round(q.y), 6, q.color, "center"); }
      c.globalAlpha = 1;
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
    this.houses(c, 0.25, H - 44, "#5a5a64", 4, 30, null, () => {});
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

  bgWarsaw(c: CanvasRenderingContext2D) {
    // Burning Warsaw at night: blood-red sky, ruined old town, the castle clock tower and Sigismund's column.
    this.grad(c, ["#08040a", "#160610", "#2a0a12", "#440e12", "#641810", "#8a2810", "#b23e12", "#6a200e"]);
    const glow = 0.25 + Math.sin(this.time * 0.05) * 0.08; c.fillStyle = `rgba(255,90,20,${glow})`; c.fillRect(0, H - 110, W, 90);
    for (let i = 0; i < 7; i++) { const x = ((i * 83 - this.scroll * 0.15) % 600 + 600) % 600 - 60; c.fillStyle = "rgba(12,6,8,0.55)"; for (let k = 0; k < 7; k++) c.fillRect(x + Math.sin(this.time * 0.02 + k + i) * 7 - k * 5, 170 - k * 24, 24 + k * 7, 24); }
    this.searchlights(c, H - 30, 4, 0.05);
    const u = this.scroll * 0.3, wd = 70, st = Math.floor(u / wd);
    for (let i = -1; i < W / wd + 3; i++) {
      const n = st + i, x = n * wd - u, hh = 60 + Math.floor(hash(n) * 50);
      c.fillStyle = "#1c1014";
      if (n % 5 === 0) { // castle clock tower with spire
        c.fillRect(x + 20, H - 170, 26, 150); c.beginPath(); c.moveTo(x + 18, H - 170); c.lineTo(x + 33, H - 205); c.lineTo(x + 48, H - 170); c.fill();
        c.fillStyle = "#ffcf60"; c.fillRect(x + 29, H - 150, 8, 8); c.fillStyle = "#1c1014"; c.fillRect(x + 32, H - 149, 1, 4);
      } else if (n % 7 === 3) { // Sigismund's column
        c.fillRect(x + 30, H - 150, 6, 130); c.fillRect(x + 25, H - 30, 16, 10); c.fillRect(x + 28, H - 160, 10, 10);
      } else { // ruined tenements with broken gables
        c.fillRect(x, H - 20 - hh, wd - 8, hh); c.fillStyle = "#08040a";
        for (let k = 6; k < wd - 14; k += 12) for (let r = H - 10 - hh; r < H - 34; r += 14) if (hash(n * 13 + k + r) > 0.35) c.fillRect(x + k, r, 5, 7);
        c.fillStyle = hash(n + 3) > 0.5 ? "#ff6b1a" : "#08040a"; c.fillRect(x + 10 + Math.floor(hash(n + 1) * 30), H - 20 - hh, 12, 6);
      }
    }
    const u2 = this.scroll, wd2 = 56, st2 = Math.floor(u2 / wd2);
    for (let i = -1; i < W / wd2 + 2; i++) {
      const n = st2 + i, x = n * wd2 - u2, base = H - 24, h = 14 + Math.floor(hash(n * 7) * 16);
      c.fillStyle = "#2e1e1a"; c.fillRect(x, base - h, wd2 - 4, h); c.fillStyle = "#4a2e24"; c.fillRect(x + 4, base - h - 4, 10, 4);
      if (n % 3 === 0) { c.fillStyle = "#e8e2d8"; c.fillRect(x + 30, base - h - 22, 1, 22); c.fillRect(x + 31, base - h - 22, 10, 3); c.fillStyle = "#c81e2a"; c.fillRect(x + 31, base - h - 19, 10, 3); }
    }
  }

  bgHiroshima(c: CanvasRenderingContext2D) {
    // Hiroshima bay at dusk: violet-orange sky, setting sun, distant mountains, river bridges and shipyard cranes.
    this.grad(c, ["#1a1030", "#2c1640", "#4a1e48", "#7a2a44", "#b0443a", "#e0703a", "#f4a050", "#3a4a66"]);
    c.fillStyle = "rgba(255,150,70,0.85)"; c.beginPath(); c.arc(360, 150, 34, 0, 7); c.fill();
    c.fillStyle = "rgba(255,210,120,0.9)"; c.beginPath(); c.arc(360, 150, 24, 0, 7); c.fill();
    for (let k = 0; k < 4; k++) { c.fillStyle = "rgba(60,20,50,0.5)"; c.fillRect(300 - k * 20, 140 + k * 9, 120 + k * 40, 2); }
    const m = this.scroll * 0.08; c.fillStyle = "#3a2a4a";
    for (let i = -1; i < 8; i++) { const x = i * 90 - (m % 90); c.beginPath(); c.moveTo(x - 20, 200); c.lineTo(x + 30, 150 + hash(i + Math.floor(m / 90)) * 25); c.lineTo(x + 90, 200); c.fill(); }
    c.fillStyle = "#2a3550"; c.fillRect(0, 200, W, 30);
    for (let y = 204; y < 230; y += 5) { c.fillStyle = "rgba(255,170,90,0.25)"; c.fillRect(((y * 37 - this.scroll * 0.5) % 60 + 60) % 60 + 330, y, 50, 1); }
    this.searchlights(c, H - 30, 3, 0.04);
    const u = this.scroll * 0.3, wd = 72, st = Math.floor(u / wd);
    for (let i = -1; i < W / wd + 3; i++) {
      const n = st + i, x = n * wd - u; c.fillStyle = "#1e1628";
      if (n % 6 === 0) { // shipyard crane
        c.fillRect(x + 20, H - 150, 6, 126); c.fillRect(x - 10, H - 150, 70, 5); c.fillRect(x + 50, H - 145, 1, 30); c.fillRect(x + 46, H - 116, 9, 5);
      } else if (n % 5 === 2) { // river bridge
        c.fillRect(x - 6, H - 60, wd + 12, 5); for (let k = 0; k < wd; k += 18) c.fillRect(x + k, H - 56, 4, 32);
      } else { // tiled-roof houses
        const hh = 24 + Math.floor(hash(n) * 30); c.fillRect(x + 4, H - 24 - hh, wd - 14, hh);
        c.fillStyle = "#2e2236"; c.beginPath(); c.moveTo(x - 2, H - 24 - hh); c.lineTo(x + (wd - 6) / 2, H - 38 - hh); c.lineTo(x + wd - 4, H - 24 - hh); c.fill();
        c.fillStyle = hash(n + 5) > 0.6 ? "#ffcf60" : "#140e1c"; c.fillRect(x + 14, H - 14 - hh, 5, 6); c.fillRect(x + 32, H - 14 - hh, 5, 6);
      }
    }
  }

  fgStage(c: CanvasRenderingContext2D) {
    const gy = groundY(this.stage);
    if (this.stage === 1) return; // sea is part of the background
    const cols = [["#1a1416", "#3a2a22"], [], ["#3a3632", "#5a544a"], ["#1e1816", "#4a3426"], ["#1c1210", "#5a2a1a"], ["#1a1a22", "#3e4a5a"]][this.stage] ?? ["#222", "#444"];
    c.fillStyle = cols[0] ?? "#222"; c.fillRect(0, gy, W, H - gy); c.fillStyle = cols[1] ?? "#444"; c.fillRect(0, gy, W, 2);
    const off = this.scroll % 16; c.fillStyle = "rgba(0,0,0,0.35)"; for (let x = -off; x < W; x += 16) c.fillRect(x, gy + 8, 8, 2);
    if (this.stage === 0 || this.stage === 3 || this.stage === 4) { // fires along the street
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

  drawObstacle(c: CanvasRenderingContext2D, o: Obstacle) {
    c.save(); c.translate(Math.round(o.x), o.y);
    if (o.kind === "mountain") {
      const rock = c.createLinearGradient(0, 0, o.w, 0); rock.addColorStop(0, "#384653"); rock.addColorStop(0.45, "#8798a5"); rock.addColorStop(1, "#273440");
      c.fillStyle = rock; c.fillRect(0, 0, o.w, o.h);
      for (let i = 0; i < 12; i++) { const x = hash(i + 12) * o.w; c.strokeStyle = i % 2 ? "#adb7bc" : "#263541"; c.beginPath(); c.moveTo(x, 0); c.lineTo(x - 12, o.h * 0.5); c.lineTo(x + 6, o.h); c.stroke(); }
      const edge = o.ceiling ? o.h - 6 : 0;
      c.fillStyle = "#dce9ef"; c.fillRect(0, edge, o.w, 5); c.fillStyle = "#91afc5"; c.fillRect(0, edge + (o.ceiling ? -2 : 5), o.w, 2);
      for (let x = 3; x < o.w; x += 13) { c.fillStyle = "#eff7fa"; c.fillRect(x, edge + (o.ceiling ? 4 : -2), 7, 3); }
      c.restore(); return;
    }
    if (o.kind === "eiffel") {
      const cx = o.w / 2;
      c.strokeStyle = "#282b32"; c.lineWidth = 7;
      c.beginPath(); c.moveTo(4, o.h); c.lineTo(cx - 12, 74); c.lineTo(cx - 3, 6); c.lineTo(cx + 3, 6); c.lineTo(cx + 12, 74); c.lineTo(o.w - 4, o.h); c.stroke();
      c.strokeStyle = "#b8a58a"; c.lineWidth = 3;
      for (let y = 12; y < o.h; y += 14) {
        const half = 5 + y / o.h * 38, next = 5 + Math.min(o.h, y + 14) / o.h * 38;
        c.beginPath(); c.moveTo(cx - half, y); c.lineTo(cx + next, y + 14); c.moveTo(cx + half, y); c.lineTo(cx - next, y + 14); c.moveTo(cx - half, y); c.lineTo(cx + half, y); c.stroke();
      }
      c.fillStyle = "#dcc6a2"; c.fillRect(cx - 14, 68, 28, 4); c.fillRect(cx - 31, 142, 62, 5);
      c.fillStyle = "#51483e"; c.fillRect(cx - 14, 72, 28, 3); c.fillRect(cx - 31, 147, 62, 4);
      c.strokeStyle = "#dcc6a2"; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, 6); c.lineTo(cx, -8); c.stroke();
      if (o.hp < o.maxHp) { c.fillStyle = "#ff9c39"; for (let i = 0; i < Math.ceil((1 - o.hp / o.maxHp) * 6); i++) c.fillRect(cx - 7 + hash(i + 1) * 14, 30 + i * 26, 4, 7); }
      c.lineWidth = 1; c.restore(); return;
    }
    c.fillStyle = "#242833"; c.fillRect(-1, -1, o.w + 2, o.h + 2);
    for (let row = 0; row < o.h; row += 8) for (let col = -((row / 8) % 2) * 8; col < o.w; col += 16) {
      c.fillStyle = row % 16 ? "#626b77" : "#78828b"; c.fillRect(Math.max(0, col), row, Math.min(15, o.w - Math.max(0, col)), Math.min(7, o.h - row));
      c.fillStyle = "#a3adb2"; c.fillRect(Math.max(0, col), row, Math.min(15, o.w - Math.max(0, col)), 1);
    }
    if (o.cover) for (let x = 0; x < o.w; x += 12) { c.fillStyle = "#99a1a4"; c.fillRect(x, -5, 7, 5); }
    if (this.stage === 3) { this.banner(c, o.w / 2 - 7, 8, 14, Math.min(36, o.h - 12)); c.fillStyle = "#242833"; c.fillRect(7, 14, 4, 10); c.fillRect(o.w - 11, 14, 4, 10); }
    if (o.hp < o.maxHp) { c.strokeStyle = "#202630"; c.beginPath(); c.moveTo(8, 3); c.lineTo(18, 12); c.lineTo(12, 22); c.lineTo(25, o.h - 2); c.stroke(); }
    c.restore();
  }

  drawCapsule(c: CanvasRenderingContext2D, u: Capsule) {
    const bob = Math.round(Math.sin(u.t * 0.12) * 2), x = Math.round(u.x), y = Math.round(u.y) + bob;
    const colors: Record<DropKind, string> = { capsule: "#ff7a1a", blue: "#3d8cff", speed: "#f2d44f", missile: "#ef8b45", double: "#e9e4c8", cannon: "#ef5d4e", turret: "#72c5ef", shield: "#71df9b", life: "#f3f0dc", random: "#d68cf2" };
    const labels: Record<DropKind, string> = { capsule: "", blue: "B", speed: "S", missile: "M", double: "D", cannon: "C", turret: "T", shield: "SH", life: "1UP", random: "R" };
    c.fillStyle = "#2a2018"; c.fillRect(x - 9, y - 6, 18, 12);
    c.fillStyle = colors[u.kind]; c.fillRect(x - 8, y - 5, 16, 10);
    c.fillStyle = "#fff4cf"; c.fillRect(x - 7, y - 4, 9, 2);
    c.fillStyle = "#c8a040"; c.fillRect(x - 10, y - 2, 2, 4); c.fillRect(x + 8, y - 2, 2, 4);
    if (labels[u.kind]) this.text(c, labels[u.kind], x, y + 3, labels[u.kind] === "1UP" ? 4 : 6, "#17212a", "center");
  }

  drawBullet(c: CanvasRenderingContext2D, b: Bullet) {
    const x = Math.round(b.x), y = Math.round(b.y);
    if (b.kind === "enemy") {
      c.save(); c.translate(x, y); c.rotate(Math.atan2(b.vy, b.vx));
      c.fillStyle = "#592732"; c.fillRect(-7, -2, 10, 4); c.fillStyle = b.color; c.fillRect(-5, -1, 8, 2);
      c.fillStyle = "#fff5b0"; c.fillRect(0, -1, 3, 2); c.fillStyle = "#e0573c"; c.fillRect(-9, 0, 2, 1); c.restore(); return;
    }
    if (b.kind === "homing") { // Patch 2 missile: slim rocket with red warhead, fins and exhaust flame
      c.save(); c.translate(x, y); c.rotate(Math.atan2(b.vy, b.vx));
      c.fillStyle = "#101b26"; c.fillRect(-8, -2.5, 14, 5); c.fillStyle = "#9db4bd"; c.fillRect(-7, -1.5, 12, 3);
      c.fillStyle = "#e7f3e9"; c.fillRect(-5, -1.5, 8, 1); c.fillStyle = "#d84e3f"; c.fillRect(4, -1.5, 3, 3);
      c.fillStyle = "#27343c"; c.fillRect(-8, -4.5, 3, 9);
      c.fillStyle = Math.random() < 0.5 ? "#fffacb" : "#ffb347"; c.fillRect(-13, -1, 5, 2); c.fillStyle = "#ff7a1a"; c.fillRect(-16, -0.5, 3, 1);
      c.restore(); return;
    }
    if (b.heavy) { // heavy cannon shell: big, glowing, smoking
      const big = b.r >= 7;
      c.save(); c.translate(x, y); c.rotate(Math.atan2(b.vy, b.vx)); if (!big) c.scale(0.75, 0.75);
      c.fillStyle = "rgba(255,140,60,0.25)"; c.beginPath(); c.ellipse(0, 0, 13, 7, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#3a1a10"; c.fillRect(-11, -4, 18, 8); c.fillStyle = "#ff8040"; c.fillRect(-9, -3, 15, 6);
      c.fillStyle = "#ffd28a"; c.fillRect(-4, -2, 10, 3); c.fillStyle = "#fffbe0"; c.fillRect(3, -2, 5, 4);
      c.fillStyle = Math.random() < 0.5 ? "#ff6a1a" : "#ffb347"; c.fillRect(-17, -1.5, 6, 3);
      c.restore(); return;
    }
    // tracer round
    c.save(); c.translate(x, y); c.rotate(Math.atan2(b.vy, b.vx));
    c.fillStyle = "#96302c"; c.fillRect(-11, -2, 14, 4);
    c.fillStyle = b.color; c.fillRect(-8, -1, 12, 2); c.fillStyle = "#fffbe0"; c.fillRect(1, -1, 4, 2);
    c.fillStyle = "#ef763e"; c.fillRect(-14, 0, 3, 1); c.restore();
  }

  // player crafts, facing right
  drawShip(c: CanvasRenderingContext2D, id: ShipId, x: number, y: number, t: number) {
    drawCraft(c, id, x, y, t);
  }

  drawPlayer(c: CanvasRenderingContext2D) {
    const p = this.player;
    if (!p.alive || this.state === "over" || this.state === "win" || (p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0)) return;
    const cloak = this.cloaked(), crit = this.critical();
    if (cloak) c.globalAlpha = Math.floor(this.time / 3) % 2 ? 0.35 : 0.9;
    // a dying craft shudders
    const jx = crit && Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0, jy = crit && Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0;
    if (this.rapidT > 0) this.drawRapidGlow(c, Math.round(p.x) + jx, Math.round(p.y) + jy, "engine");
    this.drawShip(c, this.ship.id, Math.round(p.x) + jx, Math.round(p.y) + jy, this.time);
    this.drawTurrets(c, jx, jy);
    if (this.rapidT > 0) this.drawRapidGlow(c, Math.round(p.x) + jx, Math.round(p.y) + jy, "weapon");
    if (crit) this.drawDamage(c, Math.round(p.x) + jx, Math.round(p.y) + jy);
    c.globalAlpha = 1;
    const x = Math.round(p.x), y = Math.round(p.y);
    if (this.shield > 0) this.drawShield(c, x, y);
    if (this.fury()) { c.fillStyle = Math.floor(this.time / 3) % 2 ? "#ff7a1a" : "#ffe66d"; c.fillRect(x - 18, y - 1, 3, 2); }
    if (this.charge > 15 && this.rapidT <= 0) { // rapid meter charging at the nose; flashes when full: release!
      const k = this.charge / RAPID_CHARGE, nose = x + (this.ship.id === "de" ? 26 : 18), full = rapidReady(this.charge);
      c.save(); c.globalAlpha = full ? (Math.floor(this.time / 3) % 2 ? 0.95 : 0.5) : 0.35 + k * 0.4;
      c.fillStyle = full ? "#e8fbff" : "#6fd6ff"; c.beginPath(); c.arc(nose, y, 1.5 + k * 3, 0, Math.PI * 2); c.fill(); c.restore();
    }
    if (this.rapidT > 0 && Math.floor(this.time / 6) % 2 === 0) this.text(c, "RAPID", x, y - 15, 6, "#9fe8ff", "center");
  }

  /** v3.1 forward turrets: gun pods bolted above and below the hull with barrels pointing forward. */
  drawTurrets(c: CanvasRenderingContext2D, jx = 0, jy = 0) {
    const max = this.turretLevel >= TURRET_MAX_LEVEL, big = this.weapon === "cannon";
    for (const slot of ["top", "bottom"] as const) {
      if (slot === "top" ? !this.turretTop : !this.turretBottom) continue;
      const o = this.turretPos(slot), x = Math.round(o.x) + jx, y = Math.round(o.y) + jy, d = slot === "top" ? -1 : 1;
      c.fillStyle = "#11151d"; c.fillRect(x - 4, y - 2.5, 8, 5); c.fillRect(x - 1, y - d * 3.5, 3, 2); // pod and pylon to the hull
      c.fillStyle = "#526674"; c.fillRect(x - 3, y - 1.5, 6, 3); c.fillStyle = "#bdd2d8"; c.fillRect(x - 2, y - 1.5, 3, 1);
      c.fillStyle = "#303c48"; c.fillRect(x + 3, y - (big ? 1.5 : 1), big ? 8 : 7, big ? 3 : 2); // barrel
      if (max) { c.fillStyle = Math.floor(this.time / 4) % 2 ? "#ffb347" : "#ff7a1a"; c.fillRect(x + 8, y - 0.5, 2, 1); } // hot barrel tip at max level
      if (this.tflash > 0) { c.fillStyle = Math.floor(this.time) % 2 ? "#fff6b0" : "#ffc44e"; c.fillRect(x + 10, y - 1.5, 3, 3); }
    }
  }
  /** Rapid Fire Mode: blue-white afterburner glow behind the craft and glowing muzzles in front. */
  drawRapidGlow(c: CanvasRenderingContext2D, x: number, y: number, part: "engine" | "weapon") {
    const z = this.ship.id === "de", f = Math.floor(this.time / 2) % 2, fade = Math.min(1, this.rapidT / 30);
    c.save(); c.globalAlpha = fade;
    if (part === "engine") {
      const ex = x - (z ? 30 : 16);
      c.globalAlpha = 0.35 * fade; c.fillStyle = "#6fd6ff"; c.beginPath(); c.ellipse(ex, y, 14, 7, 0, 0, Math.PI * 2); c.fill();
      c.globalAlpha = fade; c.fillStyle = "#bff2ff"; c.fillRect(ex - 8 - f * 3, y - 1.5, 10 + f * 3, 3); c.fillStyle = "#ffffff"; c.fillRect(ex - 2, y - 1, 5, 2);
    } else {
      const muzzles = [{ x: x + (z ? 24 : 16), y: y + (z ? 3 : 0) }];
      if (this.turretTop) { const o = this.turretPos("top"); muzzles.push({ x: o.x + 11, y: o.y }); }
      if (this.turretBottom) { const o = this.turretPos("bottom"); muzzles.push({ x: o.x + 11, y: o.y }); }
      for (const m of muzzles) { c.globalAlpha = 0.4 * fade; c.fillStyle = "#9fe8ff"; c.beginPath(); c.arc(m.x, m.y, 4 + f, 0, Math.PI * 2); c.fill(); c.globalAlpha = fade; c.fillStyle = "#ffffff"; c.fillRect(m.x - 1, m.y - 1, 2, 2); }
    }
    c.restore();
  }
  /** Energy shield bubble: bright at full strength, cracked at 2, flickering and badly cracked at 1. */
  drawShield(c: CanvasRenderingContext2D, x: number, y: number) {
    const z = this.ship.id === "de", rx = z ? 34 : 22, ry = z ? 20 : 14, st = this.shield;
    if (st === 1 && Math.floor(this.time / 3) % 3 === 0) return; // failing: flickers
    const col = st >= 3 ? "#7fe0ff" : st === 2 ? "#b8f0a0" : "#ff9a6a";
    c.save();
    c.globalAlpha = this.shieldFlash > 0 ? 0.45 : 0.14; c.fillStyle = this.shieldFlash > 0 ? "#ffffff" : col; c.beginPath(); c.ellipse(x + 2, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 0.85; c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.ellipse(x + 2, y, rx, ry, 0, 0, Math.PI * 2); c.stroke();
    c.globalAlpha = 0.5; c.beginPath(); c.ellipse(x + 2, y, rx - 3, ry - 3, 0, -1.2 + this.time * 0.05, 0.4 + this.time * 0.05); c.stroke();
    if (st <= 2) { // cracks
      c.globalAlpha = 0.9; c.strokeStyle = "#ffffff";
      const cracks = st === 2 ? 2 : 5;
      for (let i = 0; i < cracks; i++) { const a = i * 2.1 + 0.6, cx = x + 2 + Math.cos(a) * rx, cy = y + Math.sin(a) * ry; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx - Math.cos(a) * 5 + 2, cy - Math.sin(a) * 4); c.lineTo(cx - Math.cos(a) * 8, cy - Math.sin(a) * 6 + 1); c.stroke(); }
    }
    c.restore();
  }
  /** Critical damage look: scorched plates, a gash with open flame and arcing wires. */
  drawDamage(c: CanvasRenderingContext2D, x: number, y: number) {
    const z = this.ship.id === "de", s = z ? 1.6 : 1, f = Math.floor(this.time / 2) % 3;
    for (const [dx, dy, w] of [[-8, -1, 5], [3, 1, 4], [-2, -3, 3]] as const) { c.fillStyle = "rgba(14,10,10,0.85)"; c.fillRect(x + dx * s, y + dy * s, w * s, 2); }
    c.fillStyle = "#1a0f0c"; c.fillRect(x - 6 * s, y - 1, 3 * s, 3);
    c.fillStyle = FIRE[2 + f] ?? "#ff862a"; c.fillRect(x - 6 * s, y - 3 - f, 2.5 * s, 3 + f);
    c.fillStyle = "#fffce9"; c.fillRect(x - 5.5 * s, y - 1, 1, 1);
    if (Math.floor(this.time / 3) % 7 === 0) { c.strokeStyle = "#bfe8ff"; c.lineWidth = 0.6; c.beginPath(); c.moveTo(x + 2 * s, y - 1); c.lineTo(x + 4 * s, y - 4); c.lineTo(x + 5 * s, y - 2); c.stroke(); }
    if (Math.floor(this.time / 10) % 6 === 0) { c.save(); c.globalAlpha = 0.25; c.fillStyle = "#ff2a1a"; c.beginPath(); c.ellipse(x, y, 18 * s, 8 * s, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
  }
  /** The boss wreck: flashing in phase 1, splitting along a jagged seam in phase 2, blown apart and gone in phase 3. */
  drawDyingBoss(c: CanvasRenderingContext2D, e: Enemy) {
    const ph = this.bossPhase, k = 1 - this.phaseT / (PHASE_LENGTH[ph] ?? 1);
    let split = 0, alpha = 1;
    if (ph === "death2") split = Math.max(0, (k - 0.45) / 0.55) * 0.6;
    if (ph === "death3") { split = 0.6 + Math.min(1, k * 2.2) * 1.4; alpha = Math.max(0, 1 - k * 2.4); }
    if (alpha <= 0) return;
    const sep = split * split * 46, rot = split * 0.32;
    const x = Math.round(e.x + (Math.random() - 0.5) * 3), y = Math.round(e.y + (Math.random() - 0.5) * 2);
    const seam = (side: number) => {
      c.beginPath(); c.moveTo(x, y - 140);
      for (let i = 0; i <= 14; i++) c.lineTo(x + (i % 2 ? 7 : -6) + hash(i * 3.3) * 4, y - 100 + i * 15);
      c.lineTo(x, y + 140); c.lineTo(x + side * 300, y + 140); c.lineTo(x + side * 300, y - 140); c.closePath();
    };
    c.save(); c.globalAlpha = alpha;
    for (const side of [-1, 1]) {
      c.save(); seam(side); c.clip();
      c.translate(x + side * sep, y + sep * (side < 0 ? 0.8 : 0.5)); c.rotate(-side * rot); c.translate(-x, -y);
      this.drawBoss(c, e, x, y, false);
      c.restore();
    }
    const { hw, hh } = this.bossSize();
    if (split > 0) { // glowing interior along the crack
      c.globalAlpha = alpha * Math.min(1, split * 2) * (0.6 + Math.random() * 0.4);
      c.fillStyle = "#ffc44e"; c.fillRect(x - 3 - sep * 0.2, y - hh, 6 + sep * 0.4, hh * 2);
      c.fillStyle = "#fffce9"; c.fillRect(x - 1, y - hh * 0.7, 2, hh * 1.4);
    }
    if (Math.floor(this.time / 3) % 2 === 0) { c.globalAlpha = alpha * (ph === "death1" ? 0.35 : 0.18); c.fillStyle = "#fff"; c.beginPath(); c.ellipse(x, y, hw, hh, 0, 0, Math.PI * 2); c.fill(); }
    c.restore();
  }
  /** Flickering flames bolted to fixed hull spots, so a damaged boss visibly burns between particle puffs. */
  drawHullFires(c: CanvasRenderingContext2D, e: Enemy) {
    const n = this.fireCount(e);
    for (let i = 0; i < n; i++) {
      const q = this.hullPoint(e, i), f = Math.floor(this.time / 2 + i) % 3, big = n >= 10 ? 2.1 : n >= 6 ? 1.8 : 1.4;
      c.fillStyle = "#1a0f0c"; c.fillRect(q.x - 3 * big, q.y - 1, 6 * big, 3);
      c.fillStyle = FIRE[4] ?? "#e64221"; c.fillRect(q.x - 2.5 * big, q.y - (4 + f) * big, 5 * big, (4 + f) * big);
      c.fillStyle = FIRE[2 + (f % 2)] ?? "#ffc44e"; c.fillRect(q.x - 1.5 * big, q.y - (3 + f) * big, 3 * big, (3 + f) * big);
      c.fillStyle = FIRE[0] ?? "#fffce9"; c.fillRect(q.x - 0.5, q.y - 2, 1, 2);
    }
  }
  /** Critical health: lights black out, wiring arcs and the gauge reads SYSTEM FAILURE. */
  drawSystemFailure(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number) {
    const { hw, hh } = this.bossSize();
    if (Math.floor(this.time / 5) % 6 === 0) { c.save(); c.globalAlpha = 0.4; c.fillStyle = "#000"; c.beginPath(); c.ellipse(x, y, hw * 0.95, hh * 0.95, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
    for (let n = 0; n < 2; n++) {
      if (Math.random() > 0.45) continue;
      const q = this.hullPoint(e, 30 + Math.floor(Math.random() * 10));
      c.strokeStyle = Math.random() < 0.5 ? "#bfe8ff" : "#ffffff"; c.lineWidth = 0.8; c.beginPath(); c.moveTo(q.x, q.y);
      for (let i = 1; i <= 4; i++) c.lineTo(q.x + i * 3 * (Math.random() < 0.5 ? -1 : 1), q.y + (Math.random() - 0.5) * 8);
      c.stroke(); c.lineWidth = 1;
    }
  }

  // ---------------------------------------------------------------- v3.1 mission intros
  introStart(): Vec {
    const gy = groundY(this.stage), z = this.ship.id === "de";
    if (this.introStyle === "runway") return { x: 60, y: gy - (z ? 16 : 10) };
    if (this.introStyle === "carrier") return { x: 74, y: gy - 27 };
    if (this.introStyle === "hangar") return { x: -10, y: gy - 30 };
    return { x: -60, y: H / 2 - 10 };
  }
  updateIntro(dt: number) {
    const before = INTRO_LEN - this.introT; this.introT -= dt; this.time += dt; this.scroll += 1.1 * dt;
    const e = INTRO_LEN - this.introT, p = this.player, gy = groundY(this.stage), at = (f: number) => before < f && e >= f;
    const ease = (tx: number, ty: number, k: number) => { p.x += (tx - p.x) * Math.min(1, k * dt); p.y += (ty - p.y) * Math.min(1, k * dt); };
    if (e > 40 && e < 230 && Math.floor(e / 4) !== Math.floor(before / 4)) this.au.teletype();
    if (this.introStyle === "runway") {
      if (at(30)) this.au.engineRunUp();
      this.introRun += (e < 60 ? 0 : Math.min(5, (e - 60) * 0.035)) * dt;
      if (e < 230) { p.x = 60 + Math.max(0, e - 60) * 0.3; p.y = this.introStart().y; if (e > 110 && Math.random() < 0.6 * dt) this.parts.push({ x: p.x - 10, y: gy - 6, vx: -2.5, vy: -0.3, life: 16, max: 16, color: "#8a8478", size: 2 }); }
      else if (e < 360) { p.x += 0.2 * dt; p.y -= Math.min(1.5, (e - 230) * 0.022) * dt; }
      else ease(70, H / 2, 0.04);
    } else if (this.introStyle === "carrier") {
      this.introDrift += (e < 100 ? 0.15 : 0.9) * dt;
      if (e < 100) { p.x = 74 - this.introDrift; p.y = this.introStart().y; if (Math.random() < 0.4 * dt) this.parts.push({ x: 60 - this.introDrift + Math.random() * 60, y: gy - 22, vx: -0.3, vy: -0.6, life: 26, max: 26, color: "#e8eef2", size: 3 }); }
      if (at(100)) { this.au.catapult(); this.shake = 5; this.vel.x = 6.5; for (let i = 0; i < 12; i++) this.parts.push({ x: p.x - 6 - i * 4, y: gy - 22, vx: -1 - Math.random(), vy: -0.8 - Math.random(), life: 30, max: 30, color: "#f2f6f8", size: 3 }); }
      if (e >= 100 && e < 380) { this.vel.x *= Math.pow(0.965, dt); p.x += this.vel.x * dt; if (e > 125) p.y -= Math.min(1.1, (e - 125) * 0.02) * dt; else p.y += 0.12 * dt; }
      else if (e >= 380) ease(70, H / 2, 0.05);
    } else if (this.introStyle === "hangar") {
      if (at(10)) this.au.hangarHorn();
      if (e > 240) this.introDrift += 0.7 * dt;
      if (e < 300) p.x += 0.42 * dt;
      if (e > 220 && e < 380) p.y -= 0.35 * dt;
      if (e >= 380) ease(70, H / 2, 0.04);
    } else {
      if (at(20)) this.au.engineRunUp();
      if (e < 330) ease(95, H / 2 - 6, 0.025); else ease(70, H / 2, 0.04);
    }
    if (e > 470) ease(70, H / 2, 0.1);
    if (this.introT <= 0) { this.state = "play"; p.inv = 60; this.vel = { x: 0, y: 0 }; }
  }
  /** Launch scenery: runway, aircraft carrier, zeppelin hangar or the wingmen of a formation. */
  drawLaunch(c: CanvasRenderingContext2D, layer: "back" | "front") {
    const gy = groundY(this.stage), e = INTRO_LEN - this.introT, style = this.introStyle;
    if (style === "runway" && layer === "back") {
      const ox = Math.round(-this.introRun); if (ox + 940 < 0) return;
      c.fillStyle = "#3e444d"; c.fillRect(ox + 8, gy - 44, 96, 38); c.beginPath(); c.ellipse(ox + 56, gy - 44, 48, 14, 0, Math.PI, 0); c.fill(); // hangar
      c.fillStyle = "#2e2618"; c.fillRect(ox + 30, gy - 34, 52, 28); c.fillStyle = "#ffd28a"; for (let i = 0; i < 4; i++) c.fillRect(ox + 36 + i * 12, gy - 32, 4, 1);
      c.fillStyle = "#4a505a"; c.fillRect(ox + 150, gy - 52, 14, 46); c.fillStyle = "#5e6570"; c.fillRect(ox + 146, gy - 60, 22, 9); // control tower
      c.fillStyle = Math.floor(this.time / 20) % 2 ? "#ffe9a6" : "#c8a040"; c.fillRect(ox + 148, gy - 57, 18, 3);
      c.fillStyle = "#555"; c.fillRect(ox + 232, gy - 30, 1, 24); c.fillStyle = "#ff7a1a"; c.fillRect(ox + 233, gy - 30 + Math.sin(this.time * 0.2), 9, 3); // windsock
      c.fillStyle = "#3a3a40"; c.fillRect(ox - 40, gy - 6, 980, H - gy + 6); c.fillStyle = "#55555c"; c.fillRect(ox - 40, gy - 6, 980, 2);
      c.fillStyle = "#d8d0b0"; for (let x = ox; x < ox + 920; x += 28) c.fillRect(x, gy + 2, 14, 1.5);
      for (let x = ox; x < ox + 940; x += 36) { c.fillStyle = Math.floor(this.time / 8 + x / 36) % 2 ? "#ffd23f" : "#8a5a10"; c.fillRect(x, gy - 7, 2, 2); }
    }
    if (style === "carrier" && layer === "back") {
      const cx = Math.round(20 - this.introDrift), dy = gy - 20; if (cx + 320 < 0) return;
      c.fillStyle = "#4e5964"; c.beginPath(); c.moveTo(cx - 4, dy); c.lineTo(cx + 304, dy); c.lineTo(cx + 286, gy + 8); c.lineTo(cx + 16, gy + 8); c.closePath(); c.fill(); // hull
      c.fillRect(cx + 16, gy + 8, 270, H - gy);
      c.fillStyle = "#3a434c"; c.fillRect(cx + 10, dy + 6, 290, 2); c.fillStyle = "#ffe9a6"; for (let x = cx + 20; x < cx + 280; x += 14) c.fillRect(x, dy + 10, 2, 1.5); // portholes
      c.fillStyle = "#8a949c"; c.fillRect(cx - 4, dy - 4, 308, 4); c.fillStyle = "#e8ecee"; for (let x = cx + 10; x < cx + 290; x += 20) c.fillRect(x, dy - 2.5, 9, 1); // flight deck
      c.fillStyle = "#26292c"; c.fillRect(cx + 50, dy - 4.5, 95, 1.5); // catapult track
      c.fillStyle = "#6a747e"; c.fillRect(cx + 196, dy - 38, 28, 34); c.fillStyle = "#4e5964"; c.fillRect(cx + 200, dy - 52, 4, 14); c.fillRect(cx + 206, dy - 48, 12, 3); // island and mast
      c.fillStyle = "#ffe9a6"; for (let i = 0; i < 4; i++) c.fillRect(cx + 199 + i * 6, dy - 32, 3, 2);
      c.fillStyle = "#c02020"; c.fillRect(cx + 204, dy - 56, 6, 4); // flag
      c.fillStyle = "#5a636c"; for (let i = 0; i < 3; i++) { c.fillRect(cx + 234 + i * 20, dy - 8, 14, 3); c.fillRect(cx + 238 + i * 20, dy - 10, 4, 7); } // parked aircraft
      c.fillStyle = "rgba(240,248,255,0.8)"; c.fillRect(cx + 300, gy + 2, 12 + Math.sin(this.time * 0.3) * 3, 2); c.fillRect(cx + 290, gy + 6, 18, 1); // bow wave
    }
    if (style === "hangar") {
      const hx = Math.round(-20 - this.introDrift); if (hx + 260 < 0) return;
      if (layer === "back") {
        c.fillStyle = "#2e2618"; c.fillRect(hx, gy - 58, 170, 56); // lit interior
        c.fillStyle = "rgba(255,210,138,0.18)"; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(hx + 15 + i * 26, gy - 56); c.lineTo(hx + 5 + i * 26, gy - 4); c.lineTo(hx + 25 + i * 26, gy - 4); c.fill(); }
        c.fillStyle = "#ffd28a"; for (let i = 0; i < 6; i++) c.fillRect(hx + 12 + i * 26, gy - 56, 6, 1.5);
        c.fillStyle = "#3a3d44"; c.fillRect(hx, gy - 3, 260, 3);
        c.fillStyle = "#2c2f36"; c.fillRect(hx + 228, gy - 46, 4, 44); c.fillRect(hx + 222, gy - 48, 16, 4); // mooring mast
        for (let i = 0; i < 4; i++) { const fx = hx + 186 + i * 9; c.fillStyle = "#1a1a1a"; c.fillRect(fx, gy - 8, 2, 5); c.fillStyle = Math.floor(this.time / 10 + i) % 2 ? "#ffd23f" : "#ff7a1a"; c.fillRect(fx + 2, gy - 9, 1, 1); } // ground crew with lamps
      } else {
        c.fillStyle = "#4a505a"; c.fillRect(hx - 6, gy - 76, 182, 20); c.beginPath(); c.ellipse(hx + 85, gy - 76, 91, 18, 0, Math.PI, 0); c.fill(); // roof
        c.fillStyle = "#646b76"; for (let i = 0; i < 9; i++) c.fillRect(hx + i * 21, gy - 76, 2, 20); c.fillStyle = "#6e7580"; c.fillRect(hx - 6, gy - 58, 182, 2);
        c.fillStyle = "#3e444d"; c.fillRect(hx - 6, gy - 58, 8, 58); c.fillRect(hx + 168, gy - 58, 6, 8); // left wall and door header
        c.fillStyle = "#7a6038"; c.fillRect(hx + 174, gy - 58, 5, 56); c.fillStyle = "#5a4628"; for (let y = gy - 54; y < gy - 4; y += 8) c.fillRect(hx + 174, y, 5, 1); // door slid open
        if (e < 60) this.text(c, "LUFTSCHIFFHALLE", hx + 85, gy - 64, 6, "#c8a040", "center");
      }
    }
    if (style === "formation" && layer === "back") {
      const p = this.player;
      [-1, 1].forEach((side) => {
        let wx = p.x - 28, wy = p.y + side * 24;
        if (e > 330) { const k = e - 330; wx += k * k * 0.02; wy += side * k * 0.55; }
        if (wx > W + 40 || wy < -40 || wy > H + 40) return;
        c.save(); c.translate(Math.round(wx), Math.round(wy)); c.scale(0.8, 0.8); this.drawShip(c, this.ship.id, 0, 0, this.time + side * 7); c.restore();
      });
    }
  }
  /** Cinematic letterbox with the mission card typed out: mission, stage name, location, date. */
  drawIntroOverlay(c: CanvasRenderingContext2D, blink: boolean) {
    const e = INTRO_LEN - this.introT, st = STAGES[this.stage];
    const lines: [string, number, string][] = [[`MISSION ${this.stage + 1}`, 7, "#ffcf60"], [st?.name ?? "", 14, "#ffffff"], [st?.location ?? "", 7, "#c8c0b0"], [st?.sub ?? "", 7, "#9aaeb4"]];
    const alpha = e < 400 ? 1 : Math.max(0, 1 - (e - 400) / 40);
    if (alpha > 0) {
      let chars = Math.max(0, (e - 40) / 1.6), y = 46;
      const px = W - 244; // mission card sits top right, clear of the launch scene at the bottom left
      c.save(); c.globalAlpha = alpha * 0.55; c.fillStyle = "#000"; c.fillRect(px - 10, 32, 254, 74); c.globalAlpha = alpha;
      c.fillStyle = "#c8a040"; c.fillRect(px - 6, 36, 2, 66);
      for (const [text, size, color] of lines) {
        const shown = text.slice(0, Math.floor(chars)); chars -= text.length;
        if (shown) this.text(c, shown + (shown.length < text.length && blink ? "_" : ""), px + 2, y + size * 0.5, size, color);
        y += size + 7;
      }
      c.restore();
    }
    if (e > 440 && blink) this.text(c, "GET READY!", W / 2, H / 2 - 30, 12, "#ffe66d", "center");
    const bars = 24 * Math.max(0, Math.min(1, e / 30, this.introT / 40));
    c.fillStyle = "#000"; c.fillRect(0, 0, W, bars); c.fillRect(0, H - bars, W, bars);
    if (bars > 20 && e > 60 && e < 430) this.text(c, "FIRE: SKIP", W - 10, H - 9, 6, "#6a6460", "right");
  }

  // ---------------------------------------------------------------- v3.1 attacks from behind
  updateRear(dt: number) {
    if (!wavesAllowed(this.bossPhase) || this.miniOn || this.stageClearing) { this.rearWarnT = 0; return; }
    if (this.rearWarnT > 0) { this.rearWarnT -= dt; if (this.rearWarnT <= 0) this.spawnRear(); return; }
    const next = rearAttackPoints(this.stage)[this.rearIdx];
    if (next !== undefined && this.scroll >= next) { this.rearIdx++; this.rearWarnT = REAR_WARNING; this.rearY = this.player.y; this.au.rearWarning(); }
  }
  spawnRear() {
    const gy = groundY(this.stage), n = 3 + (this.stage >= 3 ? 1 : 0) + (this.diff.name === "HARD" ? 1 : 0), mid = (n - 1) / 2;
    for (let i = 0; i < n; i++) {
      this.mk("interceptor", -20 - Math.abs(i - mid) * 14, Math.max(30, Math.min(gy - 20, this.rearY + (i - mid) * 20)), 3, 7, 300, i === n - 1);
      const e = this.enemies[this.enemies.length - 1];
      if (e) { e.rear = true; e.special = this.stage >= 3 && i === Math.floor(mid) ? 1 : 0; e.fire = 40 + i * 14; } // later stages: an experimental jet leads
    }
  }
  drawRearWarning(c: CanvasRenderingContext2D) {
    if (this.rearWarnT <= 0 || this.state !== "play") return;
    const on = Math.floor(this.time / 6) % 2 === 0, y = Math.max(40, Math.min(H - 50, this.rearY));
    if (!on) return;
    c.fillStyle = "#ff3030";
    for (let i = 0; i < 3; i++) { const x = 6 + i * 9; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 6, y); c.lineTo(x, y + 6); c.closePath(); c.fill(); }
    this.text(c, "BEHIND YOU!", 6, y - 10, 7, "#ff5a3d");
  }
  /** Rapid fire meter: fills while fire is held, flashes READY when full, shows time left while active. */
  drawRapidGauge(c: CanvasRenderingContext2D, blink: boolean) {
    const x = W - 92, y = H - 31, w = 80, active = this.rapidT > 0, full = rapidReady(this.charge);
    this.text(c, active ? "RAPID!" : "RAPID", x - 6, y + 5, 6, active ? (blink ? "#ffffff" : "#9fe8ff") : full ? "#e8fbff" : "#7aa8b8", "right");
    c.fillStyle = "#0a1014"; c.fillRect(x - 1, y - 1, w + 2, 6);
    const k = active ? this.rapidT / RAPID_TIME : this.charge / RAPID_CHARGE;
    c.fillStyle = active ? (blink ? "#e8fbff" : "#6fd6ff") : full ? (blink ? "#e8fbff" : "#9fe8ff") : "#3a8cb0"; c.fillRect(x, y, w * k, 4);
  }

  drawEnemy(c: CanvasRenderingContext2D, e: Enemy) {
    const x = Math.round(e.x), y = Math.round(e.y), dmg = e.hp < e.maxHp && Math.floor(this.time / 3) % 2 === 0;
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    if (e.kind === "plane" || e.kind === "interceptor" || e.kind === "stuka" || e.kind === "gunship" || e.kind === "bomber" || e.kind === "zeppelin") {
      c.save();
      if (e.kind === "interceptor" && e.rear) { c.translate(x, y); c.rotate(0.1); c.scale(-0.82, 0.82); drawCraft(c, e.special ? "us" : "uk", 0, 0, e.t, true, false); }
      else if (e.kind === "interceptor") { c.translate(x, y); c.rotate(-0.12); c.scale(0.82, 0.82); drawCraft(c, "uk", 0, 0, e.t, true, false); }
      else if (e.kind === "stuka") { c.translate(x, y); c.rotate(0.18); drawCraft(c, "us", 0, 0, e.t, true, false); c.fillStyle = "#252b2e"; c.fillRect(-8, 5, 5, 5); c.fillRect(4, 5, 5, 5); }
      else if (e.kind === "gunship") { c.translate(x, y); c.scale(1.25, 1.25); drawCraft(c, "us", 0, 0, e.t, true, true); }
      else drawCraft(c, e.kind === "zeppelin" ? "de" : "us", x, y, e.t, true, e.kind !== "plane");
      c.restore();
      this.damageDetail(c, e, x, y);
      if (!["plane", "interceptor", "stuka"].includes(e.kind)) this.hpBar(c, e, x - 24, y - 24, 48);
      return;
    }
    if (e.kind === "miniboss") {
      c.save(); c.translate(x, y); c.scale(1.5, 1.5); drawCraft(c, this.stage === 1 || this.stage >= 3 ? "de" : "us", 0, 0, e.t, true, true); c.restore();
      this.damageDetail(c, e, x, y); c.fillStyle = "#271d28"; c.fillRect(150, 24, 180, 5); c.fillStyle = "#6de0d6"; c.fillRect(150, 24, 180 * Math.max(0, e.hp / e.maxHp), 5);
      this.text(c, "MID-STAGE ACE", W / 2, 38, 6, "#8aefeb", "center"); return;
    }
    if (e.kind === "tank") {
      R(-16, 2, 32, 10, "#18232b"); R(-13, 0, 26, 8, "#708267"); R(-7, -7, 15, 8, "#99a080"); R(-17, -5, 13, 2, "#c6c8ac");
      for (let i = -11; i <= 11; i += 6) R(i, 7, 4, 3, "#acb4ae"); return;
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

  drawBoss(c: CanvasRenderingContext2D, e: Enemy, x: number, y: number, hud = true) {
    const R = (cx: number, cy: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x + cx, y + cy, w, h); };
    const core = e.hp < e.maxHp / 2 && Math.floor(this.time / 6) % 2 ? "#ff3d3d" : "#ffb347";
    const pf = Math.floor(this.time / 2) % 2;
    if (this.stage === 0 || this.stage >= 3) { // armoured zeppelins
      const big = this.stage === 5 ? 1.5 : this.stage === 4 ? 1.4 : this.stage === 3 ? 1.25 : 1;
      c.fillStyle = "#18181c"; c.beginPath(); c.ellipse(x, y, 80 * big, 28 * big, 0, 0, 7); c.fill();
      c.fillStyle = this.stage === 3 ? "#4a4448" : "#5a5a64"; c.beginPath(); c.ellipse(x, y - 4, 78 * big, 23 * big, 0, 0, 7); c.fill();
      c.fillStyle = "#8a8a94"; c.fillRect(x - 66 * big, y - 22 * big, 130 * big, 4);
      c.fillStyle = "#3a3a44"; for (let k = -66; k < 70; k += 12) c.fillRect(x + k * big, y - 26 * big, 2, 48 * big);
      c.fillStyle = "#8a1010"; c.fillRect(x - 70 * big, y + 2, 140 * big, 5);
      R(54 * big, -34 * big, 26, 10, "#3a3a44"); R(54 * big, 24 * big, 26, 10, "#3a3a44"); R(70 * big, -40 * big, 6, 80 * big, "#2a2a34");
      this.cross(c, x + 72 * big, y - 34 * big, 6);
      R(-40, 22 * big, 70, 16, "#2a1e18"); R(-38, 23 * big, 66, 3, "#c8a040"); for (let k = -36; k < 26; k += 10) R(k, 28 * big, 5, 4, "#ffcf60");
      R(-30, 38 * big, 8, 6, "#404040"); R(10, 38 * big, 8, 6, "#404040");
      if (this.stage === 3 || this.stage === 4) { this.banner(c, x - 20, y - 18, 16, 30); this.banner(c, x + 14, y - 18, 16, 30); for (let k = -50; k < 40; k += 18) R(k, -32, 4, 8, "#2a2a2a"); }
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
    if (this.stage === 0 || this.stage >= 3) {
      const big = this.stage === 5 ? 1.5 : this.stage === 4 ? 1.4 : this.stage === 3 ? 1.25 : 1;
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
    this.drawHullFires(c, e);
    if (!hud) return;
    const lvl = bossDamageLevel(e.hp, e.maxHp);
    if (lvl >= 4) this.drawSystemFailure(c, e, x, y);
    // boss hp bar with name
    const alarm = lvl >= 4 && Math.floor(this.time / 6) % 2 === 0;
    c.fillStyle = "#200"; c.fillRect(W / 2 - 90, 24, 180, 5); c.fillStyle = alarm ? "#ffffff" : "#ff3d3d"; c.fillRect(W / 2 - 90, 24, 180 * Math.max(0, e.hp / e.maxHp), 5);
    this.text(c, lvl >= 4 && Math.floor(this.time / 10) % 2 === 0 ? "SYSTEM FAILURE" : STAGES[this.stage]?.boss ?? "", W / 2, 38, 6, lvl >= 4 ? "#ff5a3d" : "#ffcf60", "center");
    if ((e.telegraph ?? 0) > 0 && Math.floor(this.time / 5) % 2 === 0) this.text(c, `INCOMING: ${BOSS_SPECIALS[this.stage] ?? "SPECIAL"}`, W / 2, 51, 6, "#fff2a8", "center");
  }

  /** Cannon heat gauge: green to amber to red, flashing warning past 10s, blue COOLING bar while offline. */
  drawHeat(c: CanvasRenderingContext2D, blink: boolean) {
    const x = W - 92, y = H - 23, w = 80, st = heatState(this.heat, this.overheatT);
    this.text(c, st === "overheated" ? "COOL" : "HEAT", x - 6, y + 5, 6, st === "overheated" ? "#9ed8ff" : st === "warning" ? (blink ? "#ff3d3d" : "#ffd23f") : "#c8c0b0", "right");
    c.fillStyle = "#120c0a"; c.fillRect(x - 1, y - 1, w + 2, 7);
    if (st === "overheated") {
      const k = this.overheatT / OVERHEAT_COOLDOWN;
      c.fillStyle = "#1c3a52"; c.fillRect(x, y, w, 5); c.fillStyle = Math.floor(this.time / 4) % 2 ? "#7fc8ff" : "#bfe6ff"; c.fillRect(x, y, w * k, 5);
      this.text(c, "OVERHEAT  COOLING", W / 2, H - 30, 7, blink ? "#9ed8ff" : "#ffffff", "center");
    } else {
      const k = this.heat / HEAT_MAX;
      c.fillStyle = k < 0.55 ? "#50c050" : k < HEAT_WARN / HEAT_MAX ? "#e8b030" : (blink ? "#ff3d3d" : "#ff8a2a"); c.fillRect(x, y, w * k, 5);
      c.fillStyle = "#fff4cb"; c.fillRect(x + w * (HEAT_WARN / HEAT_MAX), y - 1, 1, 7);
      if (st === "warning") { this.text(c, "WARNING  GUN OVERHEATING", W / 2, H - 30, 7, blink ? "#ff3d3d" : "#ffd23f", "center"); c.strokeStyle = blink ? "#ff3d3d" : "#ffd23f"; c.strokeRect(x - 1.5, y - 1.5, w + 3, 8); }
    }
  }
  /** Mini-boss/boss WARNING, ENEMY DOWN and STAGE CLEAR presentation layers. */
  drawBossBanners(c: CanvasRenderingContext2D) {
    if (this.state !== "play" && this.state !== "pause") return;
    const ph = this.bossPhase, t = this.time, boss = STAGES[this.stage]?.boss ?? "";
    const hazard = (y: number, h: number) => { c.save(); c.beginPath(); c.rect(0, y, W, h); c.clip(); c.fillStyle = "#1a0000"; c.fillRect(0, y, W, h); c.fillStyle = "#c01818"; for (let i = -2; i < W / 12 + 2; i++) { const xx = i * 12 + (t * 1.2) % 12; c.beginPath(); c.moveTo(xx, y + h); c.lineTo(xx + 6, y); c.lineTo(xx + 12, y); c.lineTo(xx + 6, y + h); c.fill(); } c.restore(); };
    if (ph === "warning" || this.miniWarnT > 0) {
      const big = ph === "warning", cy = H / 2 - 14, on = Math.floor(t / 10) % 2 === 0;
      c.fillStyle = "rgba(60,0,0,0.55)"; c.fillRect(0, cy - 30, W, 52);
      hazard(cy - 34, 6); hazard(cy + 22, 6);
      if (on) this.text(c, "WARNING", W / 2, cy, big ? 22 : 16, "#ff3030", "center");
      this.text(c, big ? `${boss} APPROACHING` : "HEAVY ESCORT INBOUND", W / 2, cy + 15, 7, "#ffcf60", "center");
      if (big) { c.save(); c.globalAlpha = 0.12 + Math.sin(t * 0.2) * 0.08; c.fillStyle = "#ff0000"; c.fillRect(0, 17, W, H - 30); c.restore(); }
    }
    if (ph === "victory") {
      const k = Math.min(1, ((PHASE_LENGTH.victory ?? 330) - this.phaseT) / 20), cy = H / 2 - 16;
      c.fillStyle = "rgba(0,0,0,0.55)"; c.fillRect(0, cy - 24 * k, W, 48 * k);
      c.fillStyle = "#c8a040"; c.fillRect(W / 2 - 150 * k, cy - 24 * k, 300 * k, 1); c.fillRect(W / 2 - 150 * k, cy + 24 * k - 1, 300 * k, 1);
      if (k >= 1) {
        this.text(c, "ENEMY DOWN", W / 2, cy, 18, Math.floor(t / 8) % 2 ? "#ffe66d" : "#fff4cb", "center");
        this.text(c, `${boss} DESTROYED   BONUS ${this.bossBonus}`, W / 2, cy + 15, 6, "#c8c0b0", "center");
      }
    }
    if (ph === "clear") {
      const enter = Math.min(1, (270 - this.phaseT) / 24), cy = H / 2 - 8, off = (1 - enter) * W;
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(0, cy - 34, W, 62);
      c.fillStyle = "#8a1010"; c.fillRect(0, cy - 34, W, 2); c.fillRect(0, cy + 26, W, 2);
      this.text(c, `STAGE ${this.stage + 1}`, W / 2 - off, cy - 20, 9, "#c8c0b0", "center");
      this.text(c, "CLEAR", W / 2 + off, cy + 10, 24, Math.floor(t / 6) % 2 ? "#ffcf60" : "#fff4cb", "center");
      if (enter >= 1) this.text(c, `${STAGES[this.stage]?.name ?? ""}   SCORE ${String(this.score).padStart(8, "0")}`, W / 2, cy + 22, 6, "#9aaeb4", "center");
      for (let i = 0; i < 10; i++) { // celebration sparkles
        const sx = (hash(i * 7.7 + Math.floor(t / 20)) * W), sy = cy - 30 + hash(i * 3.1 + Math.floor(t / 20)) * 56, f = (t + i * 4) % 20;
        if (f < 10) { c.fillStyle = f < 5 ? "#fffce9" : "#ffc44e"; c.fillRect(sx - f / 3, sy, 1 + f / 1.5, 1); c.fillRect(sx, sy - f / 3, 1, 1 + f / 1.5); }
      }
    }
  }

  text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size = 8, color = "#fff", align: CanvasTextAlign = "left") {
    c.font = `${size}px "Press Start 2P", monospace`; c.textAlign = align;
    c.fillStyle = "#000"; c.fillText(s, x + 1, y + 1); c.fillStyle = color; c.fillText(s, x, y);
  }

  // 13-second opening: each nation's craft flies in, flashes, shows its name and leaves; any button skips
  drawOpening(c: CanvasRenderingContext2D) {
    const t = this.openT, seg = 220;
    c.fillStyle = "rgba(0,0,0,0.45)"; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 3; i++) {
      const a = Math.sin(this.time * 0.02 + i * 2.1) * 0.5;
      c.save(); c.translate(80 + i * 160, H); c.rotate(a + Math.PI);
      c.fillStyle = "rgba(255,240,190,0.07)"; c.beginPath(); c.moveTo(0, 0); c.lineTo(-18, 260); c.lineTo(18, 260); c.closePath(); c.fill(); c.restore();
    }
    const i = Math.floor(t / seg);
    const s = SHIPS[i];
    if (s) {
      const lt = t - i * seg;
      const x = lt < 70 ? -60 + (W / 2 + 60) * (1 - Math.pow(1 - lt / 70, 3)) : lt < 170 ? W / 2 : W / 2 + Math.pow((lt - 170) / 50, 2) * (W / 2 + 80);
      const y = H / 2 - 10 + Math.sin(lt * 0.06) * 4;
      const blink = lt > 70 && lt < 110 && Math.floor(lt / 4) % 2 === 0;
      if (lt > 70 && lt < 74) { c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(0, 0, W, H); }
      c.save(); c.translate(Math.round(x), Math.round(y)); c.scale(2, 2);
      if (!blink) this.drawShip(c, s.id, 0, 0, this.time);
      c.restore();
      if (blink) { c.fillStyle = "#fff"; c.globalAlpha = 0.8; c.beginPath(); c.arc(x, y, 26, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1; }
      if (lt > 75 && lt < 200) {
        this.text(c, s.name, W / 2, H / 2 + 46, 12, "#ffcf60", "center");
        this.text(c, s.nation, W / 2, H / 2 + 60, 7, "#c8c0b0", "center");
      }
    } else {
      const lt = t - 3 * seg, k = Math.min(1, lt / 25);
      c.save(); c.translate(W / 2, 90); c.scale(3 - 2 * k, 3 - 2 * k); c.translate(-W / 2, -90);
      c.globalAlpha = k; this.drawTitle(c, 74); c.restore(); c.globalAlpha = 1;
    }
    if (Math.floor(this.time / 30) % 2 === 0) this.text(c, "PRESS ANY BUTTON", W / 2, 258, 6, "#9aaeb4", "center");
  }

  drawTitle(c: CanvasRenderingContext2D, y: number) {
    this.text(c, "THE REIGN OF THE", W / 2, y, 10, "#c8c0b0", "center");
    this.text(c, "ZEPPELINES", W / 2 + 2, y + 32, 26, "#3a0808", "center");
    this.text(c, "ZEPPELINES", W / 2, y + 30, 26, "#c02020", "center");
    c.fillStyle = "#c8a040"; c.fillRect(W / 2 - 150, y + 38, 300, 2);
  }

  drawHud(c: CanvasRenderingContext2D) {
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    if (this.state === "settings") {
      c.fillStyle = "rgba(12,16,23,0.94)"; c.fillRect(85, 32, 310, 207);
      this.text(c, "OPTIONS", W / 2, 60, 14, "#ffcf60", "center");
      const channels = ["music", "effects", "voice"] as const;
      channels.forEach((channel, i) => {
        const yy = 92 + i * 34, selected = this.settingsSel === i;
        this.text(c, (selected ? "> " : "  ") + channel.toUpperCase(), 105, yy, 8, selected ? "#fff4cb" : "#9aaeb4");
        c.fillStyle = "#28343f"; c.fillRect(205, yy - 7, 110, 8);
        c.fillStyle = selected ? "#d8b755" : "#68ada8"; c.fillRect(205, yy - 7, 110 * this.au.levels[channel], 8);
        this.text(c, `${Math.round(this.au.levels[channel] * 100)}%`, 370, yy, 7, "#fff4cb", "right");
      });
      this.text(c, (this.settingsSel === 3 ? "> " : "") + "BACK", W / 2, 207, 9, "#ffcf60", "center");
      return;
    }
    if (this.state === "opening") { this.drawOpening(c); return; }
    if (this.state === "title") {
      c.fillStyle = "rgba(0,0,0,0.55)"; c.fillRect(70, 52, W - 140, 60);
      this.drawTitle(c, 74);
      this.text(c, EDITION, W / 2, 123, 6, Math.floor(this.time / 20) % 2 ? "#ffcf60" : "#fff4cb", "center");
      this.drawShip(c, "de", W / 2, 136, this.time);
      ["START", "STAGE SELECT", "OPTIONS"].forEach((label, i) => this.text(c, (this.titleSel === i ? "> " : "") + label, W / 2, 152 + i * 10, i === 0 ? 8 : 7, this.titleSel === i ? "#ffe66d" : "#9aaeb4", "center"));
      this.text(c, `v${GAME_VERSION} ${EDITION}`, W - 10, 258, 6, "#ffcf60", "right");
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(70, 180, W - 140, 64);
      this.text(c, "MOVE ARROWS/WASD   CANNON SPACE/Z  PAD A/RT", W / 2, 194, 6, "#c8c0b0", "center");
      this.text(c, "MISSILE V/B  PAD X/LT   POWER X  PAD B", W / 2, 208, 6, "#c8c0b0", "center");
      this.text(c, "SPECIAL C/RB   PAUSE P   OPTIONS O   MUTE M", W / 2, 222, 6, "#c8c0b0", "center");
      this.text(c, `HI ${String(this.hi).padStart(8, "0")}`, W / 2, 238, 7, "#ffcf60", "center");
      return;
    }
    if (this.state === "stages") {
      c.fillStyle = "rgba(0,0,0,0.7)"; c.fillRect(80, 20, W - 160, 230);
      this.text(c, "STAGE SELECT", W / 2, 42, 11, "#ffcf60", "center");
      STAGES.forEach((st, i) => {
        const yy = 64 + i * 28, sel = i === this.stageSel;
        if (sel) { c.fillStyle = "rgba(120,20,20,0.85)"; c.fillRect(96, yy - 13, W - 192, 28); }
        this.text(c, `${i + 1}  ${st.name}`, 108, yy, 8, sel ? (blink ? "#fff4cb" : "#ffcf60") : "#c8c0b0");
        this.text(c, st.sub, 128, yy + 10, 5, "#9aaeb4");
      });
      this.text(c, "FIRE SELECT   BACK X", W / 2, 240, 6, "#9aaeb4", "center");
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
    // missile rack: count plus a gauge that turns red when nearly empty
    const low = this.secondary <= 10;
    if (!this.missilesOn) this.text(c, "MISSILE --", 8, H - 17, 6, "#6a6460");
    else {
      this.text(c, `MISSILE ${String(this.secondary).padStart(2, "0")}`, 8, H - 17, 6, this.secondary === 0 ? "#ff3d3d" : low ? "#ffd23f" : "#8aefeb");
      c.fillStyle = "#120c0a"; c.fillRect(72, H - 22, 34, 5); c.fillStyle = low ? "#ff6a3d" : "#8aefeb"; c.fillRect(72, H - 22, 34 * (this.secondary / MISSILE_MAX), 5);
    }
    if (this.state !== "intro") { this.drawRapidGauge(c, blink); this.drawRearWarning(c); }
    if (this.state !== "intro") this.drawHeat(c, blink);
    if (this.critical() && Math.floor(performance.now() / 250) % 2 === 0) this.text(c, "! CRITICAL DAMAGE !", 8, H - 27, 6, "#ff3d3d");
    this.drawBossBanners(c);
    // Gradius power bar
    const bw = 54, bx = W / 2 - (bw * SLOTS.length) / 2, by = H - 12;
    SLOTS.forEach((s, i) => {
      const x = bx + i * bw, sel = i === this.cursor;
      const owned = (s === "SPEED" && this.speed >= 5) || (s === "MISSILE" && this.missilesOn && this.secondary >= MISSILE_MAX) || (s === "DOUBLE" && this.rateUp) || (s === "CANNON" && this.weapon === "cannon") || (s === "TURRET" && this.turretLevel >= TURRET_MAX_LEVEL) || (s === "SHIELD" && this.shield >= SHIELD_HITS);
      c.fillStyle = sel ? (blink ? "#c02020" : "#ff4a2a") : "#1a1410"; c.fillRect(x + 1, by, bw - 2, 10);
      c.strokeStyle = "#c8a040"; c.strokeRect(x + 1.5, by + 0.5, bw - 3, 9);
      if (!owned || sel) this.text(c, s, x + bw / 2, by + 8, 6, sel ? "#fff" : "#e0d0a0", "center");
    });
    if (this.state === "intro") this.drawIntroOverlay(c, blink);
    if (this.state === "pause") {
      c.fillStyle = "rgba(0,0,0,0.6)"; c.fillRect(W / 2 - 80, H / 2 - 34, 160, 76);
      this.text(c, "PAUSE", W / 2, H / 2 - 12, 16, "#fff", "center");
      ["RESUME", "OPTIONS", "RESTART GAME"].forEach((label, i) => this.text(c, (this.pauseSel === i ? "> " : "") + label, W / 2, H / 2 + 8 + i * 11, 8, this.pauseSel === i ? "#ffe66d" : "#9aaeb4", "center"));
    }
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
