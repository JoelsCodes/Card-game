#!/usr/bin/env node
/**
 * Draws PLACEHOLDER tree art into assets/tree/ using a headless browser canvas.
 * Real ink + watercolor art does not replace these files: it goes in assets/tree/raw/ and
 * scripts/process-tree-art.js turns it into assets/tree/art/ (see assets/tree/README.md).
 * Each piece without real art keeps drawing its placeholder from here.
 *
 * Usage: NODE_PATH=$(npm root -g) node scripts/make-placeholder-art.js
 * Never overwrites real art: placeholders.json records the hash of every placeholder
 * it wrote, and a file whose hash differs is left alone (unless you pass --force).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'assets', 'tree');
const FORCE = process.argv.includes('--force');

const SPECS = [
  ...[1, 2, 3, 4, 5].map((s) => ({ name: `trunk_stage_${s}.png`, w: 384, h: 1024, kind: 'trunk', stage: s })),
  ...[1, 2, 3, 4, 5, 6].map((v) => ({ name: `branch_segment_${v}.png`, w: 512, h: 96, kind: 'segment', variant: v })),
  { name: 'branch_tip.png', w: 192, h: 96, kind: 'tip' },
  ...[1, 2, 3].map((v) => ({ name: `leaf_${v}.png`, w: 128, h: 128, kind: 'leaf', variant: v })),
  ...[1, 2, 3].map((v) => ({ name: `foliage_cluster_${v}.png`, w: 256, h: 256, kind: 'cluster', variant: v })),
  { name: 'ground.png', w: 768, h: 240, kind: 'ground' },
  ...[1, 2, 3].map((v) => ({ name: `grass_${v}.png`, w: 128, h: 128, kind: 'grass', variant: v })),
  { name: 'fig.png', w: 128, h: 128, kind: 'fig' },
  { name: 'paper_texture.png', w: 512, h: 512, kind: 'paper' },
];

// Runs inside the browser.
function draw(spec) {
  const c = document.createElement('canvas');
  c.width = spec.w;
  c.height = spec.h;
  const g = c.getContext('2d');
  let seed = 1234 + spec.name.length * 97 + (spec.variant || 0) * 31 + (spec.stage || 0) * 7;
  const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const INK = 'rgba(52,40,30,';

  // Watercolor wash: several soft, jittered, low-alpha passes of the same shape.
  function wash(pathFn, color, passes = 5, spread = 3, blur = 2.5) {
    for (let i = 0; i < passes; i++) {
      g.save();
      g.filter = `blur(${blur}px)`;
      g.translate((R() - 0.5) * spread, (R() - 0.5) * spread);
      g.fillStyle = color;
      g.beginPath();
      pathFn();
      g.fill();
      g.restore();
    }
  }
  // Ink line: two slightly offset thin strokes read as a hand-drawn pen line.
  function ink(pathFn, width = 2, alpha = 0.85) {
    for (let i = 0; i < 2; i++) {
      g.save();
      g.translate((R() - 0.5) * 0.8, (R() - 0.5) * 0.8);
      g.strokeStyle = INK + (alpha * (i ? 0.55 : 1)) + ')';
      g.lineWidth = width * (i ? 0.6 : 1);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      pathFn();
      g.stroke();
      g.restore();
    }
  }
  const wobble = (amp) => (R() - 0.5) * amp;
  // Opaque base so overlapping pieces (segment joins, branch behind trunk) never show through.
  function solid(pathFn, color) {
    g.save();
    g.fillStyle = color;
    g.beginPath();
    pathFn();
    g.fill();
    g.restore();
  }

  if (spec.kind === 'paper') {
    g.fillStyle = '#fbf8f1';
    g.fillRect(0, 0, c.width, c.height);
    // Soft blotches and fibers, drawn wrapped so the tile repeats seamlessly.
    for (let i = 0; i < 70; i++) {
      const x = R() * c.width, y = R() * c.height, r = 20 + R() * 70;
      for (const ox of [-c.width, 0, c.width]) for (const oy of [-c.height, 0, c.height]) {
        const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grd.addColorStop(0, `rgba(222,210,186,${0.05 + R() * 0.05})`);
        grd.addColorStop(1, 'rgba(222,210,186,0)');
        g.fillStyle = grd;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
    for (let i = 0; i < 400; i++) {
      const x = R() * c.width, y = R() * c.height, a = R() * Math.PI, l = 3 + R() * 12;
      g.strokeStyle = `rgba(150,130,100,${0.05 + R() * 0.07})`;
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  }

  if (spec.kind === 'trunk') {
    // Trunk fills the image: flared roots at the bottom, tapering to ~40% at the top.
    const W = c.width, H = c.height, s = spec.stage;
    const top = W * 0.18, base = W * 0.36, flare = W * (0.44 + s * 0.012);
    const outline = (side) => {
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24; // 0 top .. 1 bottom
        let half = top + (base - top) * t;
        if (t > 0.86) half += (flare - base) * Math.pow((t - 0.86) / 0.14, 2);
        pts.push([W / 2 + side * (half + wobble(3 + s)), t * H]);
      }
      return pts;
    };
    const L = outline(-1), Rt = outline(1);
    const shape = () => {
      g.moveTo(L[0][0], 0);
      for (const p of L) g.lineTo(p[0], p[1]);
      for (const p of [...Rt].reverse()) g.lineTo(p[0], p[1]);
      g.closePath();
    };
    solid(shape, '#b39272');
    wash(shape, 'rgba(146,112,78,0.32)', 6, 4, 3);
    // Shadow side wash (right) and light side (left) for volume.
    wash(() => {
      g.moveTo(W / 2 + top * 0.2, 0);
      for (const p of Rt) g.lineTo(p[0] - 2, p[1]);
      g.lineTo(W / 2 + base * 0.2, H);
      g.closePath();
    }, 'rgba(92,66,44,0.18)', 4, 3, 4);
    // Soft light down the left side, fading out toward the roots.
    {
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, 'rgba(235,212,170,0.28)');
      grd.addColorStop(0.85, 'rgba(235,212,170,0.12)');
      grd.addColorStop(1, 'rgba(235,212,170,0)');
      g.save();
      g.filter = 'blur(6px)';
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(W / 2 - top * 0.7, 0);
      g.lineTo(W / 2 - top * 0.15, 0);
      g.lineTo(W / 2 - base * 0.25, H);
      g.lineTo(W / 2 - base * 0.8, H);
      g.closePath();
      g.fill();
      g.restore();
    }
    ink(() => { g.moveTo(L[0][0], L[0][1]); for (const p of L) g.lineTo(p[0], p[1]); }, 2.6);
    ink(() => { g.moveTo(Rt[0][0], Rt[0][1]); for (const p of Rt) g.lineTo(p[0], p[1]); }, 2.6);
    // Bark strokes: more and longer with each stage.
    const marks = 10 + s * 12;
    for (let i = 0; i < marks; i++) {
      const t = R() * 0.95, half = top + (base - top) * t;
      const x = W / 2 + (R() - 0.5) * half * 1.5, y = t * H, len = 20 + R() * (30 + s * 14);
      const sw = (6 + R() * 10) * (R() < 0.5 ? -1 : 1);
      ink(() => { g.moveTo(x, y); g.bezierCurveTo(x + sw, y + len * 0.33, x - sw, y + len * 0.66, x + wobble(6), y + len); }, 1 + R() * 0.8, 0.45);
    }
    // Roots
    for (let i = 0; i < 2 + s; i++) {
      const side = i % 2 ? 1 : -1, x0 = W / 2 + side * base * (0.3 + R() * 0.6);
      ink(() => { g.moveTo(x0, H * 0.9); g.quadraticCurveTo(x0 + side * 20, H * 0.97, x0 + side * (30 + R() * 30), H - 2); }, 1.6, 0.6);
    }
    // Ground wash at the foot.
    wash(() => g.ellipse(W / 2, H - 6, W * 0.48, 12, 0, 0, Math.PI * 2), 'rgba(120,140,90,0.10)', 3, 3, 4);
  }

  if (spec.kind === 'segment' || spec.kind === 'tip') {
    // Runs left (joins previous) to right (joins next), centered; thickness = 60% of height.
    const W = c.width, H = c.height, v = spec.variant || 1, tip = spec.kind === 'tip';
    const half0 = H * 0.3, half1 = tip ? 1.5 : H * 0.28;
    const n = 16, top = [], bot = [];
    const bend = (x) => Math.sin((x / W) * Math.PI * (1 + (v % 3))) * (v % 2 ? 3 : -3);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = t * W, half = half0 + (half1 - half0) * (tip ? Math.pow(t, 0.8) : t);
      const k = i === 0 || i === n ? 0 : 1;
      top.push([x, H / 2 + bend(x) - half + wobble(2) * k]);
      bot.push([x, H / 2 + bend(x) + half + wobble(2) * k]);
    }
    const shape = () => {
      g.moveTo(top[0][0], top[0][1]);
      for (const p of top) g.lineTo(p[0], p[1]);
      for (const p of [...bot].reverse()) g.lineTo(p[0], p[1]);
      g.closePath();
    };
    solid(shape, '#ad8b6a');
    wash(shape, 'rgba(140,106,74,0.34)', 5, 2, 1.6);
    wash(() => { for (const [i, p] of bot.entries()) (i ? g.lineTo : g.moveTo).call(g, p[0], p[1] - 4); for (const p of [...bot].reverse()) g.lineTo(p[0], p[1]); }, 'rgba(84,60,40,0.22)', 3, 2, 2);
    ink(() => { g.moveTo(top[0][0], top[0][1]); for (const p of top) g.lineTo(p[0], p[1]); }, 2);
    ink(() => { g.moveTo(bot[0][0], bot[0][1]); for (const p of bot) g.lineTo(p[0], p[1]); }, 2.2);
    // Variant details: a knot, a twig stub, bark lines.
    const knots = v % 3 === 0 ? 1 : 0, stubs = v % 2;
    for (let i = 0; i < 4 + v; i++) {
      const x = R() * W * 0.9, y = H / 2 + bend(x) + (R() - 0.5) * half0;
      ink(() => { g.moveTo(x, y); g.lineTo(x + 14 + R() * 20, y + wobble(3)); }, 1, 0.4);
    }
    if (knots && !tip) {
      const x = W * (0.3 + R() * 0.4), y = H / 2 + bend(x);
      ink(() => g.ellipse(x, y, 7, 4, 0, 0, Math.PI * 2), 1.4, 0.6);
    }
    if (stubs && !tip) {
      const x = W * (0.4 + R() * 0.3), y = H / 2 + bend(x) - half0 + 2;
      wash(() => { g.moveTo(x, y + 3); g.lineTo(x + 18, y - 14); g.lineTo(x + 22, y - 12); g.lineTo(x + 10, y + 3); g.closePath(); }, 'rgba(140,106,74,0.4)', 2, 1, 1);
      ink(() => { g.moveTo(x, y + 2); g.lineTo(x + 18, y - 14); }, 1.4, 0.7);
    }
  }

  if (spec.kind === 'leaf') {
    // Stem at left-middle, tip pointing right.
    const W = c.width, H = c.height, v = spec.variant;
    const width = [0.24, 0.3, 0.2][v - 1] * H, curl = [6, -8, 3][v - 1];
    const shape = () => {
      g.moveTo(8, H / 2);
      g.bezierCurveTo(W * 0.3, H / 2 - width * 1.2, W * 0.7, H / 2 - width + curl, W - 8, H / 2 + curl * 0.5);
      g.bezierCurveTo(W * 0.7, H / 2 + width + curl, W * 0.3, H / 2 + width * 1.1, 8, H / 2);
    };
    const greens = ['rgba(110,150,80,0.45)', 'rgba(90,135,75,0.45)', 'rgba(135,160,85,0.45)'];
    wash(shape, greens[v - 1], 5, 3, 1.8);
    wash(() => g.ellipse(W * 0.45, H / 2 + width * 0.35, W * 0.25, width * 0.4, 0, 0, Math.PI * 2), 'rgba(60,95,55,0.18)', 3, 2, 3);
    ink(shape, 1.8);
    ink(() => { g.moveTo(8, H / 2); g.quadraticCurveTo(W * 0.5, H / 2 + curl * 0.2 - 2, W - 12, H / 2 + curl * 0.5); }, 1.1, 0.6);
    for (let i = 1; i < 5; i++) {
      const x = W * (0.15 + i * 0.16);
      ink(() => { g.moveTo(x, H / 2); g.lineTo(x + 12, H / 2 - width * 0.6); }, 0.8, 0.4);
      ink(() => { g.moveTo(x, H / 2); g.lineTo(x + 12, H / 2 + width * 0.6); }, 0.8, 0.4);
    }
    ink(() => { g.moveTo(0, H / 2); g.lineTo(10, H / 2); }, 1.6, 0.8);
  }

  if (spec.kind === 'cluster') {
    // A loose cluster of hand-inked leaves in light, faded greens. Crisp watercolor edges (the
    // pigment pools at the rim), no airbrush blur. Gaps between leaves let branches show through.
    const W = c.width, H = c.height, v = spec.variant;
    const fills = [
      ['rgba(168,192,132,0.62)', 'rgba(150,180,122,0.6)', 'rgba(186,204,146,0.6)'],
      ['rgba(150,184,128,0.62)', 'rgba(170,196,140,0.6)', 'rgba(138,172,118,0.6)'],
      ['rgba(178,198,138,0.62)', 'rgba(158,186,126,0.6)', 'rgba(192,206,150,0.6)'],
    ][v - 1];
    const n = 7 + v;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R() * 0.6;
      const d = 22 + R() * 58;
      const x = W / 2 + Math.cos(a) * d, y = H / 2 + Math.sin(a) * d * 0.8;
      const ang = a + (R() - 0.5) * 1.2, l = 26 + R() * 18, wdt = l * (0.34 + R() * 0.12);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const P = (u, w) => [x + ca * u - sa * w, y + sa * u + ca * w];
      const leaf = () => {
        const [x0, y0] = P(-l * 0.5, 0), [x1, y1] = P(l * 0.5, 0);
        const [c1x, c1y] = P(-l * 0.15, -wdt), [c2x, c2y] = P(l * 0.25, -wdt * 0.8);
        const [c3x, c3y] = P(l * 0.25, wdt * 0.8), [c4x, c4y] = P(-l * 0.15, wdt);
        g.moveTo(x0, y0);
        g.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
        g.bezierCurveTo(c3x, c3y, c4x, c4y, x0, y0);
      };
      wash(leaf, fills[i % 3], 2, 1, 0.4);
      // Pooled pigment at the edge: a crisp, slightly darker rim.
      g.save(); g.strokeStyle = 'rgba(112,148,92,0.45)'; g.lineWidth = 1.6; g.beginPath(); leaf(); g.stroke(); g.restore();
      ink(leaf, 0.9, 0.32);
      const [m0x, m0y] = P(-l * 0.45, 0), [m1x, m1y] = P(l * 0.4, 0);
      ink(() => { g.moveTo(m0x, m0y); g.lineTo(m1x, m1y); }, 0.7, 0.25);
    }
  }

  if (spec.kind === 'ground') {
    // A hand-sketched patch: a light wash that fades into the paper (no hard edge) and a few
    // faint ground lines. The trunk stands at the horizon, 32% down; its roots flare over it.
    const W = c.width, H = c.height, hz = H * 0.32;
    for (let i = 0; i < 9; i++) {
      const x = W / 2 + (R() - 0.5) * W * 0.5, y = hz + 12 + R() * 24;
      const rx = W * (0.14 + R() * 0.14), ry = 16 + R() * 16;
      g.save();
      g.filter = 'blur(12px)';
      g.fillStyle = i % 3 ? 'rgba(140,175,100,0.42)' : 'rgba(176,156,106,0.3)';
      g.beginPath();
      g.ellipse(x, y, rx, ry, (R() - 0.5) * 0.1, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // (Grass is drawn separately, as fixed-size tufts: grass_*.png.)
    // A couple of faint ground lines.
    for (let i = 0; i < 4; i++) {
      const x = W / 2 + (R() - 0.5) * W * 0.5, y = hz + 18 + R() * 26, l = 30 + R() * 50;
      ink(() => { g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y + (R() - 0.5) * 4, x + l, y); }, 0.8, 0.3);
    }
  }

  if (spec.kind === 'grass') {
    // One ink tuft of grass standing on the bottom center (64, 124 of 128): 3-6 blades.
    const W = c.width, H = c.height, v = spec.variant || 1;
    const k = 3 + v;
    for (let j = 0; j < k; j++) {
      const x = W / 2 + (j - (k - 1) / 2) * 7 + (R() - 0.5) * 3;
      const l = H * (0.42 + R() * 0.45), lean = (j - (k - 1) / 2) * 9 + (R() - 0.5) * 10;
      g.save(); g.strokeStyle = 'rgba(122,160,92,0.55)'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, H - 4); g.quadraticCurveTo(x + lean * 0.3, H - 4 - l * 0.6, x + lean, H - 4 - l); g.stroke(); g.restore();
      ink(() => { g.moveTo(x, H - 4); g.quadraticCurveTo(x + lean * 0.3, H - 4 - l * 0.6, x + lean, H - 4 - l); }, 2.6, 0.8);
    }
  }

  if (spec.kind === 'fig') {
    // Stem at top-center; teardrop fig hanging down.
    const W = c.width, H = c.height;
    const shape = () => {
      g.moveTo(W / 2, 22);
      g.bezierCurveTo(W / 2 + 14, 30, W - 18, 60, W - 22, 86);
      g.bezierCurveTo(W - 26, 116, 26, 116, 22, 86);
      g.bezierCurveTo(18, 60, W / 2 - 14, 30, W / 2, 22);
    };
    wash(shape, 'rgba(120,70,120,0.42)', 6, 3, 2);
    wash(() => g.ellipse(W / 2 + 12, 92, 22, 16, 0, 0, Math.PI * 2), 'rgba(70,35,80,0.25)', 3, 2, 4);
    wash(() => g.ellipse(W / 2 - 14, 72, 9, 14, -0.3, 0, Math.PI * 2), 'rgba(250,220,230,0.35)', 2, 1, 3);
    ink(shape, 2);
    ink(() => { g.moveTo(W / 2, 22); g.quadraticCurveTo(W / 2 - 3, 12, W / 2 + 2, 2); }, 2.2);
    wash(() => { g.moveTo(W / 2 - 8, 26); g.lineTo(W / 2 + 8, 26); g.lineTo(W / 2, 18); g.closePath(); }, 'rgba(100,130,70,0.5)', 2, 1, 1);
  }

  return c.toDataURL('image/png');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const trackFile = path.join(OUT, 'placeholders.json');
  const tracked = fs.existsSync(trackFile) ? JSON.parse(fs.readFileSync(trackFile, 'utf8')) : {};
  const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const spec of SPECS) {
    const file = path.join(OUT, spec.name);
    if (fs.existsSync(file) && tracked[spec.name] !== sha(fs.readFileSync(file)) && !FORCE) {
      console.log(`skip ${spec.name} (real art present)`);
      continue;
    }
    const url = await page.evaluate(draw, spec);
    const buf = Buffer.from(url.split(',')[1], 'base64');
    fs.writeFileSync(file, buf);
    tracked[spec.name] = sha(buf);
    console.log(`placeholder ${spec.name} ${spec.w}x${spec.h}`);
  }
  // Keep only entries that are still placeholders on disk.
  const still = {};
  for (const [name, hash] of Object.entries(tracked).sort()) {
    const f = path.join(OUT, name);
    if (fs.existsSync(f) && sha(fs.readFileSync(f)) === hash) still[name] = hash;
  }
  fs.writeFileSync(trackFile, JSON.stringify(still, null, 2) + '\n');
  await browser.close();
})();
