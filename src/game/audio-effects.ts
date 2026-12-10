import type { ShipId } from "./config";

export type ImpactSound = { duration: number; bodyHz: number; body: number; crack: number; metal: number; decay: number; gain: number };
export const GUN_SOUNDS: Record<ShipId, ImpactSound> = {
  uk: { duration: 0.14, bodyHz: 155, body: 0.85, crack: 0.78, metal: 0.14, decay: 0.032, gain: 0.6 },
  us: { duration: 0.21, bodyHz: 118, body: 1, crack: 0.86, metal: 0.2, decay: 0.052, gain: 0.66 },
  de: { duration: 0.31, bodyHz: 82, body: 1.12, crack: 0.92, metal: 0.23, decay: 0.079, gain: 0.73 },
};
export const SHIP_CRASH: ImpactSound = { duration: 0.6, bodyHz: 72, body: 1.25, crack: 1, metal: 0.9, decay: 0.14, gain: 0.85 };
export const ENEMY_GUN: ImpactSound = { duration: 0.13, bodyHz: 190, body: 0.65, crack: 0.9, metal: 0.25, decay: 0.027, gain: 0.23 };
export const HOMING_LAUNCH: ImpactSound = { duration: 0.48, bodyHz: 105, body: 1.15, crack: 0.9, metal: 0.4, decay: 0.1, gain: 0.8 };
export const HOMING_EXPLOSION: ImpactSound = { duration: 1.25, bodyHz: 48, body: 1.45, crack: 1.2, metal: 1.05, decay: 0.28, gain: 1 };
export function hitSound(boss: boolean, heavy: boolean): ImpactSound {
  return boss
    ? { duration: heavy ? 0.52 : 0.38, bodyHz: heavy ? 65 : 88, body: heavy ? 1.25 : 1.1, crack: 0.9, metal: 0.68, decay: heavy ? 0.13 : 0.095, gain: heavy ? 0.8 : 0.72 }
    : { duration: heavy ? 0.24 : 0.15, bodyHz: heavy ? 145 : 210, body: 0.55, crack: 0.65, metal: 0.27, decay: 0.038, gain: 0.38 };
}

// Original saturated FM/PSG-style percussion: bass slam, wide crack, steel ring.
// Cached PCM avoids piling up oscillators during rapid fire and multi-hit bosses.
export function renderImpact(p: ImpactSound, rate = 22050): Float32Array {
  const out = new Float32Array(Math.ceil(p.duration * rate));
  let seed = 9173, low = 0, phase = 0;
  const alpha = 1 - Math.exp(-2 * Math.PI * 1050 / rate);
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += alpha * (noise - low);
    const envelope = Math.exp(-t / p.decay);
    phase += 2 * Math.PI * p.bodyHz * (0.52 + 1.1 * Math.exp(-t / 0.014)) / rate;
    const body = Math.sin(phase + Math.sin(phase * 1.51) * 0.85 * Math.exp(-t / 0.018));
    const crack = noise * Math.exp(-t / 0.007) + low * 1.8 * Math.exp(-t / (p.decay * 0.7));
    const steel = (Math.sin(t * 2 * Math.PI * 437) + Math.sin(t * 2 * Math.PI * 713) * 0.55 + Math.sin(t * 2 * Math.PI * 1193) * 0.25) * Math.exp(-t / (p.decay * 1.4));
    const sample = body * p.body * envelope + crack * p.crack + steel * p.metal;
    const fade = Math.min(1, i / 12, (out.length - i - 1) / 160);
    out[i] = Math.round(Math.tanh(sample * 1.7) * 0.92 * fade * 511) / 511;
  }
  return out;
}