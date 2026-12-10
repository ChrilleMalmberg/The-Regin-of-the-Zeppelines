import type { ShipId } from './config';

// Native artwork is painted on a doubled pixel grid; simulation remains unchanged.
export const RENDER_SCALE = 2;
export const METAL = ['#11151d', '#303c48', '#526674', '#7f939f', '#bdd2d8', '#edf7ec'];
export const FIRE = ['#fffce9', '#ffeaa0', '#ffc44e', '#ff862a', '#e64221', '#8c2930'];
export const impactProfile = (boss: boolean, heavy: boolean) => ({
  sparks: boss ? 18 : 7,
  fireballs: boss ? (heavy ? 3 : 2) : (heavy ? 1 : 0),
  pitch: boss ? (heavy ? 95 : 180) : (heavy ? 280 : 620),
  duration: boss ? 0.22 : 0.07,
});

const cache = new Map<string, HTMLCanvasElement>();
function artwork(id: ShipId, enemy: boolean, large: boolean) {
  const key = `${id}-${enemy}-${large}`;
  const cached = cache.get(key); if (cached) return cached;
  const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 120;
  const c = canvas.getContext('2d'); if (!c) return canvas;
  c.scale(2, 2); c.translate(60, 30);
  const poly = (points: number[][], fill: string | CanvasGradient) => {
    c.beginPath(); points.forEach(([x, y], i) => { if (x === undefined || y === undefined) return; if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = METAL[0] ?? ''; c.lineWidth = 0.6; c.stroke();
  };
  const shade = (top: number, bottom: number, colors: string[]) => {
    const g = c.createLinearGradient(0, top, 0, bottom); colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col)); return g;
  };
  if (id === 'de') {
    const rx = large ? 46 : 24, ry = large ? 15 : 8;
    poly([[-rx + 8, -ry], [rx - 10, -ry], [rx, -3], [rx, 3], [rx - 10, ry], [-rx + 8, ry], [-rx, 3], [-rx, -3]], shade(-ry, ry, enemy ? METAL : ['#2a0a0c', '#7a1418', '#c0262c', '#e04a44', '#f2d9d0', '#ffffff']));
    c.save(); c.beginPath(); c.ellipse(0, 0, rx - 1, ry, 0, 0, Math.PI * 2); c.clip();
    for (let k = -rx; k < rx; k += large ? 7 : 5) {
      c.fillStyle = '#26313c'; c.fillRect(k, -ry, 0.5, ry * 2); c.fillStyle = '#d5e3d9'; c.fillRect(k + 0.5, -ry, 0.5, ry * 2);
      for (let yy = -ry + 3; yy < ry; yy += 4) { c.fillStyle = '#d2ded5'; c.fillRect(k + 2, yy, 0.5, 0.5); }
    }
    if (enemy) { c.fillStyle = '#99282e'; c.fillRect(-rx, 2, rx * 2, 2); c.fillStyle = '#df6650'; c.fillRect(-rx, 2, rx * 2, 0.5); }
    else { c.fillStyle = '#f4f1ea'; c.beginPath(); c.arc(0, 0, ry * 0.55, 0, Math.PI * 2); c.fill(); c.fillStyle = '#111111'; c.fillRect(-ry * 0.3, -0.7, ry * 0.6, 1.4); c.fillRect(-0.7, -ry * 0.3, 1.4, ry * 0.6); c.fillStyle = '#111'; c.fillRect(-rx, ry - 2, rx * 2, 1); }
    c.restore();
    poly([[-rx, -2], [-rx - 5, -12], [-rx + 4, -9], [-rx + 7, -2]], shade(-12, 0, METAL));
    poly([[-rx, 2], [-rx - 5, 11], [-rx + 4, 8], [-rx + 7, 2]], shade(0, 12, METAL));
    const w = large ? 27 : 15;
    poly([[-w / 2, ry - 1], [w / 2, ry - 1], [w / 2 + 2, ry + 5], [-w / 2 + 1, ry + 5]], shade(ry, ry + 5, ['#d7ba65', '#8e743e', '#352e29']));
    for (let k = -w / 2 + 2; k < w / 2; k += 4) { c.fillStyle = '#152c3b'; c.fillRect(k, ry + 1, 2.5, 2); c.fillStyle = '#8ee3ea'; c.fillRect(k, ry + 1, 2.5, 0.5); }
    c.fillStyle = '#bacad0'; c.fillRect(w / 2, ry + 2, 8, 1); c.fillStyle = '#1a2028'; c.fillRect(w / 2 + 7, ry + 2, 1, 1);
  } else {
    const us = id === 'us', length = large ? 22 : (us ? 18 : 15);
    const cols = enemy ? ['#b7c6b7', '#788679', '#47554f', '#26353b'] : us ? ['#6f8fd0', '#2f4f9a', '#1c2f6a', '#0c1638'] : ['#5d82c8', '#2a4a92', '#183064', '#0b1636'];
    poly([[-length + 3, 0], [-length - 2, -10], [-length + 4, -9], [-length + 8, 0]], shade(-10, 3, cols));
    poly([[-8, 0], [-12, -9], [-4, -10], [7, 0]], shade(-10, 5, cols));
    poly([[-length, -3], [length - 5, -3], [length + 2, 0], [length - 5, 4], [-length, 3]], shade(-4, 4, cols));
    poly([[-3, 1], [-13, 10], [-5, 11], [7, 2]], shade(1, 11, cols));
    c.fillStyle = enemy ? '#cad7cf' : '#c8202a'; c.fillRect(-length + 2, 2.5, length * 2 - 8, enemy ? 0.5 : 1);
    if (!enemy) { c.fillStyle = '#f4f1ea'; c.fillRect(-length + 2, 1.5, length * 2 - 8, 1); }
    for (let k = -length + 3; k < length - 4; k += 4) { c.fillStyle = '#293a35'; c.fillRect(k, -2, 0.5, 4); c.fillStyle = '#e1dac0'; c.fillRect(k + 1, -1, 0.5, 0.5); }
    poly([[1, -3], [3, -6], [8, -5], [10, -2]], shade(-6, -2, ['#eef7e0', '#73c2d6', '#203c55']));
    c.fillStyle = '#e3f5e8'; c.fillRect(4, -5, 3, 0.5); c.fillStyle = '#2a3a3e'; c.fillRect(6, -5, 0.5, 3);
    c.fillStyle = enemy ? '#253c69' : '#10205a'; c.beginPath(); c.arc(-7, 3, 2, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#e9eadc'; c.beginPath(); c.arc(-7, 3, 1.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = enemy ? '#20252b' : us ? '#f4f1ea' : '#c8202a'; c.beginPath(); c.arc(-7, 3, 0.8, 0, Math.PI * 2); c.fill();
    if (us || large) {
      for (const yy of [5, -6]) { poly([[-10, yy], [2, yy], [5, yy + 2], [-10, yy + 3]], shade(yy, yy + 3, METAL)); c.fillStyle = '#17202b'; c.fillRect(-10, yy + 1, 2, 1); }
    }
    c.fillStyle = '#d5a647'; c.fillRect(length - 1, -1.5, 3, 3);
  }
  cache.set(key, canvas); return canvas;
}

export function drawCraft(c: CanvasRenderingContext2D, id: ShipId, x: number, y: number, t: number, enemy = false, large = false) {
  c.save(); c.translate(x, y); if (enemy) c.scale(-1, 1);
  c.drawImage(artwork(id, enemy, large), -60, -30, 120, 60);
  if (id === 'uk' || enemy && id === 'us') {
    const tip = large ? 25 : 18;
    c.strokeStyle = '#c5d7d9'; c.globalAlpha *= 0.6; c.lineWidth = 0.6;
    c.beginPath(); c.ellipse(tip, 0, 1.4, 5 + Math.sin(t * 1.6) * 3, 0, 0, Math.PI * 2); c.stroke();
  } else if (id === 'us') {
    const flicker = 2 + Math.sin(t * 2) * 1.5;
    for (const [color, length, height] of [['#e04e2b', 8 + flicker, 2.5], ['#ffcd63', 5 + flicker, 1.5], ['#ecfcf7', 3, 0.5]] as const) {
      c.fillStyle = color; c.beginPath(); c.moveTo(-18, -1); c.lineTo(-18 - length, 0); c.lineTo(-18, height); c.fill();
    }
  }
  c.restore();
}