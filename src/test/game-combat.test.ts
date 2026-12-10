import { describe, expect, it } from 'vitest';
import { AUDIO_DEFAULTS, SECONDARY_AMMO, HOMING_DAMAGE, MINIBOSS_AT, capsuleDrop, biggestTarget, steerMissile, overlapsObstacle, stageObstacles } from '../game/combat';
import { STAGE_LENGTH } from '../game/config';

describe('v1.5 combat rules', () => {
  it('gives every aircraft three strong secondary missiles', () => { expect(SECONDARY_AMMO).toBe(3); expect(HOMING_DAMAGE).toBe(140); });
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
  it('places each miniboss halfway through the extended stage', () => { expect(MINIBOSS_AT).toBe(STAGE_LENGTH / 2); expect(MINIBOSS_AT).toBe(3750); });
  it('raises marked capsule drops to 26 percent and incidental drops to 1.3 percent', () => {
    expect(capsuleDrop(true, 0.259)).toBe(true); expect(capsuleDrop(true, 0.26)).toBe(false);
    expect(capsuleDrop(false, 0.0129)).toBe(true); expect(capsuleDrop(false, 0.013)).toBe(false);
  });
  it('makes intact cover solid and destroyed cover passable', () => {
    const wall = { x: 80, y: 180, w: 25, h: 60, hp: 10, maxHp: 10, cover: true };
    expect(overlapsObstacle(90, 190, 4, wall)).toBe(true);
    expect(overlapsObstacle(90, 190, 4, { ...wall, hp: 0 })).toBe(false);
    expect(overlapsObstacle(40, 90, 4, wall)).toBe(false);
  });
  it('raises music above the effects default without changing the score', () => { expect(AUDIO_DEFAULTS.music).toBe(1); expect(AUDIO_DEFAULTS.effects).toBe(0.65); });
  it('creates Norway mountain passes with a clear flight corridor', () => {
    const pass = stageObstacles(1, 550);
    expect(pass).toHaveLength(2);
    const [top, bottom] = pass;
    if (!top || !bottom) throw new Error('Missing mountain pass');
    expect(top.kind).toBe('mountain'); expect(bottom.kind).toBe('mountain');
    expect(bottom.y - (top.y + top.h)).toBe(100);
    expect(pass.some(o => overlapsObstacle(550, 132, 12, o))).toBe(false);
    expect(overlapsObstacle(550, 40, 8, top)).toBe(true);
  });
  it('gives Berlin destructible castle walls that conceal ground forces', () => {
    const wall = stageObstacles(3, 1100)[0];
    if (!wall) throw new Error('Missing castle wall');
    expect(wall.kind).toBe('wall'); expect(wall.cover).toBe(true); expect(wall.h).toBe(74);
    expect(overlapsObstacle(523, 232, 0, wall)).toBe(true);
    expect(overlapsObstacle(523, 232, 0, { ...wall, hp: 0 })).toBe(false);
  });
  it('places one shootable Eiffel Tower in France and clears its collision when destroyed', () => {
    const tower = stageObstacles(2, 2200)[0];
    if (!tower) throw new Error('Missing Eiffel Tower');
    expect(tower.kind).toBe('eiffel'); expect(tower.hp).toBe(160);
    expect(overlapsObstacle(547, 100, 3, tower)).toBe(true);
    expect(overlapsObstacle(503, 52, 3, tower)).toBe(false);
    expect(overlapsObstacle(547, 100, 3, { ...tower, hp: 0 })).toBe(false);
    expect([550, 1100, 1650, 2750, 3300].flatMap(d => stageObstacles(2, d)).some(o => o.kind === 'eiffel')).toBe(false);
  });
});