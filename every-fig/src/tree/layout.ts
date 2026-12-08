/**
 * Pure tree layout: branches + entry segments in, drawable geometry out.
 * No React, no Skia, so it can be unit tested and reused (feed previews, sharing).
 *
 * World coordinates: the trunk base is at (0, 0); y grows downward like the
 * screen, so the tree grows into negative y.
 *
 * Structure
 * - LIMBS: the trunk grows a main limb on its own about every 8-10 paths (see placement.ts).
 *   Limbs are structure only: no entries, no label, not tappable. They lengthen and thicken a
 *   little with every path that sprouts from them.
 * - BRANCHES: every path is a branch. It sprouts from its stored point along its limb (or the
 *   trunk, for paths made before there were limbs), at its stored angle.
 * - FORKS: a sub-path grows as a fork off its parent path. Nothing else splits a branch.
 * - Each entry is one curved segment. Branches wander in slow waves and many end in a curl.
 * - The trunk gets taller with every path and entry, and new limbs grow near its top.
 * - Everything is placed from stored values and creation order, never from what came later,
 *   so earlier parts never move and a time lapse (the same data cut at a moment) replays exactly.
 * - Wood thickness follows how much grows beyond each point, so the trunk carries it all.
 * - Nothing withers: no input about time since the last entry is used.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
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
  kind: 'segment' | 'tip' | 'root' | 'limb';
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

/** A main limb: drawn wood only. */
export interface LimbGeom {
  id: string;
  side: -1 | 1;
  /** Center line from the trunk out; t = thickness there. */
  spine: SpinePoint[];
  /** The spine cut into segment-length pieces so the wood art tiles naturally. */
  pieces: Strip[];
  tip: Strip | null;
  length: number;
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
  /** The crown limb: above the last limb the trunk curves into one more limb with a fine tip. */
  leader: Strip[];
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TreeLayout {
  trunk: TrunkGeom;
  /** Main limbs, drawn over the branches that sprout from them and under the trunk. */
  limbs: LimbGeom[];
  /** In drawing order: deepest forks first, branches from the trunk last. */
  branches: BranchGeom[];
  leaves: SpriteGeom[];
  /** Background leaf clusters drawn behind the wood. */
  clusters: SpriteGeom[];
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
  clusterVariants: number;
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

export interface TreeInput {
  limbs?: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
}

/** Point at arc distance d along a polyline (clamped to its ends), with heading and thickness. */
function pointAt(pts: SpinePoint[], d: number): SpinePoint {
  let acc = 0;
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1];
    const b = pts[j];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + len >= d || j === pts.length - 1) {
      const f = len > 0 ? clamp((d - acc) / len, 0, 1) : 0;
      return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), t: lerp(a.t, b.t, f), h: b.h };
    }
    acc += len;
  }
  return pts[0];
}

export function layoutTree(tree: TreeInput, art: ArtCounts, cfg: GrowthConfig = GROWTH): TreeLayout {
  const T = cfg.trunk;
  const B = cfg.branch;
  const F = cfg.foliage;
  const LC = cfg.limb;
  const branchesIn = tree.branches;
  const segmentsIn = tree.segments;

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
  const ownPaths: Branch[] = [];
  for (const b of branches) {
    const p = parentOf(b);
    if (!p) {
      ownPaths.push(b);
      continue;
    }
    const pe = ents(p.id);
    let at = b.forkEntryId ? pe.findIndex((e) => e.id === b.forkEntryId) : -1;
    if (at < 0) {
      // Default: the parent's latest entry made before this sub-path began.
      pe.forEach((e, i) => {
        if (e.createdAt <= b.createdAt) at = i;
      });
      if (at < 0) at = pe.length - 1;
    }
    const list = children.get(p.id) ?? [];
    list.push({ b, at });
    children.set(p.id, list);
  }

  // Entries in each path's whole subtree (itself + its sub-paths), for wood thickness.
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

  // Stand-ins for placement fields missing on old rows, from the path's own seed.
  const placeRand = (b: Branch) => rng(b.layoutSeed ^ hashString(b.id + ':place'));
  const angleOf = (b: Branch) => b.angle ?? lerp(B.angleMin, B.angleMax, placeRand(b)());
  const attachOf = (b: Branch) => {
    if (b.attachT !== null && b.attachT !== undefined) return clamp(b.attachT, 0, 1);
    const r = placeRand(b);
    r();
    return r();
  };

  // ---- Timeline: the trunk's height at any moment ------------------------------------------
  const nAll = branches.length;
  const m = maturity(nAll, cfg);
  const pathTimes = branches.map((b) => b.createdAt).sort();
  const entryTimes = segmentsIn
    .filter((s) => byId.has(s.branchId))
    .map((s) => s.createdAt)
    .sort();
  const before = (list: string[], iso: string) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] < iso) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const pathHeight = (n: number) =>
    Math.min(n, T.youngPaths) * T.heightPerPathYoung + Math.max(0, n - T.youngPaths) * T.heightPerPath;
  const grownBy = (iso: string) => pathHeight(before(pathTimes, iso)) + before(entryTimes, iso) * T.heightPerEntry;
  const swayX = (y: number) => {
    const env = clamp(-y / 300, 0, 1); // the base stays planted
    return T.swayAmplitude * env * Math.sin((-y / T.swayWavelength) * TAU + 0.8);
  };
  /** Minimum distance between branch attach points: about 1.5 leaf clumps. */
  const gap = F.clumpSize * F.attachGap;
  /**
   * Takes the first free spot at or beyond `want` (at least `gap` from every spot already taken).
   * Spots are taken in the order the tree grew, so earlier ones never move; when the wanted spot
   * is crowded the new one goes further out, and the trunk or limb grows to make room.
   */
  const takeSpot = (taken: { d: number; side: number }[], want: number, side: number) => {
    // Opposite sides of the trunk are apart already: they need only half the gap.
    const need = (o: number) => (o === side ? gap : gap / 2);
    let d = want;
    for (let moved = true; moved; ) {
      moved = false;
      for (const t of taken)
        if (Math.abs(t.d - d) < need(t.side) - 1e-9) {
          d = t.d + need(t.side);
          moved = true;
        }
    }
    taken.push({ d, side });
    return d;
  };

  // ---- Limbs (structure) and which paths sprout from where ------------------------------------
  const limbs = [...(tree.limbs ?? [])].sort((a, b) => a.ordinal - b.ordinal || (a.createdAt < b.createdAt ? -1 : 1));
  const limbIds = new Set(limbs.map((l) => l.id));
  const onLimb = new Map<string, Branch[]>();
  const onTrunk: Branch[] = [];
  for (const b of ownPaths) {
    if (b.limbId && limbIds.has(b.limbId)) {
      const list = onLimb.get(b.limbId) ?? [];
      list.push(b);
      onLimb.set(b.limbId, list);
    } else onTrunk.push(b);
  }

  // Heights on the trunk (above the ground) for limbs and for paths made before there were limbs,
  // in the order they grew. Paths sprout at varied heights; limbs near the top of the day.
  const trunkItems = [
    ...limbs.map((l) => ({ id: l.id, side: l.side as number, at: l.createdAt, want: T.groundClearance + grownBy(l.createdAt) })),
    ...onTrunk.map((b, i) => ({
      id: b.id,
      side: (b.side ?? (i % 2 === 0 ? -1 : 1)) as number,
      at: b.createdAt,
      want: T.groundClearance + grownBy(b.createdAt) * (0.35 + 0.65 * attachOf(b)),
    })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  const trunkTaken: { d: number; side: number }[] = [];
  const heightOn = new Map<string, number>();
  for (const it of trunkItems) heightOn.set(it.id, takeSpot(trunkTaken, it.want, it.side));
  // The trunk ends just above its highest limb (or branch), where it curves into the crown limb;
  // the crown limb keeps growing with every path and entry, so the tree always gets taller.
  const grownAll = pathHeight(pathTimes.length) + entryTimes.length * T.heightPerEntry;
  const H = Math.max(T.groundClearance, ...trunkTaken.map((t) => t.d)) + T.topMargin;

  interface Sprout {
    b: Branch;
    x: number;
    y: number;
    side: -1 | 1;
    angle: number;
    dist: number;
  }
  const sprouts: Sprout[] = [];
  const limbGeoms: LimbGeom[] = [];
  /** What the trunk carries: thickness of each limb or path where it joins, and how high. */
  const trunkLoads: { h: number; t: number }[] = [];

  for (const limb of limbs) {
    const paths = onLimb.get(limb.id) ?? [];
    const pathsBy = (iso: string) => before(pathTimes, iso) - before(pathTimes, limb.createdAt);
    // Its length when the i-th path on it was made: grows a little per path on it, and slowly
    // with the whole tree (so the crown widens as the tree rises).
    const lenAt = (i: number, iso: string) => LC.baseLength + LC.lengthPerPath * i + LC.lengthPerTreePath * Math.max(0, pathsBy(iso));
    const taken: { d: number; side: number }[] = [];
    const dists = paths.map((b, i) => takeSpot(taken, Math.max(attachOf(b), LC.attachMin) * lenAt(i, b.createdAt), 0));
    const length = Math.max(
      LC.baseLength + LC.lengthPerPath * paths.length + LC.lengthPerTreePath * (pathTimes.length - before(pathTimes, limb.createdAt)),
      ...dists.map((d) => d + LC.tipRoom),
    );
    const loads = paths.map((b) => thick(subtree(b.id)));
    const tAt = (d: number) => {
      let sum = 0;
      paths.forEach((_, i) => {
        if (dists[i] >= d - 1e-9) sum += loads[i] * loads[i];
      });
      return LC.tipThickness + LC.baseExtra * (1 - d / length) + T.pipeFactor * Math.sqrt(sum);
    };
    // The center line: fixed-length steps from the trunk with gentle seeded bends, so a longer
    // limb only adds to its end and never reshapes what was already there.
    const r = rng(limb.seed ^ hashString(limb.id));
    const phase = r() * TAU;
    const freq = 0.25 + r() * 0.2;
    const y0 = -heightOn.get(limb.id)!;
    let x = swayX(y0);
    let y = y0;
    const spine: SpinePoint[] = [{ x, y, t: 0, h: screenAngle(limb.angle, limb.side) }];
    const steps = Math.ceil(length / LC.stepLength);
    for (let k = 1; k <= steps; k++) {
      const a = clamp(limb.angle + LC.wave * Math.sin(k * freq + phase), 5, 85);
      const len = Math.min(LC.stepLength, length - (k - 1) * LC.stepLength);
      x += limb.side * Math.cos(a * DEG) * len;
      y += -Math.sin(a * DEG) * len;
      spine.push({ x, y, t: 0, h: screenAngle(a, limb.side) });
    }
    let acc = 0;
    spine.forEach((p, k) => {
      if (k > 0) acc += Math.hypot(p.x - spine[k - 1].x, p.y - spine[k - 1].y);
      p.t = tAt(acc);
    });
    trunkLoads.push({ h: -y0, t: spine[0].t });
    // Cut into segment-length pieces so the wood art tiles like a branch's segments.
    const per = Math.max(2, Math.round(B.segmentLength / LC.stepLength));
    const pieces: Strip[] = [];
    for (let k = 0; k < spine.length - 1; k += per) {
      pieces.push({
        kind: 'limb',
        variant: 1 + ((hashString(limb.id) + k) % art.segmentVariants),
        depth: -1,
        points: spine.slice(k, Math.min(spine.length, k + per + 1)),
        flip: limb.side < 0,
        branchId: '',
        entryId: '',
      });
    }
    // A short tapering tip, so the limb ends like living wood.
    const end = spine[spine.length - 1];
    const ta = limb.angle + LC.wave * Math.sin((steps + 1) * freq + phase);
    const tipPts: SpinePoint[] = [end];
    let tx = end.x;
    let ty = end.y;
    for (let j = 1; j <= 3; j++) {
      tx += limb.side * Math.cos((ta + j * 8) * DEG) * 14;
      ty += -Math.sin((ta + j * 8) * DEG) * 14;
      tipPts.push({ x: tx, y: ty, t: end.t, h: screenAngle(ta + j * 8, limb.side) });
    }
    limbGeoms.push({
      id: limb.id,
      side: limb.side,
      spine,
      pieces,
      tip: { kind: 'tip', variant: 1, depth: -1, points: tipPts, flip: limb.side < 0, branchId: '', entryId: '' },
      length,
    });
    paths.forEach((b, i) => {
      const p = pointAt(spine, dists[i]);
      sprouts.push({ b, x: p.x, y: p.y, side: b.side ?? limb.side, angle: angleOf(b), dist: dists[i] + 120 });
    });
  }

  onTrunk.forEach((b, i) => {
    const y = -heightOn.get(b.id)!;
    const side: -1 | 1 = b.side ?? (i % 2 === 0 ? -1 : 1);
    sprouts.push({ b, x: swayX(y), y, side, angle: angleOf(b), dist: 0 });
    trunkLoads.push({ h: -y, t: thick(subtree(b.id)) });
  });

  // ---- Trunk -----------------------------------------------------------------------
  // Thick at the base, tapering to a fine tip; never thinner than the limbs above it need, so it
  // narrows as it splits into them.
  // Each limb or path's share fades out smoothly above where it joins (over a few of its own
  // thicknesses), so the trunk wraps each joint and narrows gradually: no ledge, no notch.
  const pipeAbove = (h: number) => {
    let sum = 0;
    for (const l of trunkLoads) {
      const d = h - l.h;
      const D = l.t * 2.5 + 40;
      const w = d <= 0 ? 1 : d >= D ? 0 : 1 - (3 * (d / D) ** 2 - 2 * (d / D) ** 3);
      sum += l.t * l.t * w;
    }
    return T.pipeFactor * Math.sqrt(sum);
  };
  const baseW = Math.max(trunkWidth(nAll, cfg), pipeAbove(-Infinity));
  // Never down to a point: at the top it is still as thick as the crown limb it curves into.
  const widthAt = (y: number) => {
    const h = Math.max(0, -y);
    return Math.max(baseW * T.topFraction, baseW * Math.pow(1 - clamp(h / H, 0, 1) * (1 - T.topFraction), 1.4), pipeAbove(h));
  };
  const spine: SpinePoint[] = [];
  const steps = Math.max(8, Math.ceil(H / 14));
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
  const clusters: SpriteGeom[] = [];

  /**
   * A clump of leaves at a point on the wood: a few leaves whose stems sit at the wood's edges and
   * fan outward, away from the wood, so the branch itself stays visible through the clump.
   */
  const clump = (p: SpinePoint, r: () => number, scale: number) => {
    const n = F.leavesPerClump[0] + Math.floor(r() * (F.leavesPerClump[1] - F.leavesPerClump[0] + 1));
    for (let j = 0; j < n; j++) {
      const sideOf = j % 2 ? -1 : 1;
      const along = (r() - 0.5) * F.clumpSize * 0.5;
      leaves.push({
        x: p.x + Math.cos(p.h) * along - Math.sin(p.h) * sideOf * p.t * 0.45,
        y: p.y + Math.sin(p.h) * along + Math.cos(p.h) * sideOf * p.t * 0.45,
        angle: p.h + sideOf * (0.55 + r() * 0.85),
        size: lerp(F.leafSizeMin, F.leafSizeMax, r()) * scale,
        variant: 1 + Math.floor(r() * art.leafVariants),
      });
    }
  };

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
      const clumps = Math.floor(F.clumpsPerSegment * leafy + lr());
      for (let j = 0; j < clumps; j++) clump(pts[1 + Math.floor(lr() * N)], lr, 0.8 + 0.2 * leafy);
      if (leafy > 0.35 && lr() < F.clusterChance) {
        const p = pts[Math.floor(N / 2)];
        clusters.push({
          x: p.x + (lr() - 0.5) * 70,
          y: p.y + (lr() - 0.6) * 70,
          angle: lr() * TAU,
          size: lerp(F.clusterSizeMin, F.clusterSizeMax, lr()),
          variant: 1 + Math.floor(lr() * art.clusterVariants),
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
      // Clumps of leaves around the tip.
      for (let j = 0; j < F.tipClumps; j++) clump(pts[Math.min(pts.length - 1, Math.floor((pts.length * (j + 1)) / F.tipClumps))], tr, 1);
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

    // The label sits at the branch tip (the view decides exactly where, so labels never collide).
    const tipEnd = tip ? tip.points[tip.points.length - 1] : { x, y };
    const label = { x: tipEnd.x, y: tipEnd.y, align: (side < 0 ? 'right' : 'left') as 'left' | 'right' };

    // Forks, each from the end of the entry where it split off.
    const kidGeoms: BranchGeom[] = [];
    kids.forEach((c, ci) => {
      const at =
        c.at >= 0 && ends[c.at] ? ends[c.at] : { x: start.x, y: start.y, a: a0, t: thick(remaining(0)), dist: dist0 };
      const kr = rng(c.b.layoutSeed ^ hashString(c.b.id + ':fork'));
      // The stored angle is the offset from the parent's direction; old rows: mostly upward.
      const offset = c.b.angle ?? (ci % 3 === 1 ? -1 : 1) * lerp(B.forkAngleMin, B.forkAngleMax, kr());
      const ka0 = clamp(at.a + offset, B.minAngle, B.maxAngle);
      const kpref = clamp(lerp(ka0, pref, 0.35) + (kr() - 0.4) * 12, B.minAngle + 10, B.maxAngle - 20);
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

  for (const sp of sprouts) {
    const r = rng(sp.b.layoutSeed ^ hashString(sp.b.id + ':start'));
    const pref = clamp(sp.angle - 4 + (r() - 0.5) * 10, B.minAngle + 10, B.maxAngle - 30);
    out.push(...grow(sp.b, { x: sp.x, y: sp.y }, sp.angle, pref, sp.side, 0, sp.dist));
  }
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
  // The crown limb: above the last limb the trunk curves (away from the newest limb) into one
  // more limb that tapers to a fine tip, with leaf clumps all along it. Nothing straight or blunt
  // shows at the top.
  // It starts a little inside the trunk's top, so the trunk's end is hidden under it: no seam.
  const tipOfTrunk = spine[spine.length - 1];
  let ti = spine.length - 1;
  const startY = tipOfTrunk.y + tipOfTrunk.t * 1.6;
  while (ti > 0 && spine[ti].y < startY) ti--;
  // Exactly at startY (between two spine samples), so the tree still grows smoothly.
  const s0 = spine[ti];
  const s1 = spine[Math.min(spine.length - 1, ti + 1)];
  const sf = s1.y === s0.y ? 0 : Math.min(1, Math.max(0, (startY - s0.y) / (s1.y - s0.y)));
  const top = { x: lerp(s0.x, s1.x, sf), y: lerp(s0.y, s1.y, sf), t: lerp(s0.t, s1.t, sf) };
  const lastLimb = limbs[limbs.length - 1];
  const leadSide: -1 | 1 = lastLimb ? (-lastLimb.side as -1 | 1) : 1;
  const leadLen = T.crownLimbBase + T.crownLimbPerGrowth * grownAll;
  const leadSteps = Math.max(6, Math.ceil(leadLen / LC.stepLength));
  // Up through the trunk's top, then the curve from where the trunk ends.
  const lp: SpinePoint[] = [{ x: top.x, y: top.y, t: top.t, h: -Math.PI / 2 }];
  {
    let x = tipOfTrunk.x;
    let y = tipOfTrunk.y;
    lp.push({ x, y, t: top.t, h: -Math.PI / 2 });
    for (let k = 1; k <= leadSteps; k++) {
      const f = k / leadSteps;
      // Up at first, bending outward, then lifting again near the tip.
      const a = 90 - T.crownLimbBend * (f * f * (3 - 2 * f)) + 8 * Math.max(0, f - 0.75) * 4;
      x += leadSide * Math.cos(a * DEG) * (leadLen / leadSteps);
      y += -Math.sin(a * DEG) * (leadLen / leadSteps);
      lp.push({ x, y, t: lerp(top.t, LC.tipThickness * 0.6, Math.pow(f, 0.8)), h: screenAngle(a, leadSide) });
    }
  }
  const leader: Strip[] = [];
  const lper = Math.max(2, Math.round(B.segmentLength / LC.stepLength));
  for (let k = 0; k < lp.length - 1; k += lper) {
    leader.push({ kind: 'limb', variant: 1 + (k % art.segmentVariants), depth: 0, points: lp.slice(k, Math.min(lp.length, k + lper + 1)), flip: leadSide < 0, branchId: '', entryId: '' });
  }
  {
    const e = lp[lp.length - 1];
    const tipPts: SpinePoint[] = [e];
    for (let j = 1; j <= 3; j++) {
      const a = 90 - T.crownLimbBend + 8 + j * 5;
      tipPts.push({ x: e.x + leadSide * Math.cos(a * DEG) * 12 * j, y: e.y - Math.sin(a * DEG) * 12 * j, t: e.t, h: screenAngle(a, leadSide) });
    }
    leader.push({ kind: 'tip', variant: 1, depth: 0, points: tipPts, flip: leadSide < 0, branchId: '', entryId: '' });
  }
  // Covered by leaves: clumps along its outer part and a couple of background clusters.
  const lr = rng(0x1eade5);
  for (let k = Math.floor(lp.length * 0.3); k < lp.length; k += 2) clump(lp[k], lr, 1);
  for (const p of leader[leader.length - 1].points) clump(p, lr, 1);
  // A clump where the trunk turns into the crown limb.
  clump(lp[Math.min(lp.length - 1, 3)], lr, 1);
  for (let j = 0; j < 3; j++) {
    const p = lp[Math.floor(lp.length * (0.45 + j * 0.25)) - (j === 2 ? 1 : 0)];
    clusters.push({ x: p.x + (lr() - 0.5) * 40, y: p.y + (lr() - 0.5) * 30, angle: lr() * TAU, size: lerp(F.clusterSizeMin, F.clusterSizeMax, lr()), variant: 1 + (j % art.clusterVariants) });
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
  for (const l of limbGeoms) for (const p of [...l.spine, ...(l.tip?.points ?? [])]) include(p.x, p.y, p.t);
  for (const st of leader) for (const p of st.points) include(p.x, p.y, p.t);
  for (const l of leaves) include(l.x, l.y, l.size);
  const groundW = Math.max(440, baseW * 9);
  include(-groundW / 2, 0);
  include(groundW / 2, 0);
  const treeBounds = { ...bounds };
  for (const br of out) include(br.label.x + br.side * 160, br.label.y, 20);

  const trunk: TrunkGeom = {
    height: H,
    baseWidth: baseW,
    topWidth: top.t,
    stage: trunkStage(nAll, art.trunkStages, cfg),
    spine,
    roots,
    leader,
  };
  return {
    trunk,
    limbs: limbGeoms,
    branches: out,
    leaves,
    clusters,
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
  }
  return bestD <= slop ? best : null;
}
