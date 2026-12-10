import { describe, expect, it } from "vitest";
import { UK, US, DE, EASY, MEDIUM, HARD, SPECIAL_FRAMES, NUKE_FRAMES, STAGE_LENGTH, bossHealth, enemyShotSpeed, armourAfterHit } from "../game/config";

describe("ships", () => {
  it("planes take 3 hits, the zeppelin 5", () => { expect(UK.hp).toBe(3); expect(US.hp).toBe(3); expect(DE.hp).toBe(5); });
  it("speed order: British fastest, zeppelin slowest", () => { expect(UK.speed).toBeGreaterThan(US.speed); expect(US.speed).toBeGreaterThan(DE.speed); });
  it("power order: zeppelin heaviest", () => { expect(DE.dmg).toBeGreaterThan(US.dmg); expect(US.dmg).toBeGreaterThan(UK.dmg); });
  it("specials last 30 seconds, zeppelin has 3 nukes of 5 seconds", () => {
    expect(SPECIAL_FRAMES).toBe(1800); expect(NUKE_FRAMES).toBe(300); expect(DE.charges).toBe(3);
  });
  it("a hit removes one armour point unless protected", () => { expect(armourAfterHit(3, false)).toBe(2); expect(armourAfterHit(3, true)).toBe(3); expect(armourAfterHit(0, false)).toBe(0); });
});

describe("difficulty", () => {
  it("easier means slower and fewer enemy bullets", () => {
    expect(enemyShotSpeed(0, EASY)).toBeLessThan(enemyShotSpeed(0, MEDIUM));
    expect(enemyShotSpeed(0, MEDIUM)).toBeLessThan(enemyShotSpeed(0, HARD));
    expect(EASY.fireDelay).toBeGreaterThan(MEDIUM.fireDelay); expect(MEDIUM.fireDelay).toBeGreaterThan(HARD.fireDelay);
  });
});

describe("extended stages and tougher bosses", () => {
  it("extends the v1.3 stage length by exactly 25 percent before boss arrival", () => {
    expect(STAGE_LENGTH).toBe(6000 * 1.25);
  });
  it("doubles every boss hull while preserving difficulty scaling", () => {
    const original = [240, 320, 380, 480];
    original.forEach((hp, stage) => {
      expect(bossHealth(stage, MEDIUM)).toBe(hp * 2);
      expect(bossHealth(stage, EASY)).toBe(hp * 2 * 0.8);
      expect(bossHealth(stage, HARD)).toBe(hp * 2 * 1.3);
    });
  });
});
