// The false carrot: drawn like a carrot with a faint, slightly-off sheen sweeping
// across it, then it turns into a stink bug when the farmer gets close.
// Pure functions so they can be tested without p5.

// The sheen is a pale violet, a colour no real carrot has.
const SHEEN = [240, 225, 255];
const SHEEN_STRENGTH = 0.5;
const BAND_HALF_WIDTH = 0.14;

// Returns a copy of an RGBA pixel buffer with a diagonal highlight band centred at
// `position` (0 = top-left corner, 1 = bottom-right). Transparent pixels are left
// alone so the carrot's silhouette is exactly the real carrot's.
export function applySheen(rgba, width, height, position) {
  const out = new Uint8ClampedArray(rgba);
  const span = width + height - 2 || 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (out[i + 3] === 0) continue;
      const distance = Math.abs((x + y) / span - position);
      if (distance >= BAND_HALF_WIDTH) continue;
      const amount = (1 - distance / BAND_HALF_WIDTH) * SHEEN_STRENGTH;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(out[i + c] + (SHEEN[c] - out[i + c]) * amount);
    }
  }
  return out;
}

// The animation holds the carrot as players see it (carrot-1: the game's real carrots
// don't cycle frames) for PLAIN_FRAMES, then sweeps the band across it, and repeats.
export const PLAIN_FRAMES = 6;
export const SHEEN_SWEEP = [0.1, 0.35, 0.6, 0.85];
export const FRAME_DELAY = 24; // game frames per animation frame: a ~1.6s shimmer every ~4s

export function isWithin(a, b, radius) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= radius;
}
