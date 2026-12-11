import { describe, expect, it } from "vitest";
import {
  SHIPS, GAME_VERSION, EDITION, MAX_TURRETS, TURRET_DAMAGE_RATIO, TURRET_MOUNTS, turretDamage, nextTurret, mainShot, turretShot,
  HEAT_WARN, HEAT_MAX, OVERHEAT_COOLDOWN, FPS, JAM_MAX, heatState, stepHeat, jamChance, isCritical, shouldShoutCritical,
  nextBossPhase, wavesAllowed, PHASE_LENGTH, BOSS_SONG, type BossPhase, type Weapon,
} from "../game/config";
import { DIRECT_UPGRADES } from "../game/combat";
import { SCORES, scoreStep } from "../game/audio-score";
import { PILOT_LINES, GERMAN_PILOT_LINES } from "../game/voices";

const run = (frames: number, firing: boolean, start = { heat: 0, cooldown: 0 }) => {
  let s = { ...start, overheated: false, recovered: false }; let overheats = 0;
  for (let i = 0; i < frames; i++) { s = stepHeat(s.heat, s.cooldown, firing && s.cooldown <= 0, 1); if (s.overheated) overheats++; }
  return { ...s, overheats };
};

describe("v3.0 Claude Edition", () => {
  it("is version 3.0 Claude Edition", () => { expect(GAME_VERSION).toBe("3.0"); expect(EDITION).toBe("CLAUDE EDITION"); });

  it("replaces options with at most one top and one bottom turret", () => {
    expect(DIRECT_UPGRADES).toContain("turret");
    expect(DIRECT_UPGRADES).not.toContain("option");
    expect(MAX_TURRETS).toBe(2);
    expect(nextTurret(false, false)).toBe("top");
    expect(nextTurret(true, false)).toBe("bottom");
    expect(nextTurret(true, true)).toBeNull();
  });

  it("mounts turrets on every craft, top above the centre line and bottom below it", () => {
    for (const ship of SHIPS) { expect(TURRET_MOUNTS[ship.id].top.y).toBeLessThan(0); expect(TURRET_MOUNTS[ship.id].bottom.y).toBeGreaterThan(0); }
  });

  it("turret shells do exactly 75% of a main shell and never out-damage the cannon", () => {
    expect(TURRET_DAMAGE_RATIO).toBe(0.75);
    expect(turretDamage(100)).toBe(75);
    for (const ship of SHIPS) for (const w of ["shot", "double", "cannon"] as Weapon[]) {
      const main = mainShot(w, ship.dmg, ship.rate), turret = turretShot(w, ship.dmg, ship.rate);
      expect(turret.dmg).toBeCloseTo(main.dmg * 0.75);
      expect(turret.dmg / turret.cooldown).toBeLessThan(main.dmg / main.cooldown);
    }
  });

  it("patch 2: warns at 20 seconds, overheats at 24, and is offline for exactly 2 seconds", () => {
    expect(HEAT_WARN).toBe(20 * FPS); expect(HEAT_MAX).toBe(24 * FPS); expect(OVERHEAT_COOLDOWN).toBe(2 * FPS);
    expect(heatState(run(HEAT_WARN - 1, true).heat, 0)).toBe("normal");
    expect(heatState(run(HEAT_WARN + 1, true).heat, 0)).toBe("warning");
    expect(run(HEAT_MAX - 1, true).overheats).toBe(0);
    const hot = run(HEAT_MAX, true);
    expect(hot.overheats).toBe(1); expect(heatState(hot.heat, hot.cooldown)).toBe("overheated");
    const cooling = run(OVERHEAT_COOLDOWN - 1, true, hot);
    expect(cooling.cooldown).toBeGreaterThan(0);
    const back = run(1, true, cooling);
    expect(back.cooldown).toBe(0); expect(back.recovered).toBe(true); expect(back.heat).toBe(0);
  });

  it("cools while the trigger is released, so bursts never overheat", () => {
    expect(run(120, false, { heat: 300, cooldown: 0 }).heat).toBe(120);
    let s = { heat: 0, cooldown: 0, overheated: false, recovered: false }, overheats = 0;
    for (let i = 0; i < 6000; i++) { s = stepHeat(s.heat, s.cooldown, i % 120 < 60, 1); if (s.overheated) overheats++; }
    expect(overheats).toBe(0);
  });

  it("only jams in the 20-24 second warning window, never more than 25% of rounds", () => {
    expect(jamChance(HEAT_WARN - 1)).toBe(0);
    expect(jamChance((HEAT_WARN + HEAT_MAX) / 2)).toBeGreaterThan(0);
    expect(jamChance(HEAT_MAX)).toBeLessThanOrEqual(0.25); expect(JAM_MAX).toBe(0.25);
  });

  it("enters critical damage on the last armour bar and shouts Kurwa only once", () => {
    expect(isCritical(1)).toBe(true); expect(isCritical(2)).toBe(false); expect(isCritical(1, false)).toBe(false);
    expect(shouldShoutCritical(2, 1, false)).toBe(true);
    expect(shouldShoutCritical(2, 1, true)).toBe(false);
    expect(shouldShoutCritical(1, 0, false)).toBe(false);
    expect(shouldShoutCritical(3, 2, false)).toBe(false);
    for (const l of ["kurwa", "enemydown", "turret"]) expect(PILOT_LINES).toContain(l);
    expect(GERMAN_PILOT_LINES.kurwa).toBe("Kurwa!");
  });

  it("runs boss encounters calm -> warning -> fight, then dying -> pause -> victory -> clear", () => {
    expect(nextBossPhase("calm")).toBe("warning");
    expect(nextBossPhase("warning")).toBe("fight");
    expect(nextBossPhase("fight")).toBeNull(); // only killing the boss ends the fight
    expect(nextBossPhase("death1")).toBe("death2");
    expect(nextBossPhase("death2")).toBe("death3");
    expect(nextBossPhase("death3")).toBe("aftermath");
    expect(nextBossPhase("aftermath")).toBe("victory");
    expect(nextBossPhase("victory")).toBe("clear");
    expect(nextBossPhase("clear")).toBeNull();
    const phases: BossPhase[] = ["calm", "warning", "fight", "death1", "death2", "death3", "aftermath", "victory", "clear"];
    expect(phases.filter(wavesAllowed)).toEqual([]);
    expect(wavesAllowed("none")).toBe(true);
    for (const p of ["calm", "warning", "death1", "death2", "death3", "aftermath", "victory", "clear"] as const) expect(PHASE_LENGTH[p]).toBeGreaterThanOrEqual(60);
  });

  it("has a dedicated, faster boss theme distinct from every stage song", () => {
    const boss = SCORES[BOSS_SONG];
    expect(boss?.name).toContain("Boss");
    for (let i = 0; i < BOSS_SONG; i++) expect(JSON.stringify(SCORES[i]?.melody)).not.toBe(JSON.stringify(boss?.melody));
    expect(scoreStep(BOSS_SONG, 200).some(e => e.instrument === "lead")).toBe(true);
    expect(scoreStep(BOSS_SONG, 200).filter(e => e.instrument === "bass")).toHaveLength(1);
  });
});
