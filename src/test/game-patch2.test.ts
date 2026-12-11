import { describe, expect, it } from "vitest";
import {
  SHIPS, FPS, mainShot, missileShot, MISSILE_DAMAGE_RATIO, MISSILE_RATE_RATIO, bossDamageLevel, deathTimeScale, PHASE_LENGTH,
  BOSS_DEATH_BLAST, BOSS_DEATH_BURN, BOSS_DEATH_FINAL, BOSS_AFTERMATH, BOSS_VICTORY, stepHeat, HEAT_WARN, HEAT_MAX,
} from "../game/config";
import { MISSILE_MAX, MISSILE_TURN, DIRECT_UPGRADES, biggestTarget, steerMissile } from "../game/combat";

describe("Enhancement patch 2", () => {
  it("allows 20 seconds of normal fire, 4 seconds of warning, then overheats", () => {
    let s = { heat: 0, cooldown: 0, overheated: false, recovered: false }, at = -1;
    for (let f = 1; f <= 30 * FPS && at < 0; f++) { s = stepHeat(s.heat, s.cooldown, true, 1); if (s.overheated) at = f; }
    expect(at).toBe(24 * FPS);
    expect(HEAT_MAX - HEAT_WARN).toBe(4 * FPS);
  });

  it("missiles: 50 rounds, double cannon damage, half the cannon fire rate", () => {
    expect(MISSILE_MAX).toBe(50);
    expect(MISSILE_DAMAGE_RATIO).toBe(2); expect(MISSILE_RATE_RATIO).toBe(2);
    for (const ship of SHIPS) {
      const cannon = mainShot("shot", ship.dmg, ship.rate), missile = missileShot(ship.dmg, ship.rate);
      expect(missile.dmg).toBeCloseTo(cannon.dmg * 2);
      expect(missile.cooldown).toBeCloseTo(cannon.cooldown * 2);
    }
    expect(DIRECT_UPGRADES).toContain("missile"); // pickups refill the rack
  });

  it("missiles lock on to the largest visible enemy and turn hard toward it", () => {
    const small = { x: 120, y: 100, hp: 2, maxHp: 2, r: 8 }, big = { x: 380, y: 60, hp: 400, maxHp: 400, r: 32 };
    expect(biggestTarget([small, big])).toBe(big);
    expect(MISSILE_TURN).toBeGreaterThan(0.09 * 2);
    const weak = steerMissile(100, 100, 5, 0, big, 1), strong = steerMissile(100, 100, 5, 0, big, 1, 5.6, MISSILE_TURN);
    expect(strong.vy).toBeLessThan(weak.vy); // bends harder toward the target above
  });

  it("boss damage shows at 75%, 50%, 25% and critical health", () => {
    expect(bossDamageLevel(100, 100)).toBe(0);
    expect(bossDamageLevel(75, 100)).toBe(1);
    expect(bossDamageLevel(50, 100)).toBe(2);
    expect(bossDamageLevel(25, 100)).toBe(3);
    expect(bossDamageLevel(10, 100)).toBe(4);
    expect(bossDamageLevel(0, 100)).toBe(4);
  });

  it("boss death runs much longer, with slow motion only at the start", () => {
    expect(deathTimeScale("death1", BOSS_DEATH_BLAST)).toBe(0.5);
    expect(deathTimeScale("death1", 0)).toBe(1);
    expect(deathTimeScale("death2", 100)).toBe(1);
    expect(deathTimeScale("fight", 100)).toBe(1);
    // real frames spent in phase 1 under slow motion
    let real = 0, t = BOSS_DEATH_BLAST; while (t > 0) { t -= deathTimeScale("death1", t); real++; }
    const total = real + BOSS_DEATH_BURN + BOSS_DEATH_FINAL + BOSS_AFTERMATH + BOSS_VICTORY;
    expect(total / FPS).toBeGreaterThan(15); // v3.0 was 270 + 60 + 210 frames = 9 s
    expect(PHASE_LENGTH.death1).toBe(BOSS_DEATH_BLAST);
  });
});
