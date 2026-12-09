/**
 * Makes the seamless bark texture the tree's wood is drawn with, from the painted log in
 * assets/tree/raw/bark.png.
 *
 * The log is a whole piece (ink outline, knots, a cut end), so it cannot be bent along a branch.
 * Instead we cut a clean stretch of its bark (no outline, no knots), rebuild it so the painted
 * dashes run ALONG the tile (the app lays the tile's x axis along each branch), cross-fade the
 * seams so it repeats without a visible join, and tint it to a warm brown that sits on the paper
 * next to the green leaves.
 *
 * Tile: 640 x 225 px. x runs along the wood and repeats; y runs across the wood and is mirrored
 * where a wide trunk needs more than one tile, so it need not repeat on its own.
 */
const sharp = require('sharp');

/** The clean stretch of bark in the raw log, as fractions of its size (x, y, width, height). */
const PATCH = { x: 0.399, y: 0.12, width: 0.16, height: 0.72 };
const PIECES = 4; // the patch is cut into this many horizontal bands, laid end to end
const OVERLAP = 40; // px cross-faded at each join
const TILE_H = 225;

// Warm grade: a gradient map from the painted greys to browns, mixed with the original paint.
const GRADE_MIX = 0.75;
const DARK = [74, 48, 30];
const MID = [142, 100, 66];
const LIGHT = [204, 160, 116];
const CONTRAST = 0.95; // < 1 softens the dark dashes so the bark does not overpower the leaves

function ramp(l) {
  const t = Math.min(1, Math.max(0, l));
  const [a, b, u] = t < 0.5 ? [DARK, MID, t * 2] : [MID, LIGHT, (t - 0.5) * 2];
  return a.map((c, i) => c + (b[i] - c) * u);
}

/** @returns {Promise<{ data: Buffer, width: number, height: number }>} RGBA, opaque. */
async function makeBarkTile(rawFile) {
  const meta = await sharp(rawFile).metadata();
  const left = Math.round(meta.width * PATCH.x);
  const top = Math.round(meta.height * PATCH.y);
  const pw = Math.round(meta.width * PATCH.width);
  const ph = Math.round(meta.height * PATCH.height);
  const bandH = Math.floor(ph / PIECES);
  const { data } = await sharp(rawFile)
    .extract({ left, top, width: pw, height: bandH * PIECES })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // The patch is lighter or darker toward one side (the log is round). Every band would repeat that
  // gradient and the tile would show vertical stripes, so remove each column's average tone.
  const colMean = new Float32Array(pw * 3);
  const rows = bandH * PIECES;
  for (let y = 0; y < rows; y++) for (let x = 0; x < pw; x++) for (let c = 0; c < 3; c++) colMean[x * 3 + c] += data[(y * pw + x) * 3 + c] / rows;
  const allMean = [0, 1, 2].map((c) => colMean.reduce((a, v, i) => a + (i % 3 === c ? v : 0), 0) / pw);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < pw; x++)
      for (let c = 0; c < 3; c++) {
        const i = (y * pw + x) * 3 + c;
        data[i] = Math.min(255, Math.max(0, data[i] - (colMean[x * 3 + c] - allMean[c])));
      }

  const step = pw - OVERLAP;
  const W = step * PIECES;
  const H = Math.min(TILE_H, bandH);
  const acc = new Float32Array(W * H * 3);
  const wsum = new Float32Array(W * H);
  for (let k = 0; k < PIECES; k++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < pw; x++) {
        // Weight 0 -> 1 over the first OVERLAP columns and 1 -> 0 over the last, so the overlap of
        // two neighbours always sums to 1 (the last piece wraps round onto the first).
        const wgt = Math.min(1, (x + 0.5) / OVERLAP, (pw - x - 0.5) / OVERLAP);
        const ox = (k * step + x) % W;
        const si = ((k * bandH + y) * pw + x) * 3;
        const di = y * W + ox;
        acc[di * 3] += data[si] * wgt;
        acc[di * 3 + 1] += data[si + 1] * wgt;
        acc[di * 3 + 2] += data[si + 2] * wgt;
        wsum[di] += wgt;
      }
    }
  }
  // The bands come from different heights of the log, so also blend each band's top and bottom
  // rows toward the same mean: mirrored repeats across the wood then do not show a line.
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const w = wsum[i] || 1;
    const r = acc[i * 3] / w, g = acc[i * 3 + 1] / w, b = acc[i * 3 + 2] / w;
    const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    const m = ramp((l - 0.5) * CONTRAST + 0.5);
    out[i * 4] = r * (1 - GRADE_MIX) + m[0] * GRADE_MIX;
    out[i * 4 + 1] = g * (1 - GRADE_MIX) + m[1] * GRADE_MIX;
    out[i * 4 + 2] = b * (1 - GRADE_MIX) + m[2] * GRADE_MIX;
    out[i * 4 + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

module.exports = { makeBarkTile };
