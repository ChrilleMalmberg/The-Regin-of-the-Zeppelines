import { describe, expect, it } from "vitest";
import { STAGES, BOSS_HP, BOSS_SPECIALS, stageSong } from "../game/config";
import { SCORES } from "../game/audio-score";
import { GERMAN_LAUGHS, PILOT_LINES, SHOUT_LINES, SHOUT_TEXT } from "../game/voices";

describe("v1.7 Warsaw finale and voices", () => {
  it("adds Warszawa Rescue as the fifth and final stage with its own boss and special", () => {
    expect(STAGES).toHaveLength(6);
    expect(STAGES[4]?.name).toBe("WARSZAWA RESCUE");
    expect(BOSS_HP).toHaveLength(6);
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

import { describe as d19, it as i19, expect as e19 } from "vitest";
d19("v1.9 Hiroshima stage", () => {
  i19("is the sixth, final stage with the toughest boss and the title song", () => {
    e19(STAGES[5]?.name).toBe("HIROSHIMA BAY");
    e19(BOSS_HP[5]).toBeGreaterThan(BOSS_HP[4]);
    e19(BOSS_SPECIALS[5]).toBe("THUNDER BARRAGE");
    e19(stageSong(5)).toBe(6);
    e19(SCORES[6]!.bpm).toBeGreaterThan(SCORES[4]!.bpm + 40);
    e19(stageSong(4)).toBe(5);
  });
});
