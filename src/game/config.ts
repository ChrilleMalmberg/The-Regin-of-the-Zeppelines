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
