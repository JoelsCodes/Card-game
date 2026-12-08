#!/usr/bin/env node
/**
 * Draws PLACEHOLDER tree art into assets/tree/ using a headless browser canvas.
 * The real hand-drawn ink + watercolor art should replace these files one for one
 * (same names, same sizes and anchor conventions; see assets/tree/README.md).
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
  ...[1, 2, 3].map((v) => ({ name: `foliage_wash_${v}.png`, w: 256, h: 256, kind: 'wash', variant: v })),
  { name: 'ground.png', w: 768, h: 240, kind: 'ground' },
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

  if (spec.kind === 'wash') {
    // A soft, loose watercolor bloom of greens with a few faint leaf shapes: atmosphere, not a solid mass.
    const W = c.width, H = c.height, v = spec.variant;
    const greens = [
      ['rgba(120,165,90,0.20)', 'rgba(80,125,65,0.14)', 'rgba(175,200,120,0.18)'],
      ['rgba(100,150,85,0.20)', 'rgba(65,110,60,0.14)', 'rgba(160,190,110,0.18)'],
      ['rgba(140,170,95,0.20)', 'rgba(95,130,70,0.14)', 'rgba(190,205,130,0.18)'],
    ][v - 1];
    for (let i = 0; i < 6; i++) {
      const a = R() * Math.PI * 2, d = R() * 50, r = 40 + R() * 40;
      const x = W / 2 + Math.cos(a) * d, y = H / 2 + Math.sin(a) * d * 0.8;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, greens[i % 3]);
      grd.addColorStop(0.7, greens[(i + 1) % 3]);
      grd.addColorStop(1, 'rgba(120,160,90,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 7; i++) {
      const x = W / 2 + (R() - 0.5) * W * 0.55, y = H / 2 + (R() - 0.5) * H * 0.5, a = R() * Math.PI * 2, l = 10 + R() * 8;
      const leaf = () => {
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a + 0.6) * l, y + Math.sin(a + 0.6) * l, x + Math.cos(a) * l * 1.7, y + Math.sin(a) * l * 1.7);
        g.quadraticCurveTo(x + Math.cos(a - 0.6) * l, y + Math.sin(a - 0.6) * l, x, y);
      };
      wash(leaf, 'rgba(90,140,70,0.22)', 2, 1, 1);
    }
  }

  if (spec.kind === 'ground') {
    // A low grassy mound; the horizon (where the trunk stands) is at 32% of the height.
    const W = c.width, H = c.height, hz = H * 0.32;
    const mound = () => {
      g.moveTo(0, H * 0.62);
      g.bezierCurveTo(W * 0.2, hz + 6, W * 0.35, hz - 4, W / 2, hz - 6);
      g.bezierCurveTo(W * 0.65, hz - 4, W * 0.8, hz + 6, W, H * 0.62);
      g.bezierCurveTo(W * 0.8, H * 0.95, W * 0.2, H * 0.95, 0, H * 0.62);
    };
    wash(mound, 'rgba(120,160,80,0.30)', 6, 6, 6);
    wash(() => g.ellipse(W / 2, hz + 30, W * 0.3, 26, 0, 0, Math.PI * 2), 'rgba(90,120,60,0.22)', 3, 4, 8);
    // Grass tufts along the top of the mound.
    for (let i = 0; i < 90; i++) {
      const x = W * (0.06 + R() * 0.88);
      const t = Math.abs(x - W / 2) / (W / 2);
      const y = hz - 4 + t * t * (H * 0.3) + R() * 30;
      const l = 8 + R() * 14;
      ink(() => { g.moveTo(x, y); g.quadraticCurveTo(x + (R() - 0.5) * 8, y - l * 0.6, x + (R() - 0.5) * 10, y - l); }, 1, 0.45);
    }
    // Tiny flowers.
    for (let i = 0; i < 16; i++) {
      const x = W * (0.1 + R() * 0.8), t = Math.abs(x - W / 2) / (W / 2), y = hz + t * t * (H * 0.3) + R() * 40;
      const col = R() < 0.5 ? 'rgba(250,245,235,0.9)' : 'rgba(235,190,90,0.85)';
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        wash(() => g.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.4, 0, Math.PI * 2), col, 1, 0, 0.3);
      }
      ink(() => g.arc(x, y, 1.2, 0, Math.PI * 2), 0.8, 0.5);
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
