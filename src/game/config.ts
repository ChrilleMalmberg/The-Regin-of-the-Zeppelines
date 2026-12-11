// Game rules the player sees: ships, difficulties, stages. Pure data so it can be tested.
export const FPS = 60;
export const SPECIAL_FRAMES = 30 * FPS; // 30 second specials
export const NUKE_FRAMES = 5 * FPS; // each mini nuke clears the screen for 5 seconds
export const STAGE_LENGTH = 7500; // v1.6: 25% longer than the 6000-unit v1.3 flight before the boss
export const BOSS_SPECIALS = ["SKY BARRAGE", "FJORD BROADSIDE", "ACE SWARM", "V2 SALVO", "INFERNO STORM", "THUNDER BARRAGE"] as const;

export type ShipId = "uk" | "us" | "de";
export type Special = "cloak" | "fury" | "nuke";
export type Ship = {
  id: ShipId; nation: string; name: string; craft: string;
  hp: number; speed: number; dmg: number; rate: number; hitR: number;
  special: Special; specialName: string; specialDesc: string; charges: number;
  stats: [number, number, number]; // speed, power, armour (0-5) for the menu
};

export const UK: Ship = { id: "uk", nation: "BRITAIN", name: "HMS VICTORY", craft: "PROPELLER FIGHTER", hp: 3, speed: 2.1, dmg: 1, rate: 5, hitR: 4, special: "cloak", specialName: "PHANTOM", specialDesc: "30S INVINCIBLE", charges: 1, stats: [5, 2, 2] };
export const US: Ship = { id: "us", nation: "AMERICA", name: "USS ENTERPRISE", craft: "JET BOMBER", hp: 3, speed: 1.65, dmg: 1.6, rate: 6, hitR: 4, special: "fury", specialName: "SUPER WEAPON", specialDesc: "30S 2X FIRE + REAR", charges: 1, stats: [3, 3, 2] };
export const DE: Ship = { id: "de", nation: "GERMANY", name: "GRAF ZEPPELIN", craft: "WAR ZEPPELIN", hp: 5, speed: 1.2, dmg: 3, rate: 11, hitR: 7, special: "nuke", specialName: "MINI NUKES", specialDesc: "3X CLEAR SCREEN 5S", charges: 3, stats: [1, 5, 5] };
export const SHIPS: readonly Ship[] = [UK, US, DE];

export type Diff = { name: string; desc: string; bulletSpeed: number; fireDelay: number; enemyHp: number; lives: number; spawn: number };
export const EASY: Diff = { name: "EASY", desc: "FEW SLOW SHOTS  5 LIVES", bulletSpeed: 0.75, fireDelay: 1.8, enemyHp: 0.8, lives: 5, spawn: 1.25 };
export const MEDIUM: Diff = { name: "MEDIUM", desc: "BALANCED  3 LIVES", bulletSpeed: 1, fireDelay: 1.35, enemyHp: 1, lives: 3, spawn: 1 };
export const HARD: Diff = { name: "HARD", desc: "FAST SHOTS  TOUGH FOES", bulletSpeed: 1.25, fireDelay: 1, enemyHp: 1.3, lives: 3, spawn: 0.85 };
export const DIFFS: readonly Diff[] = [EASY, MEDIUM, HARD];
export const BOSS_HP = [480, 640, 760, 960, 1150, 1300] as const; // double the original hull strength
export const bossHealth = (stage: number, difficulty: Diff) => (BOSS_HP[stage] ?? 600) * difficulty.enemyHp;

export const STAGES = [
  { name: "LONDON BLITZ", sub: "SEPTEMBER 1940", boss: "BLITZ ZEPPELIN", location: "LONDON, ENGLAND" },
  { name: "NORWAY FJORDS", sub: "APRIL 1941", boss: "IRONCLAD CRUISER", location: "NARVIK, NORWAY" },
  { name: "PARIS OCCUPIED", sub: "JUNE 1943", boss: "AERIAL SUPER-FORTRESS", location: "PARIS, FRANCE" },
  { name: "FESTUNG BERLIN", sub: "APRIL 1945", boss: "IRON KAISER LEVIATHAN", location: "BERLIN, GERMANY" },
  { name: "WARSZAWA RESCUE", sub: "AUGUST 1944", boss: "STAHLADLER DREADNOUGHT", location: "WARSAW, POLAND" },
  { name: "HIROSHIMA BAY", sub: "AUGUST 1945  FINAL STAGE", boss: "RAIJIN SKY FORTRESS", location: "HIROSHIMA, JAPAN" },
] as const;

/** Enemy bullet speed in pixels per frame. Slow by design; scaled by difficulty. */
export const enemyShotSpeed = (stage: number, d: Diff) => (1.1 + stage * 0.12) * d.bulletSpeed;
/** Armour left after a hit: no damage while invincible or shielded. */
export const armourAfterHit = (hp: number, protectedNow: boolean) => (protectedNow ? hp : Math.max(0, hp - 1));
/** Music track per stage: stage songs 0-3, the title song is 4, Warsaw is 5, Hiroshima is 6 (a faster version of the title song). */
export const stageSong = (stage: number) => (stage === 5 ? 6 : stage >= 4 ? 5 : stage);

// ---------------------------------------------------------------- v3.0 Claude Edition
export const GAME_VERSION = "3.1";
export const EDITION = "CLAUDE EDITION";

/** Turrets replace the old trailing options: one on top firing up, one underneath firing down. */
export type TurretSlot = "top" | "bottom";
export const MAX_TURRETS = 2;
export const TURRET_DAMAGE_RATIO = 0.75;
/** A turret shell always does 75% of what one main cannon shell does, so turrets never outgun the cannon. */
export const turretDamage = (mainShotDamage: number) => mainShotDamage * TURRET_DAMAGE_RATIO;
/** Next turret to fit: top first, then bottom, then none (maximum two). */
export const nextTurret = (top: boolean, bottom: boolean): TurretSlot | null => (!top ? "top" : !bottom ? "bottom" : null);
/** v3.1 turret levels: 1 = top gun, 2 = top + bottom gun, 3 = all three guns at double rate (max). */
export const TURRET_MAX_LEVEL = 3;
export const turretLevelUp = (level: number) => Math.min(TURRET_MAX_LEVEL, level + 1);
/** Forward projectiles per trigger pull: main cannon plus one per fitted turret. */
export const forwardGuns = (level: number) => 1 + Math.min(MAX_TURRETS, Math.max(0, level));
/** Where each turret bolts onto each craft, relative to the craft centre (simulation pixels). */
export const TURRET_MOUNTS: Record<ShipId, Record<TurretSlot, { x: number; y: number }>> = {
  uk: { top: { x: -3, y: -4 }, bottom: { x: -3, y: 4 } },
  us: { top: { x: -4, y: -4 }, bottom: { x: -4, y: 5 } },
  de: { top: { x: -4, y: -8 }, bottom: { x: -15, y: 9 } },
};

/** Main cannon heat, counted in frames of continuous fire. */
// Patch 2 rebalance: overheating is a rare punishment for careless players, not a constant annoyance.
export const HEAT_WARN = 20 * FPS; // buzzer, clicking and HUD warning; the gun still works
export const HEAT_MAX = 24 * FPS; // four more seconds, then full overheat
export const OVERHEAT_COOLDOWN = 2 * FPS; // cannon offline
export const HEAT_DRAIN = 1.5; // heat lost per frame while the trigger is released
export type HeatState = "normal" | "warning" | "overheated";
export function heatState(heat: number, cooldown: number): HeatState {
  if (cooldown > 0) return "overheated";
  return heat >= HEAT_WARN ? "warning" : "normal";
}
/** Advance the cannon heat by one step. Returns the new heat, cooldown and whether it just overheated. */
export function stepHeat(heat: number, cooldown: number, firing: boolean, dt: number) {
  if (cooldown > 0) {
    const left = Math.max(0, cooldown - dt);
    return { heat: left > 0 ? heat : 0, cooldown: left, overheated: false, recovered: left === 0 };
  }
  const next = firing ? heat + dt : Math.max(0, heat - HEAT_DRAIN * dt);
  if (next >= HEAT_MAX) return { heat: HEAT_MAX, cooldown: OVERHEAT_COOLDOWN, overheated: true, recovered: false };
  return { heat: next, cooldown: 0, overheated: false, recovered: false };
}
/** Chance a shot jams with a click in the 20-24 second warning window (0 before, rising to 25%). */
export const JAM_MAX = 0.25;
export const jamChance = (heat: number) => (heat < HEAT_WARN ? 0 : Math.min(JAM_MAX, ((heat - HEAT_WARN) / (HEAT_MAX - HEAT_WARN)) * JAM_MAX));

/** Critical damage: the last armour bar. */
export const isCritical = (hp: number, alive = true) => alive && hp === 1;
/** The "Kurwa!" line plays once, on the hit that drops the craft into its final armour bar. */
export const shouldShoutCritical = (hpBefore: number, hpAfter: number, alreadyShouted: boolean) => !alreadyShouted && hpBefore > 1 && hpAfter === 1;

/** Boss encounter timeline, in frames. */
export const BOSS_CALM = 150; // waves stop, stage music fades, the player repositions
export const BOSS_WARNING = 210; // warning klaxon and banner
// Patch 2: the death runs in phases. Phase 1 is played in slow motion, so it lasts longer on screen than its frame count.
export const BOSS_DEATH_BLAST = 150; // phase 1: time slows, the first huge blast and secondary explosions
export const BOSS_DEATH_BURN = 330; // phase 2: fire spreads, debris breaks off, heavier booms, the hull splits
export const BOSS_DEATH_FINAL = 120; // phase 3: final catastrophic explosion
export const BOSS_AFTERMATH = 80; // phase 4: brief silence
export const BOSS_VICTORY = 330; // phase 5: "Enemy Down", victory melody, stage music returns
export const STAGE_CLEAR = 270; // jingle and CLEAR banner
export type BossPhase = "none" | "calm" | "warning" | "fight" | "death1" | "death2" | "death3" | "aftermath" | "victory" | "clear";
const NEXT_PHASE: Partial<Record<BossPhase, BossPhase>> = { calm: "warning", warning: "fight", death1: "death2", death2: "death3", death3: "aftermath", aftermath: "victory", victory: "clear" };
export const PHASE_LENGTH: Partial<Record<BossPhase, number>> = { calm: BOSS_CALM, warning: BOSS_WARNING, death1: BOSS_DEATH_BLAST, death2: BOSS_DEATH_BURN, death3: BOSS_DEATH_FINAL, aftermath: BOSS_AFTERMATH, victory: BOSS_VICTORY, clear: STAGE_CLEAR };
export const DEATH_PHASES: readonly BossPhase[] = ["death1", "death2", "death3"];
/** Game speed during the boss death: half speed as the first blast goes off, easing back to full by the end of phase 1. */
export function deathTimeScale(phase: BossPhase, phaseT: number) {
  if (phase !== "death1") return 1;
  const k = 1 - Math.max(0, Math.min(1, phaseT / BOSS_DEATH_BLAST));
  return 0.5 + 0.5 * k * k;
}
/** Visible boss damage: 0 intact, 1 at 75% (light smoke), 2 at 50% (heavy smoke, fire), 3 at 25% (fires, explosions, debris), 4 critical at 10%. */
export function bossDamageLevel(hp: number, maxHp: number) {
  const r = maxHp > 0 ? hp / maxHp : 0;
  return r <= 0.1 ? 4 : r <= 0.25 ? 3 : r <= 0.5 ? 2 : r <= 0.75 ? 1 : 0;
}
export const nextBossPhase = (phase: BossPhase): BossPhase | null => NEXT_PHASE[phase] ?? null;
/** Normal enemy waves only spawn while no boss sequence is running. */
export const wavesAllowed = (phase: BossPhase) => phase === "none";
/** Song index for the dedicated boss battle theme. */
export const BOSS_SONG = 7;

export type Weapon = "shot" | "cannon"; // v3.1: DOUBLE is a fire-rate upgrade, not a weapon
/** One main-cannon shell: damage and frames between shots (matches the engine's firing loop). */
export function mainShot(weapon: Weapon, shipDmg: number, shipRate: number) {
  if (weapon === "cannon") return { dmg: shipDmg * HEAVY_CANNON_DAMAGE, cooldown: shipRate * HEAVY_CANNON_RATE };
  return { dmg: shipDmg, cooldown: shipRate };
}
/** One turret shell: 75% of the main shell at the same cadence, so a turret is always the weaker gun. */
export function turretShot(weapon: Weapon, shipDmg: number, shipRate: number) {
  const main = mainShot(weapon, shipDmg, shipRate);
  return { dmg: turretDamage(main.dmg), cooldown: main.cooldown };
}

/** Patch 2 missiles: twice the damage of a standard cannon shell at half its fire rate. */
export const MISSILE_DAMAGE_RATIO = 2;
export const MISSILE_RATE_RATIO = 2;
export function missileShot(shipDmg: number, shipRate: number) {
  const cannon = mainShot("shot", shipDmg, shipRate);
  return { dmg: cannon.dmg * MISSILE_DAMAGE_RATIO, cooldown: cannon.cooldown * MISSILE_RATE_RATIO };
}

// ---------------------------------------------------------------- v3.1
/** Heavy cannon: 3x damage, slower fire, bigger shells. */
export const HEAVY_CANNON_DAMAGE = 3;
export const HEAVY_CANNON_RATE = 1.6;
/** DOUBLE: permanent main-gun fire-rate boost. */
export const DOUBLE_RATE = 1.5;
/** Rapid Fire Mode: hold fire to fill the meter, release a full meter for 3 s of double fire rate. */
export const RAPID_CHARGE = 2 * FPS;
export const RAPID_TIME = 3 * FPS;
export const MIN_COOLDOWN = 2;
export type FireMods = { rateUp: boolean; turretLevel: number; rapid: boolean; fury: boolean };
export function fireRateMultiplier(m: FireMods) {
  return (m.rateUp ? DOUBLE_RATE : 1) * (m.turretLevel >= TURRET_MAX_LEVEL ? 2 : 1) * (m.rapid ? 2 : 1) * (m.fury ? 2 : 1);
}
/** Frames between trigger shots for the main cannon and its turrets (they fire together). */
export function fireCooldown(weapon: Weapon, shipDmg: number, shipRate: number, m: FireMods) {
  return Math.max(MIN_COOLDOWN, mainShot(weapon, shipDmg, shipRate).cooldown / fireRateMultiplier(m));
}
/** Rapid fire activates only when a full meter is released. */
export const rapidReady = (meter: number) => meter >= RAPID_CHARGE;

/** Shield: absorbs the first and second hit, breaks on the third. */
export const SHIELD_HITS = 3;
export function shieldHit(strength: number) {
  const left = Math.max(0, strength - 1);
  return { strength: left, absorbed: strength > 0, broken: strength > 0 && left === 0 };
}

/** Camera shake strengths. */
export const SHAKE = { heavyHit: 3, mediumDeath: 6, largeDeath: 12, bossHit: 4, bossHeavyHit: 9, combo: 5 } as const;
/** Combo: kills within this many frames of each other chain; 3+ gives arcade feedback. */
export const COMBO_WINDOW = 45;
export const COMBO_MIN = 3;
export const comboBonus = (count: number) => (count >= COMBO_MIN ? count * 100 : 0);

/** Enemy groups that attack from behind, by scroll distance; varies per stage, never near the mid-boss. */
export function rearAttackPoints(stage: number) {
  const shift = (stage * 173) % 400;
  return [1500 + shift, 3000 + shift / 2, 5200 + shift, 6600 + shift / 3].filter(d => d < 7300);
}
export const REAR_WARNING = 90;

/** Mission intro length and launch style per stage and craft. */
export const INTRO_LEN = 540; // 9 s
export type LaunchStyle = "runway" | "carrier" | "hangar" | "formation";
/** Land stages launch from a runway (zeppelin: hangar), sea stages from a carrier, deep raids depart in formation. */
export function launchStyle(stage: number, ship: ShipId): LaunchStyle {
  if (stage === 3 || stage === 4) return "formation"; // Berlin and Warsaw: long-range formation departure
  if (ship === "de") return stage === 0 || stage === 2 ? "hangar" : "formation";
  return stage === 1 || stage === 5 ? "carrier" : "runway";
}
