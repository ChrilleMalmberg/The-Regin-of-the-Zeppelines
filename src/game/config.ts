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
  { name: "LONDON BLITZ", sub: "SEPTEMBER 1940", boss: "BLITZ ZEPPELIN" },
  { name: "NORWAY FJORDS", sub: "APRIL 1941", boss: "IRONCLAD CRUISER" },
  { name: "PARIS OCCUPIED", sub: "JUNE 1943", boss: "AERIAL SUPER-FORTRESS" },
  { name: "FESTUNG BERLIN", sub: "APRIL 1945", boss: "IRON KAISER LEVIATHAN" },
  { name: "WARSZAWA RESCUE", sub: "AUGUST 1944", boss: "STAHLADLER DREADNOUGHT" },
  { name: "HIROSHIMA BAY", sub: "AUGUST 1945  FINAL STAGE", boss: "RAIJIN SKY FORTRESS" },
] as const;

/** Enemy bullet speed in pixels per frame. Slow by design; scaled by difficulty. */
export const enemyShotSpeed = (stage: number, d: Diff) => (1.1 + stage * 0.12) * d.bulletSpeed;
/** Armour left after a hit: no damage while invincible or shielded. */
export const armourAfterHit = (hp: number, protectedNow: boolean) => (protectedNow ? hp : Math.max(0, hp - 1));
/** Music track per stage: stage songs 0-3, the title song is 4, Warsaw is 5, Hiroshima is 6 (a faster version of the title song). */
export const stageSong = (stage: number) => (stage === 5 ? 6 : stage >= 4 ? 5 : stage);

// ---------------------------------------------------------------- v3.0 Claude Edition
export const GAME_VERSION = "3.0";
export const EDITION = "CLAUDE EDITION";

/** Turrets replace the old trailing options: one on top firing up, one underneath firing down. */
export type TurretSlot = "top" | "bottom";
export const MAX_TURRETS = 2;
export const TURRET_DAMAGE_RATIO = 0.75;
/** A turret shell always does 75% of what one main cannon shell does, so turrets never outgun the cannon. */
export const turretDamage = (mainShotDamage: number) => mainShotDamage * TURRET_DAMAGE_RATIO;
/** Next turret to fit: top first, then bottom, then none (maximum two). */
export const nextTurret = (top: boolean, bottom: boolean): TurretSlot | null => (!top ? "top" : !bottom ? "bottom" : null);
/** Where each turret bolts onto each craft, relative to the craft centre (simulation pixels). */
export const TURRET_MOUNTS: Record<ShipId, Record<TurretSlot, { x: number; y: number }>> = {
  uk: { top: { x: -3, y: -4 }, bottom: { x: -3, y: 4 } },
  us: { top: { x: -4, y: -4 }, bottom: { x: -4, y: 5 } },
  de: { top: { x: -4, y: -8 }, bottom: { x: -15, y: 9 } },
};

/** Main cannon heat, counted in frames of continuous fire. */
export const HEAT_WARN = 10 * FPS; // buzzer + HUD warning, gun still works
export const HEAT_MAX = 12 * FPS; // full overheat
export const OVERHEAT_COOLDOWN = 3 * FPS; // cannon offline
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
/** Chance a shot jams while the gun struggles between 10 and 12 seconds of fire (0 before, rising to 45%). */
export const jamChance = (heat: number) => (heat < HEAT_WARN ? 0 : Math.min(0.45, ((heat - HEAT_WARN) / (HEAT_MAX - HEAT_WARN)) * 0.45));

/** Critical damage: the last armour bar. */
export const isCritical = (hp: number, alive = true) => alive && hp === 1;
/** The "Kurwa!" line plays once, on the hit that drops the craft into its final armour bar. */
export const shouldShoutCritical = (hpBefore: number, hpAfter: number, alreadyShouted: boolean) => !alreadyShouted && hpBefore > 1 && hpAfter === 1;

/** Boss encounter timeline, in frames. */
export const BOSS_CALM = 150; // waves stop, stage music fades, the player repositions
export const BOSS_WARNING = 210; // warning klaxon and banner
export const BOSS_DEATH = 270; // chain explosions, the boss breaks apart
export const BOSS_AFTERMATH = 60; // brief silent pause
export const BOSS_VICTORY = 210; // "Enemy Down", stage music returns
export const STAGE_CLEAR = 270; // jingle and CLEAR banner
export type BossPhase = "none" | "calm" | "warning" | "fight" | "dying" | "aftermath" | "victory" | "clear";
const NEXT_PHASE: Partial<Record<BossPhase, BossPhase>> = { calm: "warning", warning: "fight", dying: "aftermath", aftermath: "victory", victory: "clear" };
export const PHASE_LENGTH: Partial<Record<BossPhase, number>> = { calm: BOSS_CALM, warning: BOSS_WARNING, dying: BOSS_DEATH, aftermath: BOSS_AFTERMATH, victory: BOSS_VICTORY, clear: STAGE_CLEAR };
export const nextBossPhase = (phase: BossPhase): BossPhase | null => NEXT_PHASE[phase] ?? null;
/** Normal enemy waves only spawn while no boss sequence is running. */
export const wavesAllowed = (phase: BossPhase) => phase === "none";
/** Song index for the dedicated boss battle theme. */
export const BOSS_SONG = 7;

export type Weapon = "shot" | "double" | "laser" | "cannon";
/** One main-cannon shell: damage and frames between shots (matches the engine's firing loop). */
export function mainShot(weapon: Weapon, shipDmg: number, shipRate: number) {
  if (weapon === "cannon") return { dmg: shipDmg * 2.4, cooldown: shipRate * 1.3 };
  if (weapon === "laser") return { dmg: shipDmg * 0.45, cooldown: shipRate * 0.4 };
  return { dmg: shipDmg, cooldown: shipRate };
}
/** One turret shell: 75% of the main shell at the same cadence, so a turret is always the weaker gun. */
export function turretShot(weapon: Weapon, shipDmg: number, shipRate: number) {
  const main = mainShot(weapon, shipDmg, shipRate);
  return { dmg: turretDamage(main.dmg), cooldown: main.cooldown };
}
