import { describe, expect, it } from 'vitest';
import { RENDER_SCALE, impactProfile } from '../game/visuals';
import { W, H } from '../game/engine';

describe('enhanced graphics', () => {
  it('doubles the rendering resolution without changing simulation dimensions', () => {
    expect([W, H]).toEqual([480, 270]);
    expect([W * RENDER_SCALE, H * RENDER_SCALE]).toEqual([960, 540]);
  });
  it('boss hits create more sparks and fireballs than ordinary ship hits', () => {
    expect(impactProfile(true, false).sparks).toBeGreaterThan(impactProfile(false, false).sparks);
    expect(impactProfile(true, false).fireballs).toBe(2);
    expect(impactProfile(false, false).fireballs).toBe(0);
  });
  it('boss impact audio has a distinct lower pitch and longer decay', () => {
    expect(impactProfile(true, false).pitch).toBeLessThan(impactProfile(false, false).pitch);
    expect(impactProfile(true, false).duration).toBeGreaterThan(impactProfile(false, false).duration);
  });
  it('heavy boss impacts add another fireball and deeper sound', () => {
    expect(impactProfile(true, true).fireballs).toBe(3);
    expect(impactProfile(true, true).pitch).toBeLessThan(impactProfile(true, false).pitch);
  });
});