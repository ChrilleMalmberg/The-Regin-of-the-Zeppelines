import { STAGE_LENGTH } from './config';

// Patch 2: one missile system replaces the laser, the auto-firing ground missiles and the 3-shot homing warhead.
export const MISSILE_MAX = 50; // rounds carried; refilled each stage and by missile pickups
export const MISSILE_SPEED = 5.6;
export const MISSILE_TURN = 0.2; // strong tracking (the old warhead turned at 0.09)
export const MINIBOSS_AT = STAGE_LENGTH / 2;
export const capsuleDrop = (marked: boolean, roll: number) => roll < (marked ? 0.26 : 0.013);

export const DIRECT_UPGRADES = ["speed", "missile", "double", "cannon", "turret", "shield"] as const;
export type DirectUpgrade = typeof DIRECT_UPGRADES[number];
export type DropKind = "capsule" | "blue" | DirectUpgrade | "life" | "random";
const DROP_TABLE: readonly [DropKind, number][] = [
  ["capsule", 0.42], ["blue", 0.04], ["speed", 0.06], ["missile", 0.14],
  ["double", 0.06], ["cannon", 0.06], ["turret", 0.06], ["shield", 0.05],
  ["life", 0.05], ["random", 0.06],
];
export function dropKind(roll: number): DropKind {
  let ceiling = 0;
  for (const [kind, weight] of DROP_TABLE) { ceiling += weight; if (roll < ceiling) return kind; }
  return "random";
}
export type Target = { x: number; y: number; hp: number; maxHp: number; r: number };
export function biggestTarget<T extends Target>(enemies: readonly T[], width = 480): T | undefined {
  return enemies.filter(e => e.hp > 0 && e.x >= 0 && e.x <= width && e.y >= 0 && e.y <= 270)
    .sort((a, b) => b.r - a.r || b.maxHp - a.maxHp)[0];
}
export function steerMissile(x: number, y: number, vx: number, vy: number, target: Target | undefined, dt: number, speed = 4.8, turn = 0.09) {
  if (!target) return { vx, vy };
  const a = Math.atan2(target.y - y, target.x - x), mix = Math.min(1, turn * dt);
  return { vx: vx + (Math.cos(a) * speed - vx) * mix, vy: vy + (Math.sin(a) * speed - vy) * mix };
}
export type Obstacle = { x: number; y: number; w: number; h: number; hp: number; maxHp: number; cover: boolean; kind?: 'wall' | 'mountain' | 'eiffel'; ceiling?: boolean };
export function stageObstacles(stage: number, distance: number): Obstacle[] {
  const index = Math.floor(distance / 550), ground = stage === 1 ? 240 : 246;
  const make = (y: number, w: number, h: number, hp: number, cover: boolean, kind: 'wall' | 'mountain' | 'eiffel', ceiling = false): Obstacle =>
    ({ x: 500, y, w, h, hp, maxHp: hp, cover, kind, ceiling });
  if (stage === 1 && index % 2 === 1) {
    const gapTop = index % 4 === 1 ? 82 : 110, gapBottom = gapTop + 100;
    return [make(22, 100, gapTop - 22, 240, false, 'mountain', true), make(gapBottom, 100, ground - gapBottom, 240, false, 'mountain')];
  }
  if (stage === 2 && index === 4) return [make(48, 94, 198, 160, false, 'eiffel')];
  const cover = index % 2 === 0, h = stage >= 3 ? (cover ? 74 : 100) : (cover ? 44 : 65);
  return [make(ground - h, stage >= 3 ? 64 : cover ? 46 : 30, h, cover ? 24 : 70, cover, 'wall')];
}
export function overlapsObstacle(x: number, y: number, r: number, o: Obstacle) {
  if (o.hp <= 0 || y + r <= o.y || y - r >= o.y + o.h) return false;
  const inset = o.kind === 'eiffel' ? o.w * 0.44 * (1 - Math.max(0, Math.min(1, (y + r - o.y) / o.h))) : 0;
  return x + r > o.x + inset && x - r < o.x + o.w - inset;
}
export const AUDIO_DEFAULTS = { music: 1, effects: 0.65, voice: 0.9 };
/** v3.1 impact sound class from enemy kind and size. */
export type ImpactSize = "small" | "medium" | "large" | "boss";
export function impactSize(kind: string, r: number): ImpactSize {
  if (kind === "boss" || kind === "miniboss") return "boss";
  return r >= 26 ? "large" : r >= 13 ? "medium" : "small";
}
