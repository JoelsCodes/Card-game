/**
 * Pure tree layout: branches + entry segments in, drawable geometry out.
 * No React, no Skia, so it can be unit tested and reused (feed previews, sharing).
 *
 * World coordinates: the trunk base is at (0, 0); y grows downward like the
 * screen, so the tree grows into negative y.
 *
 * Shape rules
 * - Every path grows from the tree itself: from the trunk, or (a fork) from another path.
 * - The trunk gets taller for every branch growing from it and for every entry, so there
 *   is always room for the next branch. Branch heights depend only on what came before
 *   them, so earlier branches keep their shape.
 * - Each entry is one curved segment. Branches wander in slow waves and many end in a curl.
 * - Wood thickness follows how much grows beyond each point (forks included), so big limbs
 *   are thick at the trunk and taper to fine twigs; the trunk carries them all.
 * - Nothing withers: no input about time since the last entry is used.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, EntrySegment } from '../types';
import { hashString, rng } from './random';

/** One point along a curved piece of wood. */
export interface SpinePoint {
  x: number;
  y: number;
  /** Wood thickness here. */
  t: number;
  /** Direction of the wood here, screen radians (atan2 of the travel direction). */
  h: number;
}

/** A piece of wood drawn by bending one image along `points`. */
export interface Strip {
  kind: 'segment' | 'tip' | 'root';
  /** 1-based image variant (segments and roots use the segment images). */
  variant: number;
  /** 0 = grows from the trunk, 1 = a fork of that, ... (roots use -1). */
  depth: number;
  points: SpinePoint[];
  /** Mirror the image across the wood (left-side branches) so its light side stays up. */
  flip: boolean;
  branchId: string;
  entryId: string;
}

export interface SpriteGeom {
  x: number;
  y: number;
  /** Radians. */
  angle: number;
  size: number;
  variant: number;
}

export interface BranchGeom {
  id: string;
  title: string;
  parentId: string | null;
  depth: number;
  side: -1 | 1;
  segments: Strip[];
  tip: Strip | null;
  figs: SpriteGeom[];
  bearsFigs: boolean;
  /** Where the branch ends (for gliding the view to it). */
  end: { x: number; y: number };
  label: { x: number; y: number; align: 'left' | 'right' };
}

export interface TrunkGeom {
  height: number;
  baseWidth: number;
  topWidth: number;
  /** 1-based trunk image stage. */
  stage: number;
  /** Center line from just below the ground to the top; t = trunk width there. */
  spine: SpinePoint[];
  roots: Strip[];
  /** The trunk's own growing tip at the top. */
  leader: Strip | null;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TreeLayout {
  trunk: TrunkGeom;
  /** In drawing order: deepest forks first, branches from the trunk last. */
  branches: BranchGeom[];
  leaves: SpriteGeom[];
  /** Soft foliage washes drawn behind the wood. */
  washes: SpriteGeom[];
  ground: { width: number; height: number };
  /** 0 for a sapling, 1 at maturity (stays 1 after). */
  maturity: number;
  /** Everything, including room for labels: the pan limits. */
  bounds: Bounds;
  /** Just the tree itself: used to frame the first view. */
  treeBounds: Bounds;
}

export interface ArtCounts {
  segmentVariants: number;
  leafVariants: number;
  trunkStages: number;
  washVariants: number;
}

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0..1: how grown-up the tree looks. Linear in branches, 1 from matureBranches on. */
export function maturity(n: number, cfg: GrowthConfig = GROWTH): number {
  return clamp(n / cfg.trunk.matureBranches, 0, 1);
}

/** Trunk width from branch count alone: thickens with each branch, mature at 30, then keeps going. */
export function trunkWidth(n: number, cfg: GrowthConfig = GROWTH): number {
  const t = cfg.trunk;
  const eased = 1 - Math.pow(1 - maturity(n, cfg), 1.4);
  const young = t.minWidth + (t.matureWidth - t.minWidth) * eased;
  const extra =
    n > t.matureBranches
      ? t.matureWidth * t.widthGrowthAfterMature * Math.pow((n - t.matureBranches) / t.matureBranches, 0.8)
      : 0;
  return young + extra;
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

/** Screen direction for a "local" angle (degrees above outward-horizontal) on a side. */
const screenAngle = (a: number, side: number) => Math.atan2(-Math.sin(a * DEG), side * Math.cos(a * DEG));

export function layoutTree(
  branchesIn: Branch[],
  segmentsIn: EntrySegment[],
  art: ArtCounts,
  cfg: GrowthConfig = GROWTH,
): TreeLayout {
  const T = cfg.trunk;
  const B = cfg.branch;
  const F = cfg.foliage;

  // ---- Structure: who grows from whom -------------------------------------------------
  const branches = [...branchesIn].sort(byCreated);
  const byId = new Map(branches.map((b) => [b.id, b]));
  const entriesOf = new Map<string, EntrySegment[]>();
  for (const s of segmentsIn) {
    if (!byId.has(s.branchId)) continue;
    const list = entriesOf.get(s.branchId);
    if (list) list.push(s);
    else entriesOf.set(s.branchId, [s]);
  }
  for (const list of entriesOf.values()) list.sort(byCreated);
  const ents = (id: string) => entriesOf.get(id) ?? [];

  // A parent must exist and be older (so there are no cycles); otherwise the path grows from the trunk.
  const parentOf = (b: Branch): Branch | null => {
    const p = b.parentBranchId ? byId.get(b.parentBranchId) : undefined;
    return p && byCreated(p, b) < 0 ? p : null;
  };
  const children = new Map<string, { b: Branch; at: number }[]>();
  const trunkBranches: Branch[] = [];
  for (const b of branches) {
    const p = parentOf(b);
    if (!p) {
      trunkBranches.push(b);
      continue;
    }
    const pe = ents(p.id);
    let at = b.forkEntryId ? pe.findIndex((e) => e.id === b.forkEntryId) : -1;
    if (at < 0) {
      // Default: the parent's latest entry made before this path began.
      pe.forEach((e, i) => {
        if (e.createdAt <= b.createdAt) at = i;
      });
      if (at < 0) at = pe.length - 1;
    }
    const list = children.get(p.id) ?? [];
    list.push({ b, at });
    children.set(p.id, list);
  }

  // Entries in each path's whole subtree (itself + its forks), for wood thickness.
  const sizeMemo = new Map<string, number>();
  const subtree = (id: string): number => {
    const known = sizeMemo.get(id);
    if (known !== undefined) return known;
    sizeMemo.set(id, 0);
    const s = ents(id).length + (children.get(id) ?? []).reduce((acc, c) => acc + subtree(c.b.id), 0);
    sizeMemo.set(id, s);
    return s;
  };
  const thick = (remaining: number) => B.tipThickness + B.thicknessPerSqrtEntry * Math.sqrt(Math.max(0, remaining));

  // ---- Trunk -----------------------------------------------------------------------
  const nAll = branches.length;
  const nT = trunkBranches.length;
  const m = maturity(nAll, cfg);
  // Height of each trunk branch above the bare trunk depends only on what came before it.
  const entryTimes = segmentsIn
    .filter((s) => byId.has(s.branchId))
    .map((s) => s.createdAt)
    .sort();
  const entriesBefore = (iso: string) => {
    let lo = 0;
    let hi = entryTimes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (entryTimes[mid] < iso) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const cum = trunkBranches.map((b, i) => i * T.spacingPerBranch + entriesBefore(b.createdAt) * T.heightPerEntry);
  const zone = Math.max(0, nT - 1) * T.spacingPerBranch + entryTimes.length * T.heightPerEntry;
  const bare = T.groundClearance + T.bareFraction * zone;
  const H = bare + zone + T.topMargin;

  const limbBase = trunkBranches.map((b) => thick(subtree(b.id)));
  const pipe = T.pipeFactor * Math.sqrt(limbBase.reduce((a, t) => a + t * t, 0));
  const baseW = Math.max(trunkWidth(nAll, cfg), pipe);
  const topW = baseW * 0.5;
  const widthAt = (y: number) => lerp(baseW, topW, clamp(-y / H, 0, 1));
  const waveLen = Math.max(500, H * 0.7);
  const swayX = (y: number) => {
    const up = clamp(-y / H, 0, 1);
    const env = clamp(up / 0.3, 0, 1); // the base stays planted
    return T.sway * baseW * env * Math.sin((-y / waveLen) * TAU + 0.8);
  };
  const spine: SpinePoint[] = [];
  const steps = Math.max(8, Math.ceil(H / 40));
  for (let j = 0; j <= steps; j++) {
    const y = lerp(14, -H, j / steps);
    spine.push({ x: swayX(y), y, t: widthAt(y), h: -Math.PI / 2 });
  }
  for (let j = 0; j < spine.length; j++) {
    const a = spine[Math.max(0, j - 1)];
    const b = spine[Math.min(spine.length - 1, j + 1)];
    spine[j].h = Math.atan2(b.y - a.y, b.x - a.x);
  }

  const out: BranchGeom[] = [];
  const leaves: SpriteGeom[] = [];
  const washes: SpriteGeom[] = [];

  // ---- Grow one path (and, recursively, its forks) --------------------------------------
  const grow = (
    br: Branch,
    start: { x: number; y: number },
    a0: number,
    pref: number,
    side: -1 | 1,
    depth: number,
    dist0: number,
  ): BranchGeom[] => {
    const r = rng(br.layoutSeed ^ hashString(br.id));
    const amp = lerp(B.waveMin, B.waveMax, r());
    const freq = 0.55 + r() * 0.5;
    const phase = r() * TAU;
    const es = ents(br.id);
    const kids = children.get(br.id) ?? [];
    const remaining = (k: number) =>
      es.length - k + kids.filter((c) => c.at >= k).reduce((acc, c) => acc + subtree(c.b.id), 0);

    let a = a0;
    let x = start.x;
    let y = start.y;
    let dist = dist0;
    const segments: Strip[] = [];
    const ends: { x: number; y: number; a: number; t: number; dist: number }[] = [];

    es.forEach((e, k) => {
      const target = pref + amp * Math.sin(k * freq + phase);
      let aEnd = a + (target - a) * B.pull + e.segmentAngle * 1.6;
      if (y > -60) aEnd = Math.max(aEnd, 25); // never dig into the ground
      aEnd = clamp(aEnd, B.minAngle, B.maxAngle);
      const len = B.segmentLength * clamp(e.segmentScale, 0.85, 1.15);
      const t0 = thick(remaining(k));
      const t1 = k === es.length - 1 ? thick(0.6) : thick(remaining(k + 1));
      const N = B.subSteps;
      const pts: SpinePoint[] = [{ x, y, t: t0, h: screenAngle(a, side) }];
      for (let j = 1; j <= N; j++) {
        const am = lerp(a, aEnd, (j - 0.5) / N);
        x += side * Math.cos(am * DEG) * (len / N);
        y += -Math.sin(am * DEG) * (len / N);
        pts.push({ x, y, t: lerp(t0, t1, j / N), h: screenAngle(lerp(a, aEnd, j / N), side) });
      }
      a = aEnd;
      dist += len;
      segments.push({
        kind: 'segment',
        variant: 1 + ((Math.max(1, e.segmentVariant) - 1) % art.segmentVariants),
        depth,
        points: pts,
        flip: side < 0,
        branchId: br.id,
        entryId: e.id,
      });
      ends.push({ x, y, a, t: t1, dist });

      // Leaves along the wood: sparse near the trunk, full on the outer parts.
      const leafy = clamp((dist - 60) / F.leafyAfter, 0.08, 1);
      const lr = rng(hashString(e.id));
      const count = Math.floor(F.leavesPerSegment * leafy + lr());
      for (let j = 0; j < count; j++) {
        const p = pts[1 + Math.floor(lr() * N)];
        const sideOf = lr() < 0.5 ? -1 : 1;
        leaves.push({
          x: p.x - Math.sin(p.h) * sideOf * p.t * 0.45,
          y: p.y + Math.cos(p.h) * sideOf * p.t * 0.45,
          angle: p.h + sideOf * (0.5 + lr() * 0.8),
          size: lerp(F.leafSizeMin, F.leafSizeMax, lr()) * (0.8 + 0.2 * leafy),
          variant: 1 + Math.floor(lr() * art.leafVariants),
        });
      }
      if (leafy > 0.35 && lr() < F.washChance) {
        const p = pts[Math.floor(N / 2)];
        washes.push({
          x: p.x + (lr() - 0.5) * 70,
          y: p.y + (lr() - 0.6) * 70,
          angle: lr() * TAU,
          size: lerp(F.washSizeMin, F.washSizeMax, lr()),
          variant: 1 + Math.floor(lr() * art.washVariants),
        });
      }
    });

    // The tip: a whimsical curl, or a plain taper. The tip image tapers to a point itself.
    let tip: Strip | null = null;
    const endT = ends.length ? ends[ends.length - 1].t : thick(0.6);
    if (es.length) {
      const tr = rng(hashString(br.id + ':tip'));
      const curl = tr() < B.curlChance;
      const pts: SpinePoint[] = [{ x, y, t: endT, h: screenAngle(a, side) }];
      let ta = a;
      let tx = x;
      let ty = y;
      if (curl) {
        // Curl upward (toward the sky) unless already reaching up; then either way.
        const dir = a < 70 ? 1 : tr() < 0.5 ? 1 : -1;
        const turns = 0.8 + tr() * 0.45;
        const M = 18;
        const total = B.tipLength * (1.5 + tr() * 0.8);
        let stepLen = (total * (1 - 0.88)) / (1 - Math.pow(0.88, M));
        for (let j = 1; j <= M; j++) {
          ta += dir * ((turns * 360) / M) * (0.4 + (1.2 * j) / M);
          tx += side * Math.cos(ta * DEG) * stepLen;
          ty += -Math.sin(ta * DEG) * stepLen;
          stepLen *= 0.88;
          pts.push({ x: tx, y: ty, t: endT, h: screenAngle(ta, side) });
        }
      } else {
        for (let j = 1; j <= 4; j++) {
          ta += (tr() - 0.5) * 10;
          tx += side * Math.cos(ta * DEG) * (B.tipLength / 4);
          ty += -Math.sin(ta * DEG) * (B.tipLength / 4);
          pts.push({ x: tx, y: ty, t: endT, h: screenAngle(ta, side) });
        }
      }
      tip = { kind: 'tip', variant: 1, depth, points: pts, flip: side < 0, branchId: br.id, entryId: '' };
      // A fan of leaves around the tip.
      for (let j = 0; j < F.tipLeaves; j++) {
        const p = pts[Math.min(pts.length - 1, Math.floor((pts.length * (j + 1)) / (F.tipLeaves + 1)))];
        leaves.push({
          x: p.x,
          y: p.y,
          angle: p.h + (j % 2 ? -1 : 1) * (0.5 + tr() * 0.9),
          size: lerp(F.leafSizeMin, F.leafSizeMax, tr()),
          variant: 1 + Math.floor(tr() * art.leafVariants),
        });
      }
    }

    // Figs hang from the outer part of the path.
    const figs: SpriteGeom[] = [];
    const nFigs = figCount(es, cfg);
    if (nFigs > 0) {
      const fr = rng(hashString(br.id + ':figs'));
      const pool = segments.slice(Math.floor(segments.length * 0.25));
      for (let j = 0; j < nFigs; j++) {
        const seg = pool[pool.length - 1 - Math.floor((j * pool.length) / nFigs)] ?? segments[segments.length - 1];
        const p = seg.points[2 + Math.floor(fr() * (seg.points.length - 3))];
        figs.push({ x: p.x, y: p.y + p.t * 0.4, angle: (fr() - 0.5) * 0.35, size: 22 + fr() * 6, variant: 1 });
      }
    }

    // Label just above the end of the last segment, reading away from the trunk.
    const lastEnd = ends[ends.length - 1] ?? { x, y };
    const label = {
      x: lastEnd.x + side * 8,
      y: lastEnd.y - endT / 2 - 12,
      align: (side < 0 ? 'right' : 'left') as 'left' | 'right',
    };

    // Forks, each from the end of the entry where it split off.
    const kidGeoms: BranchGeom[] = [];
    kids.forEach((c, ci) => {
      const at =
        c.at >= 0 && ends[c.at] ? ends[c.at] : { x: start.x, y: start.y, a: a0, t: thick(remaining(0)), dist: dist0 };
      const kr = rng(c.b.layoutSeed ^ hashString(c.b.id + ':fork'));
      // Forks leave above the parent, every third one below.
      const dir = ci % 3 === 1 ? -1 : 1;
      const ka0 = clamp(at.a + dir * (B.forkAngle + (kr() - 0.5) * B.forkJitter), B.minAngle, B.maxAngle);
      const kpref = clamp(lerp(ka0, pref, 0.35) + (kr() - 0.3) * B.riseJitter * 0.6, B.minAngle + 10, B.maxAngle - 20);
      kidGeoms.push(...grow(c.b, at, ka0, kpref, side, depth + 1, at.dist));
    });

    const geom: BranchGeom = {
      id: br.id,
      title: br.title,
      parentId: parentOf(br)?.id ?? null,
      depth,
      side,
      segments,
      tip,
      figs,
      bearsFigs: nFigs > 0,
      end: tip ? tip.points[tip.points.length - 1] : { x, y },
      label,
    };
    return [...kidGeoms, geom];
  };

  trunkBranches.forEach((br, i) => {
    const r = rng(br.layoutSeed ^ hashString(br.id + ':start'));
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const frac = zone > 0 ? cum[i] / zone : 0.5;
    const y0 = -(bare + cum[i]);
    const x0 = swayX(y0) + side * widthAt(y0) * 0.2;
    const pref = clamp(lerp(B.riseLow, B.riseHigh, frac) + (r() - 0.5) * B.riseJitter, B.minAngle + 10, B.maxAngle - 30);
    const a0 = pref + 10 + r() * 12;
    out.push(...grow(br, { x: x0, y: y0 }, a0, pref, side, 0, 0));
  });
  // Deepest forks first, trunk branches last: each tucks behind what it grows from.
  out.sort((p, q) => q.depth - p.depth);

  // ---- Roots and the leader -------------------------------------------------------------
  const roots: Strip[] = [];
  const nRoots = Math.round(lerp(T.rootsYoung, T.rootsMature, m));
  for (let i = 0; i < nRoots; i++) {
    const rr = rng(0x2007 + i * 131);
    const side = i % 2 === 0 ? -1 : 1;
    let x = side * baseW * (0.12 + rr() * 0.22);
    let y = -8 - rr() * 10;
    let a = -(20 + rr() * 25);
    const len = baseW * (0.9 + rr() * 1.1) + 30;
    const N = 10;
    const pts: SpinePoint[] = [];
    for (let j = 0; j <= N; j++) {
      if (j > 0) {
        a = lerp(a, -4 + rr() * 6, 0.25);
        x += side * Math.cos(a * DEG) * (len / N);
        y += -Math.sin(a * DEG) * (len / N);
      }
      pts.push({ x, y: Math.min(y, 10), t: lerp(baseW * 0.34, 2.5, j / N), h: screenAngle(a, side) });
    }
    roots.push({ kind: 'root', variant: 1 + (i % art.segmentVariants), depth: -1, points: pts, flip: side < 0, branchId: '', entryId: '' });
  }
  const top = spine[spine.length - 1];
  const lp: SpinePoint[] = [{ x: top.x, y: top.y + 4, t: topW, h: -Math.PI / 2 }];
  {
    let a = 90;
    let x = top.x;
    let y = top.y + 4;
    for (let j = 1; j <= 8; j++) {
      a += j > 4 ? 26 : 4;
      x += Math.cos(a * DEG) * topW * 0.4;
      y += -Math.sin(a * DEG) * topW * 0.4;
      lp.push({ x, y, t: topW, h: screenAngle(a, 1) });
    }
  }
  const leader: Strip = { kind: 'tip', variant: 1, depth: 0, points: lp, flip: false, branchId: '', entryId: '' };
  for (let j = 0; j < 5; j++) {
    const p = lp[2 + j];
    leaves.push({ x: p.x, y: p.y, angle: p.h + (j % 2 ? -1 : 1) * 0.9, size: 22 + j * 2, variant: 1 + (j % art.leafVariants) });
  }

  // ---- Bounds ------------------------------------------------------------------------------
  const bounds: Bounds = { minX: -baseW * 2, maxX: baseW * 2, minY: -H - 60, maxY: 50 };
  const include = (px: number, py: number, pad = 0) => {
    bounds.minX = Math.min(bounds.minX, px - pad);
    bounds.maxX = Math.max(bounds.maxX, px + pad);
    bounds.minY = Math.min(bounds.minY, py - pad);
    bounds.maxY = Math.max(bounds.maxY, py + pad);
  };
  for (const br of out) {
    for (const s of br.segments) for (const p of s.points) include(p.x, p.y, p.t);
    if (br.tip) for (const p of br.tip.points) include(p.x, p.y, p.t);
  }
  for (const r of roots) for (const p of r.points) include(p.x, p.y, p.t);
  for (const l of leaves) include(l.x, l.y, l.size);
  const groundW = Math.max(320, baseW * 7);
  include(-groundW / 2, 0);
  include(groundW / 2, 0);
  const treeBounds = { ...bounds };
  for (const br of out) include(br.label.x + br.side * 130, br.label.y, 10);

  const trunk: TrunkGeom = {
    height: H,
    baseWidth: baseW,
    topWidth: topW,
    stage: trunkStage(nAll, art.trunkStages, cfg),
    spine,
    roots,
    leader,
  };
  return {
    trunk,
    branches: out,
    leaves,
    washes,
    ground: { width: groundW, height: groundW * 0.3 },
    maturity: m,
    bounds,
    treeBounds,
  };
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
    const strips = br.tip ? [...br.segments, br.tip] : br.segments;
    for (const s of strips) {
      for (let j = 1; j < s.points.length; j++) {
        const a = s.points[j - 1];
        const b = s.points[j];
        const d = distToSegment(x, y, a.x, a.y, b.x, b.y) - Math.max(a.t, b.t) / 2;
        if (d < bestD) {
          bestD = d;
          best = br.id;
        }
      }
    }
    for (const f of br.figs) {
      const d = Math.hypot(x - f.x, y - f.y) - f.size / 2;
      if (d < bestD) {
        bestD = d;
        best = br.id;
      }
    }
    const lx = br.label.align === 'left' ? br.label.x + 50 : br.label.x - 50;
    const d = Math.max(Math.abs(x - lx) - 55, Math.abs(y - (br.label.y - 6)) - 12);
    if (d < bestD) {
      bestD = d;
      best = br.id;
    }
  }
  return bestD <= slop ? best : null;
}
