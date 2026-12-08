/**
 * Pure tree layout: branches + entry segments in, drawable geometry out.
 * No React, no Skia, so it can be unit tested and reused (feed previews, sharing).
 *
 * World coordinates: the trunk base is at (0, 0); y grows downward like the
 * screen, so the tree grows into negative y.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, EntrySegment } from '../types';
import { hashString, rng } from './random';

export interface SegmentGeom {
  entryId: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Screen angle of the segment in radians (atan2 of its direction). */
  angle: number;
  length: number;
  thickness: number;
  /** 1-based segment image variant. */
  variant: number;
  /** True on left-side branches: draw the image mirrored so its light side stays up. */
  flip: boolean;
}

export interface SpriteGeom {
  x: number;
  y: number;
  angle: number;
  size: number;
  variant: number;
}

export interface BranchGeom {
  id: string;
  title: string;
  side: -1 | 1;
  segments: SegmentGeom[];
  tip: SegmentGeom | null;
  leaves: SpriteGeom[];
  figs: SpriteGeom[];
  bearsFigs: boolean;
  label: { x: number; y: number; align: 'left' | 'right' };
}

export interface TrunkGeom {
  height: number;
  baseWidth: number;
  topWidth: number;
  /** 1-based trunk image stage. */
  stage: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TreeLayout {
  trunk: TrunkGeom;
  branches: BranchGeom[];
  crownLeaves: SpriteGeom[];
  /** Everything, including room for labels: the pan limits. */
  bounds: Bounds;
  /** Just the tree itself (wood and leaves): used to frame the first view. */
  treeBounds: Bounds;
}

export interface ArtCounts {
  segmentVariants: number;
  leafVariants: number;
  trunkStages: number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Trunk width at the base for a tree with n branches: thickens a little per branch. */
export function trunkWidth(n: number, cfg: GrowthConfig = GROWTH): number {
  const t = clamp(n / cfg.trunk.matureBranches, 0, 1);
  const eased = 1 - Math.pow(1 - t, 1.4);
  return cfg.trunk.minWidth + (cfg.trunk.matureWidth - cfg.trunk.minWidth) * eased;
}

/** Trunk height: taller with every entry, and always tall enough to hold every branch. */
export function trunkHeight(branchCount: number, entryCount: number, cfg: GrowthConfig = GROWTH): number {
  const t = cfg.trunk;
  return t.baseHeight + entryCount * t.heightPerEntry + Math.max(0, branchCount - 4) * t.heightPerBranch;
}

export function trunkStage(n: number, stages: number, cfg: GrowthConfig = GROWTH): number {
  let stage = 1;
  cfg.trunk.stageThresholds.forEach((min, i) => {
    if (n >= min) stage = i + 1;
  });
  return Math.min(stage, stages);
}

/** How many figs a branch bears. Branches only gain figs; they never lose them by waiting. */
export function figCount(segments: Pick<EntrySegment, 'createdAt'>[], cfg: GrowthConfig = GROWTH): number {
  const f = cfg.figs;
  const n = segments.length;
  if (n < f.minEntries) return 0;
  if (f.minDaysSpan > 0) {
    const times = segments.map((s) => Date.parse(s.createdAt)).filter(Number.isFinite);
    const span = (Math.max(...times) - Math.min(...times)) / 86_400_000;
    if (!(span >= f.minDaysSpan)) return 0;
  }
  return Math.min(f.maxFigsPerBranch, 1 + Math.floor((n - f.minEntries) / f.entriesPerExtraFig));
}

const byCreated = <T extends { createdAt: string; id: string }>(a: T, b: T) =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;

export function layoutTree(
  branchesIn: Branch[],
  segmentsIn: EntrySegment[],
  art: ArtCounts,
  cfg: GrowthConfig = GROWTH,
): TreeLayout {
  const branches = [...branchesIn].sort(byCreated);
  const byBranch = new Map<string, EntrySegment[]>();
  for (const s of segmentsIn) {
    const list = byBranch.get(s.branchId);
    if (list) list.push(s);
    else byBranch.set(s.branchId, [s]);
  }
  for (const list of byBranch.values()) list.sort(byCreated);

  const n = branches.length;
  const H = trunkHeight(n, segmentsIn.length, cfg);
  const baseW = trunkWidth(n, cfg);
  const topW = baseW * 0.4;
  const widthAt = (y: number) => baseW + (topW - baseW) * clamp(-y / H, 0, 1);
  const trunk: TrunkGeom = { height: H, baseWidth: baseW, topWidth: topW, stage: trunkStage(n, art.trunkStages, cfg) };

  const b = cfg.branch;
  const out: BranchGeom[] = [];

  branches.forEach((br, i) => {
    const r = rng(br.layoutSeed ^ hashString(br.id));
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const frac = n === 1 ? 0.55 : cfg.trunk.lowestBranch + ((cfg.trunk.highestBranch - cfg.trunk.lowestBranch) * i) / (n - 1);
    const y0 = -H * frac + (r() - 0.5) * 10;
    let x = side * widthAt(y0) * 0.32;
    let y = y0;
    // Higher branches start a little thinner, like a real tree.
    const base = b.baseThickness * (1 - 0.3 * frac) * (1 + 0.15 * clamp(n / cfg.trunk.matureBranches, 0, 1));
    // Higher branches reach upward more, giving the crown a rounded shape.
    let tilt = b.startRise + (b.startRiseTop - b.startRise) * frac + (r() - 0.5) * 12;
    const settle = b.settleRise + (b.settleRiseTop - b.settleRise) * frac;

    const segs = byBranch.get(br.id) ?? [];
    const segments: SegmentGeom[] = [];
    const leaves: SpriteGeom[] = [];

    segs.forEach((s, k) => {
      const upturn = Math.min(b.maxUpturn, k * b.upturnPerSegment);
      tilt = tilt + (settle + upturn - tilt) * b.settleRate + s.segmentAngle;
      tilt = clamp(tilt, -b.maxTilt, b.maxTilt);
      const len = b.segmentLength * clamp(s.segmentScale, 0.85, 1.15);
      const dx = side * Math.cos(tilt * DEG);
      const dy = -Math.sin(tilt * DEG);
      const thickness = Math.max(b.tipThickness, base * Math.pow(1 - b.taperPerSegment, k));
      const seg: SegmentGeom = {
        entryId: s.id,
        x0: x,
        y0: y,
        x1: x + dx * len,
        y1: y + dy * len,
        angle: Math.atan2(dy, dx),
        length: len,
        thickness,
        variant: 1 + ((Math.max(1, s.segmentVariant) - 1) % art.segmentVariants),
        flip: side < 0,
      };
      segments.push(seg);

      // Leaves here and there, chosen from the entry id so they never move.
      const lr = rng(hashString(s.id));
      if (lr() < b.leafChance) {
        const count = lr() < 0.35 ? 2 : 1;
        for (let j = 0; j < count; j++) {
          const u = 0.3 + lr() * 0.6;
          const up = lr() < 0.7 ? 1 : -1; // most leaves reach upward
          leaves.push({
            x: seg.x0 + (seg.x1 - seg.x0) * u,
            y: seg.y0 + (seg.y1 - seg.y0) * u,
            angle: seg.angle + side * up * -(35 + lr() * 40) * DEG,
            size: 24 + lr() * 14,
            variant: 1 + Math.floor(lr() * art.leafVariants),
          });
        }
      }
      x = seg.x1;
      y = seg.y1;
    });

    let tip: SegmentGeom | null = null;
    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      const len = b.tipLength;
      tip = {
        entryId: '',
        x0: x,
        y0: y,
        x1: x + Math.cos(last.angle) * len,
        y1: y + Math.sin(last.angle) * len,
        angle: last.angle,
        length: len,
        thickness: Math.max(b.tipThickness, last.thickness * 0.9),
        variant: 1,
        flip: side < 0,
      };
      // A small fan of leaves at the growing tip.
      const tr = rng(hashString(br.id + ':tip'));
      for (let j = 0; j < 4; j++) {
        leaves.push({
          x: tip.x1 - Math.cos(last.angle) * (6 + j * 9),
          y: tip.y1 - Math.sin(last.angle) * (6 + j * 9),
          angle: last.angle + (j % 2 ? -1 : 1) * (25 + j * 15) * DEG + (tr() - 0.5) * 0.3,
          size: 26 + tr() * 8,
          variant: 1 + Math.floor(tr() * art.leafVariants),
        });
      }
    }

    // Figs hang from the outer part of the branch.
    const figs: SpriteGeom[] = [];
    const nFigs = figCount(segs, cfg);
    if (nFigs > 0) {
      const fr = rng(hashString(br.id + ':figs'));
      const pool = segments.slice(Math.floor(segments.length * 0.25));
      for (let j = 0; j < nFigs; j++) {
        const seg = pool[pool.length - 1 - Math.floor((j * pool.length) / nFigs)] ?? segments[segments.length - 1];
        const u = 0.35 + fr() * 0.4;
        figs.push({
          x: seg.x0 + (seg.x1 - seg.x0) * u,
          y: seg.y0 + (seg.y1 - seg.y0) * u + seg.thickness * 0.35,
          angle: (fr() - 0.5) * 0.35,
          size: 22 + fr() * 6,
          variant: 1,
        });
      }
    }

    const end = tip ?? { x1: x, y1: y };
    out.push({
      id: br.id,
      title: br.title,
      side,
      segments,
      tip,
      leaves,
      figs,
      bearsFigs: nFigs > 0,
      label: { x: end.x1 + side * 10, y: end.y1 - 10, align: side < 0 ? 'right' : 'left' },
    });
  });

  // A crown of leaves at the top of the trunk keeps a young tree looking full.
  const crownLeaves: SpriteGeom[] = [];
  const cr = rng(0x5eed + n);
  const crownCount = 5 + Math.min(10, Math.floor(n / 2));
  for (let j = 0; j < crownCount; j++) {
    const a = -Math.PI / 2 + ((j / (crownCount - 1)) - 0.5) * 2.4;
    const rad = topW * 0.6 + 10 + cr() * 22;
    crownLeaves.push({
      x: Math.cos(a) * rad * 0.9,
      y: -H + Math.sin(a) * rad * 0.7 - 6,
      angle: a + Math.PI / 2 + (cr() - 0.5) * 0.4,
      size: 26 + cr() * 12,
      variant: 1 + Math.floor(cr() * art.leafVariants),
    });
  }

  const bounds: Bounds = { minX: -baseW, maxX: baseW, minY: -H - 60, maxY: 40 };
  const grow = (px: number, py: number, pad = 0) => {
    bounds.minX = Math.min(bounds.minX, px - pad);
    bounds.maxX = Math.max(bounds.maxX, px + pad);
    bounds.minY = Math.min(bounds.minY, py - pad);
    bounds.maxY = Math.max(bounds.maxY, py + pad);
  };
  for (const br of out) {
    for (const s of br.segments) grow(s.x1, s.y1, 20);
    if (br.tip) grow(br.tip.x1, br.tip.y1, 30);
    for (const l of br.leaves) grow(l.x, l.y, l.size);
  }
  const treeBounds = { ...bounds };
  // Room for the labels past the tips.
  for (const br of out) grow(br.label.x + br.side * 130, br.label.y, 10);

  return { trunk, branches: out, crownLeaves, bounds, treeBounds };
}

/** Distance from point p to segment ab. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** Which branch (if any) is at world point (x, y). `slop` is the extra touch radius. */
export function hitTestBranch(layout: TreeLayout, x: number, y: number, slop = 18): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const br of layout.branches) {
    const parts = br.tip ? [...br.segments, br.tip] : br.segments;
    for (const s of parts) {
      const d = distToSegment(x, y, s.x0, s.y0, s.x1, s.y1) - s.thickness / 2;
      if (d < bestD) {
        bestD = d;
        best = br.id;
      }
    }
    for (const f of br.figs) {
      const d = Math.hypot(x - f.x, y - f.y) - f.size / 2;
      if (d < bestD) {
        bestD = d;
        best = br.id;
      }
    }
    // The label is tappable too.
    const lx = br.label.align === 'left' ? br.label.x + 50 : br.label.x - 50;
    const d = Math.max(Math.abs(x - lx) - 55, Math.abs(y - (br.label.y - 6)) - 12);
    if (d < bestD) {
      bestD = d;
      best = br.id;
    }
  }
  return bestD <= slop ? best : null;
}
