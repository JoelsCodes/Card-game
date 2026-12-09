#!/usr/bin/env node
/**
 * Turns hand-made tree art in assets/tree/raw/ into the images the app draws.
 *
 *   node scripts/process-tree-art.js            (from every-fig/)
 *
 * For each recognised file in raw/ (see RAW below, and assets/tree/README.md):
 *   1. The plain white background becomes transparent with soft edges. (Art that already has a
 *      real transparent background, at least 5% fully clear, keeps its own transparency instead.) Each pixel is "unmixed"
 *      from the paper colour, so a pale watercolor wash becomes a pale, see-through wash and no
 *      white halo is left around edges. Wood (trunk, branches, tip) is made solid inside its
 *      outline so branches can tuck behind it.
 *      Soft edge pixels have the white unmixed from their colour, and the edge is pulled in by about
 *      1 pixel of the 3x export and feathered by the same, so no pale fringe shows on dark.
 *   2. Empty space around the drawing is trimmed.
 *   3. It is fitted into its frame by the piece's convention (leaf stem at the left middle, fig stem
 *      at the top centre, grass standing on the bottom centre, wood filling its band) and written
 *      to assets/tree/art/ at 2x and 3x the README sizes (name@2x.png, name@3x.png). Phones pick
 *      the one for their screen. The web build always asks for the plain name, so name.png is
 *      written too: a copy of the 2x image (the app draws by size, not pixels, so that is safe).
 * Paper stays opaque (it is the background: no removal, no trimming). The ground keeps its whole
 * frame (no trimming, so its wash still fades out softly) but its white is removed like the
 * other pieces: an opaque ground would show as a white box on the tiled paper.
 *
 * Then it rewrites src/tree/art.generated.ts, which tells the app which real pieces exist; for
 * anything without a real version the app keeps drawing the placeholder.
 * assets/tree/art/ is rebuilt from raw/ every run: remove a raw file and its output goes too.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { makeBarkTile } = require('./bark-tile');

const ROOT = path.join(__dirname, '..');
const RAW = path.join(ROOT, 'assets', 'tree', 'raw');
const OUT = path.join(ROOT, 'assets', 'tree', 'art');
const MANIFEST = path.join(ROOT, 'src', 'tree', 'art.generated.ts');
const SCALES = [2, 3];
const EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff'];

/**
 * Every piece the app can use. `raw` matches the file name in raw/ (lower case, without the
 * extension; "_" or "-" both work). Sizes are the 1x sizes in assets/tree/README.md.
 */
const PIECES = [
  { slot: 'leaves', raw: /^leaf-?([1-5])$/, out: (n) => `leaf_${n}`, w: 128, h: 128, fit: 'leaf', wood: false },
  { slot: 'figs', raw: /^fig-?([1-5])$/, out: (n) => `fig_${n}`, w: 128, h: 128, fit: 'fig', wood: false },
  { slot: 'grass', raw: /^grass-?([1-3])$/, out: (n) => `grass_${n}`, w: 128, h: 128, fit: 'grass', wood: false },
  { slot: 'clusters', raw: /^cluster-?([1-3])$/, out: (n) => `foliage_cluster_${n}`, w: 256, h: 256, fit: 'center', wood: false },
  { slot: 'trunkStages', raw: /^trunk-?([1-5])$/, out: (n) => `trunk_stage_${n}`, w: 384, h: 1024, fit: 'fill', wood: true },
  { slot: 'segments', raw: /^branch-?([1-6])$/, out: (n) => `branch_segment_${n}`, w: 512, h: 96, fit: 'band', wood: true },
  { slot: 'tip', raw: /^branch-?tip$/, out: () => 'branch_tip', w: 192, h: 96, fit: 'band', wood: true },
  { slot: 'ground', raw: /^ground$/, out: () => 'ground', w: 768, h: 240, fit: 'frame', wood: false },
  { slot: 'paper', raw: /^paper$/, out: () => 'paper_texture', w: 512, h: 512, fit: 'tile' },
];
/** Slots with a fixed number of places (missing ones fall back to the placeholder, one by one). */
const FIXED = { trunkStages: 5, segments: 6, grass: 3, clusters: 3 };
const SINGLE = ['tip', 'ground', 'paper'];

// Placement conventions (1x pixels), matching ART_METRICS in src/tree/art.ts.
const FIG_TOP = 4; // fig stem at (64, 4)
const GRASS_BASE = 124; // grass stands on (64, 124)
const WOOD_BAND = 0.6; // wood fills the middle 60% of segment and tip images

// Background removal tuning (0..1 darkness against the paper).
const NOISE = 0.025; // paper grain and scanner noise below this is cleared
// Wood is made solid inside its outline: paper reachable from the image's edge through pixels
// lighter than this stays soft (the outside of the ink line and any soft wash); what the line
// encloses (bark, pale highlights) becomes opaque.
const OUTLINE = 0.5;

// Pieces whose paint is cut off at the ink outline (raw names). Their generator painted an opaque
// pale band outside the line that shows as a rim on dark backgrounds. Every other piece keeps its
// soft bleed past the ink, which is part of the look.
const CUT_AT_INK = ['fig-2', 'fig-4', 'fig-5'];
const INK = 90; // a pixel is ink when all its channels are below this (and it is mostly opaque)

const NOTES = {};

/** raw/bark.png is not a piece to bend: it is cut into a seamless bark tile (scripts/bark-tile.js). */
const BARK_RAW = /^bark$/;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** The paper colour of a scan: the median of its border pixels (handles slightly off-white paper). */
function paperColour(px, w, h) {
  const r = [], g = [], b = [];
  const take = (x, y) => {
    const i = (y * w + x) * 3;
    r.push(px[i]); g.push(px[i + 1]); b.push(px[i + 2]);
  };
  const step = Math.max(1, Math.floor((w + h) / 2000));
  for (let x = 0; x < w; x += step) { take(x, 0); take(x, h - 1); }
  for (let y = 0; y < h; y += step) { take(0, y); take(w - 1, y); }
  const med = (a) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)];
  // Never treat a dark border as "paper": the drawing may touch the edge.
  return [Math.max(med(r), 200), Math.max(med(g), 200), Math.max(med(b), 200)];
}

/**
 * White to transparent. Each pixel c is taken as paint over paper P: c = a·o + (1 − a)·P, with the
 * least opacity a that explains it; o is the paint's own colour. Composited back over paper this
 * gives the original exactly, so soft watercolor edges keep their softness and lose their white.
 */
function removePaper(px, w, h, wood) {
  const P = paperColour(px, w, h);
  const n = w * h;
  const out = Buffer.alloc(n * 4);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let a = 0;
    for (let k = 0; k < 3; k++) {
      const c = px[i * 3 + k];
      if (c < P[k]) a = Math.max(a, (P[k] - c) / P[k]);
    }
    alpha[i] = a;
  }
  // Wood: everything inside the outline is solid. Paper and soft wash reachable from the image's
  // edge without crossing ink stay soft; anything enclosed (pale highlights in the bark) is wood.
  let outside = null;
  if (wood) {
    outside = new Uint8Array(n);
    const stack = [];
    const push = (i) => {
      if (!outside[i] && alpha[i] < OUTLINE) { outside[i] = 1; stack.push(i); }
    };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
  }
  for (let i = 0; i < n; i++) {
    const a0 = alpha[i];
    const solid = wood && !outside[i];
    if (solid) {
      for (let k = 0; k < 3; k++) out[i * 4 + k] = px[i * 3 + k];
      out[i * 4 + 3] = 255;
      continue;
    }
    if (a0 <= NOISE) continue; // fully transparent
    for (let k = 0; k < 3; k++) {
      const c = px[i * 3 + k] / 255;
      const p = P[k] / 255;
      out[i * 4 + k] = Math.round(clamp01((c - (1 - a0) * p) / a0) * 255);
    }
    // Fade the last bit of grain out smoothly instead of cutting it off.
    const ramp = a0 < 2 * NOISE ? (a0 - NOISE) / NOISE : 1;
    out[i * 4 + 3] = Math.round(a0 * ramp * 255);
  }
  return out;
}

/**
 * For art that already comes with a real transparent background (e.g. from an image generator):
 * keep its own alpha and colours, which are cleaner than unmixing them from white would be.
 * Wood is still made solid inside its outline.
 */
function keepAlpha(rgba, w, h, wood) {
  const out = Buffer.from(rgba);
  if (!wood) return out;
  const n = w * h;
  const outside = new Uint8Array(n);
  const stack = [];
  const push = (i) => {
    if (!outside[i] && out[i * 4 + 3] < OUTLINE * 255) { outside[i] = 1; stack.push(i); }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < n - w) push(i + w);
  }
  for (let i = 0; i < n; i++) if (!outside[i]) out[i * 4 + 3] = 255;
  return out;
}

/**
 * Undoes the white the image generator blended into soft edge pixels: for every partly transparent
 * pixel, colour = (pixel - (1 - alpha) * white) / alpha, so the edge carries paint colour, not
 * paint mixed with white (which shows as a pale rim on a dark background).
 */
function unmixWhite(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    if (a <= 0 || a >= 1) continue;
    for (let k = 0; k < 3; k++) rgba[i + k] = Math.round(clamp01((rgba[i + k] / 255 - (1 - a)) / a) * 255);
  }
  return rgba;
}

/** Separable min (erode) or box-mean (blur) over a (2r+1)² square of a w×h float array. */
function filter2(src, w, h, r, kind, pad = 0) {
  const pass = (a, horizontal) => {
    const out = new Float32Array(a.length);
    const len = horizontal ? w : h, lines = horizontal ? h : w;
    for (let line = 0; line < lines; line++)
      for (let p = 0; p < len; p++) {
        let v = kind === 'min' ? Infinity : 0, count = 0;
        for (let d = -r; d <= r; d++) {
          const q = p + d;
          // Outside the image counts as `pad` (clear by default, so edges touching the border erode too).
          const x = q < 0 || q >= len ? pad : a[horizontal ? line * w + q : q * w + line];
          if (kind === 'min') v = Math.min(v, x);
          else { v += x; count++; }
        }
        out[horizontal ? line * w + p : p * w + line] = kind === 'min' ? v : v / count;
      }
    return out;
  };
  return pass(pass(src, true), false);
}

/**
 * Shrinks the alpha edge inward by r pixels, then feathers it by r pixels, so no pale fringe
 * is left but the watercolor edge stays soft. Never makes a pixel more opaque than it was.
 */
function tightenEdge(rgba, w, h, r) {
  const n = w * h;
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = rgba[i * 4 + 3];
  const soft = filter2(filter2(alpha, w, h, r, 'min'), w, h, r, 'mean');
  for (let i = 0; i < n; i++) {
    const a = Math.round(Math.min(soft[i], alpha[i]));
    rgba[i * 4 + 3] = a;
    if (a === 0) rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 0;
  }
  return rgba;
}

/** True when an image has a real transparent background (at least 5% of it fully clear). */
function hasOwnAlpha(rgba, w, h) {
  let clear = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 10) clear++;
  return clear >= 0.05 * w * h;
}

/** Bounding box of the visible drawing. */
function trimBox(rgba, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (rgba[(y * w + x) * 4 + 3] > 6) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Where the trimmed drawing goes in a W×H frame (all in output pixels). */
function placement(piece, s, W, H, cw, ch) {
  const contain = (bw, bh) => {
    const k = Math.min(bw / cw, bh / ch);
    return { w: Math.max(1, Math.round(cw * k)), h: Math.max(1, Math.round(ch * k)) };
  };
  switch (piece.fit) {
    case 'leaf': { // stem at the left middle, pointing right
      const z = contain(W, H);
      return { ...z, x: 0, y: Math.round((H - z.h) / 2) };
    }
    case 'fig': { // stem at the top centre, hanging down
      const top = FIG_TOP * s;
      const z = contain(W, H - top);
      return { ...z, x: Math.round((W - z.w) / 2), y: top };
    }
    case 'grass': { // standing on the bottom centre
      const base = GRASS_BASE * s;
      const z = contain(W, base);
      return { ...z, x: Math.round((W - z.w) / 2), y: base - z.h };
    }
    case 'center': {
      const z = contain(W, H);
      return { ...z, x: Math.round((W - z.w) / 2), y: Math.round((H - z.h) / 2) };
    }
    case 'frame': // the ground: the whole image, stretched to its frame
    case 'fill': // the trunk fills its frame (roots at the bottom edge, top cut flat at the top)
      return { w: W, h: H, x: 0, y: 0 };
    case 'band': { // wood runs edge to edge through the middle 60%
      const bh = Math.round(H * WOOD_BAND);
      return { w: W, h: bh, x: 0, y: Math.round((H - bh) / 2) };
    }
    default:
      throw new Error(`no placement for ${piece.fit}`);
  }
}

/**
 * Clears the paint outside the ink outline. The outline (thickened by `gap` pixels, so small breaks
 * in a loose line are closed) is a wall; everything reachable from the image's edge without crossing
 * it becomes transparent. The edge left behind is softened afterwards by tightenEdge.
 */
function cutAtInk(rgba, w, h, gap) {
  const n = w * h;
  const free = new Float32Array(n); // 1 where not ink
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    free[i] = rgba[p + 3] > 128 && rgba[p] < INK && rgba[p + 1] < INK && rgba[p + 2] < INK ? 0 : 1;
  }
  const open = filter2(free, w, h, gap, 'min', 1); // 0 within `gap` of any ink (beyond the image is not ink)
  const outside = new Uint8Array(n);
  const stack = [];
  const push = (i) => {
    if (!outside[i] && open[i] > 0) { outside[i] = 1; stack.push(i); }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < n - w) push(i + w);
  }
  let cut = 0;
  for (let i = 0; i < n; i++)
    if (outside[i] && rgba[i * 4 + 3]) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = rgba[i * 4 + 3] = 0; cut++; }
  return cut;
}

async function processPiece(file, piece, outName) {
  const src = sharp(file).rotate(); // respect camera/scanner orientation
  const written = [];
  if (piece.fit === 'tile') {
    const flat = src.flatten({ background: '#ffffff' }).removeAlpha();
    for (const s of SCALES) {
      const W = piece.w * s, H = piece.h * s;
      let img;
      if (piece.fit === 'tile') {
        // Resize a 3×3 tiling and keep the middle, so the tile stays seamless after resampling.
        const { data, info } = await flat.clone().raw().toBuffer({ resolveWithObject: true });
        const big = await sharp({ create: { width: info.width * 3, height: info.height * 3, channels: 3, background: '#fff' } })
          .composite([0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => ({ input: data, raw: info, left: i * info.width, top: j * info.height }))))
          .raw()
          .toBuffer({ resolveWithObject: true });
        img = sharp(big.data, { raw: big.info }).resize(W * 3, H * 3, { fit: 'fill', kernel: 'lanczos3' }).extract({ left: W, top: H, width: W, height: H });
      }
      const dest = path.join(OUT, `${outName}@${s}x.png`);
      await img.png({ compressionLevel: 9 }).toFile(dest);
      written.push(dest);
    }
    return { written, warnings: [] };
  }

  // Art with its own transparent background keeps it; art on white has the white removed.
  const own = await src.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let rgba, info;
  if (hasOwnAlpha(own.data, own.info.width, own.info.height)) {
    info = own.info;
    rgba = unmixWhite(keepAlpha(own.data, info.width, info.height, piece.wood));
  } else {
    const flat = await src.flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    info = flat.info;
    rgba = removePaper(flat.data, info.width, info.height, piece.wood);
  }
  // The ground keeps its whole frame (its wash fades out to the edges); everything else is trimmed.
  let box = piece.fit === 'frame' ? { left: 0, top: 0, width: info.width, height: info.height } : trimBox(rgba, info.width, info.height);
  if (box && piece.fit !== 'frame') {
    // Edge clean-up: about 1 pixel of the largest export, measured in source pixels.
    const S = SCALES[SCALES.length - 1];
    const at = placement(piece, S, piece.w * S, piece.h * S, box.width, box.height);
    const r = Math.max(1, Math.round(box.width / at.w));
    if (CUT_AT_INK.includes(path.basename(file, path.extname(file)).toLowerCase().replace(/_/g, '-')))
      cutAtInk(rgba, info.width, info.height, 2 * r);
    tightenEdge(rgba, info.width, info.height, r);
    box = trimBox(rgba, info.width, info.height);
  }
  if (!box) return { written, warnings: [`${path.basename(file)}: nothing drawn (it is all white), skipped`] };
  const cut = await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(box).png().toBuffer();
  const warnings = [];
  for (const s of SCALES) {
    const W = piece.w * s, H = piece.h * s;
    const at = placement(piece, s, W, H, box.width, box.height);
    if (s === SCALES[SCALES.length - 1] && (box.width < at.w * 0.9 || box.height < at.h * 0.9))
      warnings.push(`${path.basename(file)}: the drawing is ${box.width}x${box.height} px after trimming but is shown at up to ${at.w}x${at.h}; draw or scan it larger to keep it crisp`);
    const layer = await sharp(cut).resize(at.w, at.h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
    const dest = path.join(OUT, `${outName}@${s}x.png`);
    await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: layer, left: at.x, top: at.y }])
      .png({ compressionLevel: 9 })
      .toFile(dest);
    written.push(dest);
  }
  return { written, warnings };
}

/** The plain name (web, and 1x screens) gets the 2x pixels. */
function writeBase(outName) {
  fs.copyFileSync(path.join(OUT, `${outName}@2x.png`), path.join(OUT, `${outName}.png`));
}

function writeManifest(real) {
  const req = (name) => `require('../../assets/tree/art/${name}.png')`;
  const list = (slot) => {
    const items = real[slot] ?? [];
    if (FIXED[slot]) {
      const arr = Array.from({ length: FIXED[slot] }, (_, i) => items.find((x) => x.n === i + 1));
      return `[${arr.map((x) => (x ? req(x.name) : 'null')).join(', ')}]`;
    }
    return `[${items.sort((a, b) => a.n - b.n).map((x) => req(x.name)).join(', ')}]`;
  };
  const one = (slot) => (real[slot]?.[0] ? req(real[slot][0].name) : 'null');
  const body = `// GENERATED by scripts/process-tree-art.js from assets/tree/raw/. Do not edit by hand: run the script.
// Real (hand-made) tree art that exists. null / empty = keep drawing the placeholder.
/* eslint-disable */
export const REAL_ART: {
  trunkStages: (number | null)[];
  segments: (number | null)[];
  tip: number | null;
  /** Seamless bark texture: the wood (trunk, branches, tips, roots) is drawn from it. */
  bark: number | null;
  leaves: number[];
  figs: number[];
  clusters: (number | null)[];
  grass: (number | null)[];
  ground: number | null;
  paper: number | null;
} = {
  trunkStages: ${list('trunkStages')},
  segments: ${list('segments')},
  tip: ${one('tip')},
  bark: ${one('bark')},
  leaves: ${list('leaves')},
  figs: ${list('figs')},
  clusters: ${list('clusters')},
  grass: ${list('grass')},
  ground: ${one('ground')},
  paper: ${one('paper')},
};
`;
  fs.writeFileSync(MANIFEST, body);
}

async function main() {
  fs.mkdirSync(RAW, { recursive: true });
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const files = fs.readdirSync(RAW).filter((f) => !f.startsWith('.') && f !== 'README.md');
  const real = {};
  const warnings = [];
  const seen = new Map();
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    const key = path.basename(f, path.extname(f)).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '');
    if (!EXTS.includes(ext)) {
      warnings.push(`${f}: not an image this script reads (${EXTS.join(', ')}), skipped`);
      continue;
    }
    if (BARK_RAW.test(key)) {
      const tile = await makeBarkTile(path.join(RAW, f));
      const png = await sharp(tile.data, { raw: { width: tile.width, height: tile.height, channels: 4 } }).png().toBuffer();
      fs.writeFileSync(path.join(OUT, 'bark_tile.png'), png);
      (real.bark ??= []).push({ n: 1, name: 'bark_tile' });
      console.log(`  ${f.padEnd(18)} -> art/bark_tile.png (${tile.width}x${tile.height}, seamless)`);
      continue;
    }
    let match = null;
    for (const piece of PIECES) {
      const m = key.match(piece.raw);
      if (m) {
        match = { piece, n: m[1] ? Number(m[1]) : 1 };
        break;
      }
    }
    if (!match) {
      const why = NOTES[key.replace(/-?\d+$/, '')];
      warnings.push(`${f}: not a piece the app uses${why ? `: ${why}` : ''}; skipped (see assets/tree/README.md for the names)`);
      continue;
    }
    const outName = match.piece.out(match.n);
    if (seen.has(outName)) {
      warnings.push(`${f}: same piece as ${seen.get(outName)}, skipped`);
      continue;
    }
    seen.set(outName, f);
    const res = await processPiece(path.join(RAW, f), match.piece, outName);
    warnings.push(...res.warnings);
    if (res.written.length) {
      writeBase(outName);
      (real[match.piece.slot] ??= []).push({ n: match.n, name: outName });
      console.log(`  ${f.padEnd(18)} -> art/${outName}@2x.png, @3x.png`);
    }
  }
  writeManifest(real);
  const count = Object.values(real).reduce((a, l) => a + l.length, 0);
  console.log(`${count} piece(s) processed; src/tree/art.generated.ts updated.`);
  for (const w of warnings) console.warn(`warning: ${w}`);
  if (!count) console.log('assets/tree/raw/ has no recognised art: the app draws the placeholders.');
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { cutAtInk, CUT_AT_INK, removePaper, keepAlpha, hasOwnAlpha, unmixWhite, tightenEdge, trimBox, placement, PIECES };
