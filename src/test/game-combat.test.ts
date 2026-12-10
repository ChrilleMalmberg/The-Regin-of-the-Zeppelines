import { describe, expect, it } from 'vitest';
import { AUDIO_DEFAULTS, SECONDARY_AMMO, HOMING_DAMAGE, MINIBOSS_AT, capsuleDrop, biggestTarget, steerMissile, overlapsObstacle } from '../game/combat';
import { STAGE_LENGTH } from '../game/config';

describe('v1.5 combat rules', () => {
  it('gives every aircraft three strong secondary missiles', () => { expect(SECONDARY_AMMO).toBe(3); expect(HOMING_DAMAGE).toBe(80); });
  it('targets the biggest living enemy actually on screen', () => {
    const small = { x: 100, y: 90, hp: 2, maxHp: 2, r: 8 };
    const big = { x: 300, y: 100, hp: 100, maxHp: 100, r: 32 };
    expect(biggestTarget([small, big, { ...big, x: 550, r: 90 }, { ...big, hp: 0, r: 80 }])).toBe(big);
    expect(biggestTarget([])).toBeUndefined();
  });
  it('steers missiles toward a moving target', () => {
    const velocity = steerMissile(50, 50, 4, 0, { x: 100, y: 100, hp: 3, maxHp: 3, r: 5 }, 1);
    expect(velocity.vy).toBeGreaterThan(0); expect(velocity.vx).toBeLessThan(4);
  });
  it('places each miniboss halfway through the extended stage', () => { expect(MINIBOSS_AT).toBe(STAGE_LENGTH / 2); expect(MINIBOSS_AT).toBe(3000); });
  it('reduces marked capsule drops to 20 percent and incidental drops to 1 percent', () => {
    expect(capsuleDrop(true, 0.19)).toBe(true); expect(capsuleDrop(true, 0.2)).toBe(false);
    expect(capsuleDrop(false, 0.009)).toBe(true); expect(capsuleDrop(false, 0.01)).toBe(false);
  });
  it('makes intact cover solid and destroyed cover passable', () => {
    const wall = { x: 80, y: 180, w: 25, h: 60, hp: 10, maxHp: 10, cover: true };
    expect(overlapsObstacle(90, 190, 4, wall)).toBe(true);
    expect(overlapsObstacle(90, 190, 4, { ...wall, hp: 0 })).toBe(false);
    expect(overlapsObstacle(40, 90, 4, wall)).toBe(false);
  });
  it('raises music above the effects default without changing the score', () => { expect(AUDIO_DEFAULTS.music).toBe(1); expect(AUDIO_DEFAULTS.effects).toBe(0.65); });
});