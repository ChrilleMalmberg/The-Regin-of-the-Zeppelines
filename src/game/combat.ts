import { STAGE_LENGTH } from './config';

export const SECONDARY_AMMO = 3;
export const HOMING_DAMAGE = 80;
export const MINIBOSS_AT = STAGE_LENGTH / 2;
export const capsuleDrop = (marked: boolean, roll: number) => roll < (marked ? 0.2 : 0.01);
export type Target = { x: number; y: number; hp: number; maxHp: number; r: number };
export function biggestTarget<T extends Target>(enemies: readonly T[], width = 480): T | undefined {
  return enemies.filter(e => e.hp > 0 && e.x >= 0 && e.x <= width && e.y >= 0 && e.y <= 270)
    .sort((a, b) => b.r - a.r || b.maxHp - a.maxHp)[0];
}
export function steerMissile(x: number, y: number, vx: number, vy: number, target: Target | undefined, dt: number) {
  if (!target) return { vx, vy };
  const a = Math.atan2(target.y - y, target.x - x), mix = Math.min(1, 0.09 * dt);
  return { vx: vx + (Math.cos(a) * 4.8 - vx) * mix, vy: vy + (Math.sin(a) * 4.8 - vy) * mix };
}
export type Obstacle = { x: number; y: number; w: number; h: number; hp: number; maxHp: number; cover: boolean };
export const overlapsObstacle = (x: number, y: number, r: number, o: Obstacle) =>
  o.hp > 0 && x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h;
export const AUDIO_DEFAULTS = { music: 1, effects: 0.65, voice: 0.9 };