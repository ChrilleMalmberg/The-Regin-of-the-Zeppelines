import { describe, expect, it } from "vitest";
import { GUN_SOUNDS, SHIP_CRASH, hitSound, renderImpact } from "../game/audio-effects";

const energy = (samples: Float32Array) => samples.reduce((sum, n) => sum + n * n, 0) / 22050;
describe("heavy arcade weapon sounds", () => {
  it("gives player damage a deep metallic crash distinct from gunfire", () => {
    expect(SHIP_CRASH.bodyHz).toBe(72); expect(SHIP_CRASH.metal).toBe(0.9);
    expect(SHIP_CRASH.duration).toBe(0.6);
    expect(energy(renderImpact(SHIP_CRASH))).toBeGreaterThan(energy(renderImpact(GUN_SOUNDS.uk)));
  });
  it("gives every nation's gun a strong low-mid body rather than a thin pitched zap", () => {
    for (const profile of Object.values(GUN_SOUNDS)) {
      expect(profile.bodyHz).toBeLessThanOrEqual(155);
      const samples = renderImpact(profile);
      expect(Math.max(...samples.map(Math.abs))).toBeGreaterThan(0.8);
      expect(Math.sqrt(samples.slice(0, 1102).reduce((s, n) => s + n * n, 0) / 1102)).toBeGreaterThan(0.3);
    }
  });
  it("makes boss impacts deeper, longer and more powerful than ordinary hits", () => {
    const normal = hitSound(false, false), boss = hitSound(true, false);
    expect(boss.bodyHz).toBeLessThan(normal.bodyHz);
    expect(boss.duration).toBeGreaterThan(normal.duration);
    expect(boss.metal).toBeGreaterThan(normal.metal);
    expect(energy(renderImpact(boss)) * boss.gain ** 2).toBeGreaterThan(energy(renderImpact(normal)) * normal.gain ** 2 * 3);
  });
  it("gives heavy boss hits extra low-end and decay without clipping the sample", () => {
    const light = hitSound(true, false), heavy = hitSound(true, true);
    expect(heavy.bodyHz).toBeLessThan(light.bodyHz);
    expect(energy(renderImpact(heavy))).toBeGreaterThan(energy(renderImpact(light)));
    const samples = renderImpact(heavy);
    expect(Array.from(samples).every(Number.isFinite)).toBe(true);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThan(1);
    expect(samples[samples.length - 1]).toBe(0);
  });
});