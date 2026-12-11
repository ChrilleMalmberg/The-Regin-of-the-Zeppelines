import { describe, expect, it } from "vitest";
import { BOSS_SPECIALS, STAGE_LENGTH } from "../game/config";
import { DIRECT_UPGRADES, HOMING_BLAST_RADIUS, HOMING_DAMAGE, HOMING_SPLASH_DAMAGE, MINIBOSS_AT, capsuleDrop, dropKind } from "../game/combat";
import { HOMING_EXPLOSION, HOMING_LAUNCH, SHIP_CRASH, renderImpact } from "../game/audio-effects";
import { GERMAN_PILOT_LINES, PILOT_ACCENTS, PILOT_LINES, PILOT_SHIPS } from "../game/voices";

const energy = (samples: Float32Array) => samples.reduce((sum, n) => sum + n * n, 0);
describe("v1.6 combat rules", () => {
  it("extends stages 25 percent and moves the halfway miniboss accordingly", () => {
    expect(STAGE_LENGTH).toBe(7500); expect(MINIBOSS_AT).toBe(3750);
  });
  it("increases both capsule probabilities by exactly 30 percent", () => {
    expect(capsuleDrop(true, 0.259)).toBe(true); expect(capsuleDrop(true, 0.26)).toBe(false);
    expect(capsuleDrop(false, 0.0129)).toBe(true); expect(capsuleDrop(false, 0.013)).toBe(false);
  });
  it("drops every direct power plus extra life, missile refill and random upgrade", () => {
    const samples = [0.2, 0.43, 0.47, 0.53, 0.59, 0.65, 0.71, 0.78, 0.83, 0.9, 0.97];
    expect(samples.map(dropKind)).toEqual(["capsule", "blue", "speed", "missile", "double", "cannon", "turret", "shield", "life", "secondary", "random"]);
    expect(DIRECT_UPGRADES).toEqual(["speed", "missile", "double", "cannon", "turret", "shield"]);
  });
  it("makes homing warheads larger in damage and blast radius", () => {
    expect(HOMING_DAMAGE).toBe(140); expect(HOMING_SPLASH_DAMAGE).toBe(60); expect(HOMING_BLAST_RADIUS).toBe(58);
  });
  it("gives each stage boss one named signature attack", () => {
    expect(BOSS_SPECIALS).toEqual(["SKY BARRAGE", "FJORD BROADSIDE", "ACE SWARM", "V2 SALVO", "INFERNO STORM", "THUNDER BARRAGE"]);
    expect(new Set(BOSS_SPECIALS).size).toBe(6);
  });
  it("makes missile launch and explosion much heavier than a ship crash", () => {
    expect(HOMING_LAUNCH.duration).toBeGreaterThan(0.4);
    expect(HOMING_EXPLOSION.bodyHz).toBeLessThan(SHIP_CRASH.bodyHz);
    expect(HOMING_EXPLOSION.duration).toBeGreaterThan(SHIP_CRASH.duration);
    expect(energy(renderImpact(HOMING_EXPLOSION))).toBeGreaterThan(energy(renderImpact(SHIP_CRASH)));
    expect(Math.max(...renderImpact(HOMING_EXPLOSION).map(Math.abs))).toBeLessThan(1);
  });
  it("provides national pilot voices plus the German-only zeppelin overhaul", () => {
    expect(PILOT_SHIPS).toEqual(["uk", "us", "de"]); expect(PILOT_LINES).toHaveLength(40); // v3.0: turret, kurwa, enemydown
    expect(PILOT_LINES.slice(-15, -6)).toEqual(["teufel", "schweinehund", "schwachsinnige", "nein", "fuehrer", "runterholen", "hilfe", "reich", "laugh"]);
    expect(PILOT_ACCENTS).toEqual({ uk: "British", us: "Texas", de: "German" });
    expect(GERMAN_PILOT_LINES.warning).toBe("Achtung! Treffer!");
    expect(GERMAN_PILOT_LINES.pickup).toBe("Aufrüstung!");
    expect(GERMAN_PILOT_LINES.teufel).toBe("Geh zum Teufel!");
    expect(GERMAN_PILOT_LINES.fuehrer).toBe("Für den Führer!");
    expect(GERMAN_PILOT_LINES.reich).toBe("Alles für das Reich!");
  });
});
