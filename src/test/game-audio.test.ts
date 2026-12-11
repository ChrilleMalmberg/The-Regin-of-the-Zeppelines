import { describe, expect, it } from "vitest";
import { decodeSegaPCM, PATCHES, renderFM, SCORES, scoreStep } from "../game/audio-score";
import { SEGA_PCM } from "../game/sega-pcm";

describe("Mega Drive audio", () => {
  it("decodes high nibble first and wraps the unsigned Sega DAC", () => {
    expect(Array.from(decodeSegaPCM(new Uint8Array([0x17, 0x89])))).toEqual([1 / 128, 65 / 128, -63 / 128, -64 / 128]);
  });
  it("preserves the supplied bass drum and snare sample lengths", () => {
    expect(decodeSegaPCM(Uint8Array.from(atob(SEGA_PCM.kick), c => c.charCodeAt(0))).length).toBe(1700);
    expect(decodeSegaPCM(Uint8Array.from(atob(SEGA_PCM.snare), c => c.charCodeAt(0))).length).toBe(4096);
  });
  it("uses the referenced four-operator algorithm 5 feedback 7 guitar patch", () => {
    expect(PATCHES.guitar.algorithm).toBe(5);
    expect(PATCHES.guitar.feedback).toBe(7);
    expect(PATCHES.guitar.ratios).toHaveLength(4);
    expect(PATCHES.guitar.levels).toEqual([27, 0, 0, 0]);
  });
  it("renders finite, non-silent, distinct FM instruments with released tails", () => {
    const guitar = renderFM("guitar", 164.81, 0.2);
    const lead = renderFM("lead", 164.81, 0.2);
    expect(guitar.length).toBe(Math.ceil(0.265 * 22050));
    expect(Array.from(guitar).every(Number.isFinite)).toBe(true);
    expect(Math.max(...guitar)).toBeGreaterThan(0.2);
    expect(Math.max(...guitar.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(guitar).not.toEqual(lead);
    expect(Math.abs(guitar[guitar.length - 1] ?? 1)).toBeLessThan(0.005);
  });
  it("provides a distinct composition for all five stages and the title", () => {
    expect(SCORES).toHaveLength(8); // v3.0 adds the boss theme
    expect(new Set(SCORES.map(s => s.name)).size).toBe(8);
    expect(new Set(SCORES.map(s => JSON.stringify(s.melody))).size).toBe(7) // Hiroshima reuses the title melody faster;
    expect(scoreStep(99, 0)).toEqual([]);
  });
  it("plays galloping guitar, bass and PCM drums and introduces a lead section", () => {
    const first = scoreStep(0, 0);
    expect(first.filter(e => e.instrument === "guitar")).toHaveLength(2);
    expect(first.some(e => e.instrument === "bass")).toBe(true);
    expect(first.some(e => e.instrument === "kick")).toBe(true);
    expect(scoreStep(0, 128).some(e => e.instrument === "lead")).toBe(true);
    expect(scoreStep(0, 2, true).some(e => e.instrument === "kick")).toBe(true);
    expect(scoreStep(0, 2, false).some(e => e.instrument === "kick")).toBe(false);
  });
});