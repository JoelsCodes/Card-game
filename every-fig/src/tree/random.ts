// Small deterministic random helpers so the tree is drawn the same way every time.

/** 32-bit FNV-1a hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG: returns a function giving floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A stable 1-based version number in 1..count, from integers (e.g. a path's stored seed and a
 * leaf's place on it). Draws nothing from any rng, so it never shifts a layout.
 */
export function pickVersion(count: number, ...parts: number[]): number {
  return 1 + (hashParts(parts) % Math.max(1, count));
}

/**
 * Like pickVersion, but version i (1-based) is picked with chance weights[i-1] / sum. Versions
 * listed in `skip` are never picked. Draws nothing from any rng.
 */
export function pickWeighted(weights: number[], skip: number[], ...parts: number[]): number {
  const w = weights.map((x, i) => (skip.includes(i + 1) ? 0 : Math.max(0, x)));
  const total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return pickVersion(weights.length, ...parts);
  let u = (hashParts(parts) / 4294967296) * total;
  for (let i = 0; i < w.length; i++) {
    if (u < w[i]) return i + 1;
    u -= w[i];
  }
  return w.length - [...w].reverse().findIndex((x) => x > 0);
}

function hashParts(parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h ^= p >>> 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Random values for a fresh segment (used when the server does not pick them). */
export function newSegmentLook(variants: number, rand: () => number = Math.random) {
  return {
    segmentVariant: 1 + Math.floor(rand() * variants),
    segmentScale: 0.85 + rand() * 0.3,
    segmentAngle: rand() * 8 - 4,
  };
}
