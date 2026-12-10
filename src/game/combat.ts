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
  const cover = index % 2 === 0, h = stage === 3 ? (cover ? 74 : 100) : (cover ? 44 : 65);
  return [make(ground - h, stage === 3 ? 64 : cover ? 46 : 30, h, cover ? 24 : 70, cover, 'wall')];
}
export function overlapsObstacle(x: number, y: number, r: number, o: Obstacle) {
  if (o.hp <= 0 || y + r <= o.y || y - r >= o.y + o.h) return false;
  const inset = o.kind === 'eiffel' ? o.w * 0.44 * (1 - Math.max(0, Math.min(1, (y + r - o.y) / o.h))) : 0;
  return x + r > o.x + inset && x - r < o.x + o.w - inset;
}
export const AUDIO_DEFAULTS = { music: 1, effects: 0.65, voice: 0.9 };