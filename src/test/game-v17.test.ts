import { describe, expect, it } from "vitest";
import { STAGES, BOSS_HP, BOSS_SPECIALS, stageSong } from "../game/config";
import { SCORES } from "../game/audio-score";
import { GERMAN_LAUGHS, PILOT_LINES, SHOUT_LINES, SHOUT_TEXT } from "../game/voices";

describe("v1.7 Warsaw finale and voices", () => {
  it("adds Warszawa Rescue as the fifth and final stage with its own boss and special", () => {
    expect(STAGES).toHaveLength(5);
    expect(STAGES[4]?.name).toBe("WARSZAWA RESCUE");
    expect(BOSS_HP).toHaveLength(5);
    expect(BOSS_HP[4]).toBeGreaterThan(BOSS_HP[3]);
    expect(BOSS_SPECIALS[4]).toBe("INFERNO STORM");
  });
  it("gives Warsaw its own fastest music track and keeps the title anthem slot", () => {
    expect(stageSong(4)).toBe(5);
    expect([0, 1, 2, 3].map(stageSong)).toEqual([0, 1, 2, 3]);
    expect(SCORES[4]?.name).toContain("Title");
    expect(SCORES[5]?.bpm).toBe(Math.max(...SCORES.map(s => s.bpm)));
  });
  it("has three German laughs, the German yes/score/death/kill lines and six shouts per allied crew", () => {
    expect(GERMAN_LAUGHS).toHaveLength(3);
    for (const l of ["ja", "punkte", "tod", "toeten", ...GERMAN_LAUGHS]) expect(PILOT_LINES).toContain(l);
    expect(SHOUT_LINES).toHaveLength(6);
    expect(Object.keys(SHOUT_TEXT.uk)).toEqual([...SHOUT_LINES]);
    expect(Object.keys(SHOUT_TEXT.us)).toEqual([...SHOUT_LINES]);
  });
});
