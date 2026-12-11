import { describe, expect, it } from "vitest";
import {
  GAME_VERSION, SHIPS, STAGES, FPS, TURRET_MAX_LEVEL, turretLevelUp, forwardGuns, fireCooldown, fireRateMultiplier, MIN_COOLDOWN, mainShot, turretShot,
  RAPID_CHARGE, RAPID_TIME, rapidReady, HEAVY_CANNON_DAMAGE, SHIELD_HITS, shieldHit, SHAKE, COMBO_MIN, comboBonus,
  rearAttackPoints, INTRO_LEN, launchStyle, MAX_TURRETS,
} from "../game/config";
import { impactSize, MINIBOSS_AT } from "../game/combat";

const base = { rateUp: false, turretLevel: 0, rapid: false, fury: false };

describe("v3.1", () => {
  it("is version 3.1", () => expect(GAME_VERSION).toBe("3.1"));

  it("turret progression: 1, 2, 3 forward guns, then double rate at level 3 (max)", () => {
    expect([0, 1, 2, 3].map(forwardGuns)).toEqual([1, 2, 3, 3]);
    expect(MAX_TURRETS).toBe(2);
    expect(turretLevelUp(0)).toBe(1); expect(turretLevelUp(2)).toBe(3); expect(turretLevelUp(3)).toBe(TURRET_MAX_LEVEL);
    for (const ship of SHIPS) {
      const l2 = fireCooldown("shot", ship.dmg, ship.rate, { ...base, turretLevel: 2 }), l3 = fireCooldown("shot", ship.dmg, ship.rate, { ...base, turretLevel: 3 });
      expect(l3).toBeCloseTo(Math.max(MIN_COOLDOWN, l2 / 2));
    }
  });

  it("turret shells stay at 75% of a main shell, including the heavy cannon", () => {
    for (const ship of SHIPS) for (const w of ["shot", "cannon"] as const) expect(turretShot(w, ship.dmg, ship.rate).dmg).toBeCloseTo(mainShot(w, ship.dmg, ship.rate).dmg * 0.75);
  });

  it("heavy cannon does 3x damage at a slower rate", () => {
    expect(HEAVY_CANNON_DAMAGE).toBe(3);
    for (const ship of SHIPS) {
      expect(mainShot("cannon", ship.dmg, ship.rate).dmg).toBeCloseTo(ship.dmg * 3);
      expect(mainShot("cannon", ship.dmg, ship.rate).cooldown).toBeGreaterThan(mainShot("shot", ship.dmg, ship.rate).cooldown);
    }
  });

  it("rapid fire: a full meter released gives 3 s of double fire rate, and turrets share it", () => {
    expect(RAPID_TIME).toBe(3 * FPS);
    expect(rapidReady(RAPID_CHARGE - 1)).toBe(false); expect(rapidReady(RAPID_CHARGE)).toBe(true);
    expect(fireRateMultiplier({ ...base, rapid: true })).toBe(2);
    const ship = SHIPS[2]!; // the zeppelin's slow gun never hits the floor here
    expect(fireCooldown("shot", ship.dmg, ship.rate, { ...base, rapid: true })).toBeCloseTo(ship.rate / 2);
  });

  it("DOUBLE is a permanent fire-rate boost and the guns never fire faster than every 2 frames", () => {
    expect(fireRateMultiplier({ ...base, rateUp: true })).toBeGreaterThan(1);
    for (const ship of SHIPS) expect(fireCooldown("shot", ship.dmg, ship.rate, { rateUp: true, turretLevel: 3, rapid: true, fury: true })).toBe(MIN_COOLDOWN);
  });

  it("shield absorbs the first and second hit and breaks on the third", () => {
    expect(SHIELD_HITS).toBe(3);
    const h1 = shieldHit(SHIELD_HITS), h2 = shieldHit(h1.strength), h3 = shieldHit(h2.strength);
    expect([h1.absorbed, h1.broken]).toEqual([true, false]);
    expect([h2.absorbed, h2.broken]).toEqual([true, false]);
    expect([h3.broken, h3.strength]).toEqual([true, 0]);
    expect(shieldHit(0).absorbed).toBe(false);
  });

  it("impact sound follows enemy size", () => {
    expect(impactSize("plane", 8)).toBe("small");
    expect(impactSize("bomber", 16)).toBe("medium");
    expect(impactSize("zeppelin", 34)).toBe("large");
    expect(impactSize("boss", 32)).toBe("boss"); expect(impactSize("miniboss", 38)).toBe("boss");
  });

  it("camera shake: heavy hit < large death < strong boss hit scale, combos give a small kick", () => {
    expect(SHAKE.heavyHit).toBeLessThan(SHAKE.largeDeath);
    expect(SHAKE.bossHeavyHit).toBeGreaterThan(SHAKE.bossHit);
    expect(comboBonus(COMBO_MIN - 1)).toBe(0); expect(comboBonus(COMBO_MIN)).toBeGreaterThan(0);
  });

  it("rear attacks are occasional, every stage, and never at the mid-boss", () => {
    for (let s = 0; s < STAGES.length; s++) {
      const pts = rearAttackPoints(s);
      expect(pts.length).toBeGreaterThanOrEqual(3); expect(pts.length).toBeLessThanOrEqual(4);
      for (const d of pts) expect(Math.abs(d - MINIBOSS_AT)).toBeGreaterThan(400);
    }
  });

  it("every stage gets an 8-10 s mission intro with name, location and date", () => {
    expect(INTRO_LEN / FPS).toBeGreaterThanOrEqual(8); expect(INTRO_LEN / FPS).toBeLessThanOrEqual(10);
    for (const st of STAGES) { expect(st.location).toBeTruthy(); expect(st.sub).toMatch(/19\d\d/); }
    expect(launchStyle(0, "uk")).toBe("runway"); expect(launchStyle(1, "us")).toBe("carrier");
    expect(launchStyle(0, "de")).toBe("hangar"); expect(launchStyle(3, "uk")).toBe("formation");
  });
});
