// Original compositions, not arrangements of Sega's demonstration songs.
export type Instrument = "guitar" | "bass" | "lead" | "bell";
export const PATCHES = {
  // Algorithm 5 / feedback 7 and TL 27,0,0,0 reference TIMB81 FEV00.
  guitar: { algorithm: 5, feedback: 7, ratios: [1, 1, 1, 1], levels: [27, 0, 0, 0], attack: 0.004, decay: 0.09, sustain: 0.52 },
  bass: { algorithm: 4, feedback: 5, ratios: [1, 1, 2, 1], levels: [25, 0, 32, 0], attack: 0.003, decay: 0.08, sustain: 0.48 },
  lead: { algorithm: 4, feedback: 3, ratios: [2, 1, 3, 1], levels: [28, 0, 36, 0], attack: 0.009, decay: 0.12, sustain: 0.7 },
  bell: { algorithm: 4, feedback: 2, ratios: [3.5, 1, 7, 2], levels: [24, 0, 30, 8], attack: 0.002, decay: 0.15, sustain: 0.08 },
} as const;

export const DAC_DELTAS = [0, 1, 2, 4, 8, 16, 32, 64, 128, -1, -2, -4, -8, -16, -32, -64] as const;
export function decodeSegaPCM(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length * 2);
  let dac = 128, i = 0;
  for (const byte of bytes) {
    for (const nibble of [byte >> 4, byte & 15]) {
      dac = (dac + (DAC_DELTAS[nibble] ?? 0)) & 255;
      out[i++] = (dac - 128) / 128;
    }
  }
  return out;
}

export function renderFM(instrument: Instrument, frequency: number, duration: number, rate = 22050): Float32Array {
  const p = PATCHES[instrument];
  const out = new Float32Array(Math.ceil((duration + 0.065) * rate));
  let previous = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate, phase = 2 * Math.PI * frequency * t;
    const attack = Math.min(1, t / p.attack);
    const decay = p.sustain + (1 - p.sustain) * Math.exp(-t / p.decay);
    const release = t < duration ? 1 : Math.exp(-(t - duration) / 0.011);
    const bite = (0.65 + 2.5 * Math.exp(-t / 0.055));
    const mod = Math.sin(phase * p.ratios[0] + previous * p.feedback * 0.16);
    previous = mod;
    const depth = Math.pow(10, -p.levels[0] * 0.75 / 20) * 18 * bite;
    let sample: number;
    if (p.algorithm === 5) {
      sample = (Math.sin(phase * p.ratios[1] + mod * depth) + Math.sin(phase * p.ratios[2] * 1.002 + mod * depth * 0.83) + Math.sin(phase * p.ratios[3] * 0.998 + mod * depth * 0.65)) / 3;
      sample = Math.tanh(sample * 1.8) * 0.78;
    } else {
      const mod2 = Math.sin(phase * p.ratios[2]);
      const d2 = Math.pow(10, -p.levels[2] * 0.75 / 20) * 13 * bite;
      const vibrato = instrument === "lead" ? Math.sin(t * 2 * Math.PI * 5.5) * Math.min(t * 2, 0.018) : 0;
      sample = (Math.sin(phase * p.ratios[1] + mod * depth + vibrato) + Math.sin(phase * p.ratios[3] * 1.003 + mod2 * d2)) * 0.5;
    }
    // 9-bit-like DAC grit without imposing hardware sample-rate limits on playback.
    out[i] = Math.round(sample * attack * decay * release * 255) / 255;
  }
  return out;
}

export const SCORES = [
  { name: "London — Iron Skies", bpm: 164, roots: [40, 40, 43, 38, 40, 45, 43, 35], melody: [64, 67, 71, 74, 71, 67, 66, 62, 64, 67, 69, 71, 67, 66, 62, 59] },
  { name: "Norway — Frozen Thunder", bpm: 144, roots: [38, 38, 34, 36, 38, 41, 36, 33], melody: [62, 65, 69, 72, 69, 65, 64, 60, 62, 69, 74, 72, 69, 65, 64, 61] },
  { name: "Paris — Steel Pursuit", bpm: 176, roots: [45, 45, 48, 43, 41, 43, 45, 40], melody: [69, 72, 76, 79, 76, 74, 72, 71, 69, 76, 81, 79, 77, 76, 72, 68] },
  { name: "Berlin — Black Foundry", bpm: 156, roots: [36, 36, 37, 34, 36, 39, 32, 35], melody: [60, 63, 67, 66, 67, 70, 67, 63, 60, 61, 63, 66, 67, 66, 61, 59] },
  { name: "Title — Reign of Steel", bpm: 136, roots: [40, 43, 38, 35, 40, 45, 43, 35], melody: [64, 67, 71, 76, 74, 71, 69, 66, 64, 67, 72, 71, 69, 67, 66, 63] },
  { name: "Warszawa — Last Stand", bpm: 192, roots: [37, 37, 38, 37, 34, 33, 38, 36], melody: [61, 64, 68, 73, 72, 68, 67, 64, 61, 62, 65, 68, 73, 76, 74, 72] },
] as const;
export type ScoreEvent = { instrument: Instrument | "kick" | "snare" | "hat" | "tom" | "clap"; note: number; duration: number; volume: number; pan: number; delay: number };
export function scoreStep(songIndex: number, step: number, boss = false): ScoreEvent[] {
  const song = SCORES[songIndex];
  if (!song) return [];
  const dt = 60 / (song.bpm + (boss ? 12 : 0)) / 4;
  const pos = step % 16, bar = Math.floor(step / 16) % 8;
  const root = (song.roots[bar] ?? 40) + (boss ? 1 : 0);
  const section = Math.floor(step / 128) % 4;
  const events: ScoreEvent[] = [];
  const add = (instrument: ScoreEvent["instrument"], note: number, duration: number, volume: number, pan = 0, delay = 0) => events.push({ instrument, note, duration, volume, pan, delay });
  const finale = songIndex === 5; // Warsaw: pompous, dark, relentless
  const gallop = boss || finale || songIndex === 2 || section === 2;
  if (pos % 4 === 0 || (gallop ? pos % 4 >= 2 : pos % 4 === 2)) {
    const note = root + (pos === 14 ? 7 : pos === 15 ? 6 : 0);
    add("guitar", note, dt * (pos % 4 === 0 ? 1.35 : 0.65), 0.16, -0.65);
    add("guitar", note + 7, dt * 0.8, 0.1, 0.65, 0.009);
    add("bass", note - 12, dt * 0.9, 0.23);
  }
  if (section !== 0 || bar >= 4 || songIndex === 4 || finale || boss) {
    if (pos % 4 === 0 || (section === 3 && pos % 2 === 0)) {
      const idx = (bar * 2 + Math.floor(pos / 8)) % 16;
      const note = (song.melody[idx] ?? 64) + (boss ? 1 : 0) + (section === 3 ? 12 : 0);
      add("lead", note, dt * (section === 3 ? 1.7 : 3.2), 0.13, 0.12);
      add("lead", note, dt * 2.2, 0.026, -0.35, dt * 3);
    }
  }
  if (section === 1 && pos % 2 === 1) add("bell", root + 24 + ([0, 7, 12, 7][Math.floor(pos / 2) % 4] ?? 0), dt * 1.4, 0.04, pos % 4 === 1 ? -0.5 : 0.5);
  if (finale && pos % 8 === 0) { add("bell", root + 12, dt * 6, 0.07, -0.4); add("bell", root + 19, dt * 6, 0.05, 0.4); add("lead", root + 24, dt * 3, 0.05, 0); }
  if (finale && pos % 2 === 1) add("kick", 0, 0.16, 0.34);
  if (pos === 0 || pos === 8 || pos === 10 || (gallop && [2, 3, 6, 11, 14].includes(pos))) add("kick", 0, 0.2, 0.48);
  if (pos === 4 || pos === 12) { add("snare", 0, 0.24, 0.4); if (boss) add("clap", 0, 0.18, 0.12); }
  if (pos % 2 === 0) add("hat", 0, pos === 14 ? 0.18 : 0.055, pos % 4 === 0 ? 0.1 : 0.065, -0.25);
  if (bar === 7 && pos >= 13) { add("tom", 0, 0.17, 0.32, (pos - 14) * 0.4); if (pos % 2 === 1) add("snare", 0, 0.12, 0.23); }
  return events;
}