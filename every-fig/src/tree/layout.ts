/**
 * Pure tree layout: branches + entry segments in, drawable geometry out.
 * No React, no Skia, so it can be unit tested and reused (feed previews, sharing).
 *
 * World coordinates: the trunk base is at (0, 0); y grows downward like the
 * screen, so the tree grows into negative y.
 *
 * Structure (an oak or fig shape)
 * - The trunk is thick and keeps thickening. About a third of the way up it splits (the fork)
 *   into 2-4 MAIN LIMBS that angle outward and lengthen with every path and entry, so the crown
 *   spreads wide. Later SIDE LIMBS grow from the main limbs (see placement.ts). Limbs are
 *   structure only: no entries, no label, not tappable.
 * - BRANCHES: every path is a branch. It sprouts from its stored point along its limb (or the
 *   trunk, for paths made before the trunk split), at its stored angle.
 * - FORKS: a sub-path grows as a fork off its parent path. Nothing else splits a branch.
 * - Each entry is one curved segment. Branches wander in slow waves and many end in a curl.
 * - The tree gets taller and wider with every path and entry: the fork rises (the trunk grows)
 *   and the main limbs lengthen. Sizes are in fixed world units: leaves, grass and roots stay the
 *   same size however big the tree gets.
 * - Everything is placed from stored values and creation order, so the tree is drawn the same
 *   way every time, and a time lapse (the same data cut at a moment) replays exactly.
 * - Wood thickness follows how much grows beyond each point, so the trunk carries it all.
 * - Nothing withers: no input about time since the last entry is used.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { isMainLimb } from './placement';
import { hashString, pickVersion, pickWeighted, rng } from './random';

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

/** A limb (a main limb from the fork, or a side limb off a main limb): drawn wood only. */
export interface LimbGeom {
  id: string;
  side: -1 | 1;
  main: boolean;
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
  /** The main limb drawn as one piece of wood with the trunk (the most upright one), so the fork has no seam. */
  lead: string;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TreeLayout {
  trunk: TrunkGeom;
  /** Side limbs, then main limbs: drawn over the branches that sprout from them and under the trunk. */
  limbs: LimbGeom[];
  /** In drawing order: deepest forks first, branches from the trunk last. */
  branches: BranchGeom[];
  leaves: SpriteGeom[];
  /** Background leaf clusters drawn behind the wood. */
  clusters: SpriteGeom[];
  /** Grass tufts on the ground, a fixed size. */
  grass: SpriteGeom[];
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
  grassVariants: number;
  /** Fig drawings (1 if left out). */
  figVariants?: number;
  /** How often each leaf drawing is picked as a path's main or second leaf (by version; equal if left out). */
  leafWeights?: number[];
}

/** Out of 100 leaves on a path, about this many use its second drawing; the rest use its main one. */
const SECOND_LEAF_SHARE = 18;
/** Figs are drawn this many times the size of a mid-sized leaf. */
const FIG_TO_LEAF = 1.2;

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
  // The main limbs the trunk splits into, and side limbs that grow from them. A tree with no
  // limbs yet (no paths) still ends in one: a young leader.
  const mains: Limb[] = limbs.filter((l) => isMainLimb(l.userId, l.ordinal, cfg));
  const sides: Limb[] = limbs.filter((l) => !isMainLimb(l.userId, l.ordinal, cfg));
  if (!mains.length)
    mains.push({ id: '', userId: '', ordinal: 0, side: 1, angle: 82, seed: 7, createdAt: '' });
  // Each side limb grows from a main limb on its side (the one with the fewest side limbs so far).
  const sidesOn = new Map<string, Limb[]>(mains.map((ml) => [ml.id, []]));
  for (const sl of sides) {
    const pool = mains.filter((ml) => ml.side === sl.side);
    const host = (pool.length ? pool : mains).reduce((a, b) => (sidesOn.get(b.id)!.length < sidesOn.get(a.id)!.length ? b : a));
    sidesOn.get(host.id)!.push(sl);
  }

  // ---- The fork: where the trunk splits (about a third of the way up) -------------------------
  const forkAt = (iso: string | null) => {
    const np = iso === null ? pathTimes.length : before(pathTimes, iso);
    const ne = iso === null ? entryTimes.length : before(entryTimes, iso);
    return T.forkBase + T.forkPerPath * np + T.forkPerEntry * ne;
  };
  // Provisional fork height: the crown is laid out from here, then the fork is set (below) so it
  // sits about a third of the way up the finished tree, and the crown lifted to it.
  const H0 = forkAt(null);
  let H = H0;
  // Paths made before the trunk split (old trees) sprout from the trunk below the fork.
  const trunkTaken: { d: number; side: number }[] = [];
  const heightOn = new Map<string, number>();
  onTrunk.forEach((b, i) => {
    const side = b.side ?? (i % 2 === 0 ? -1 : 1);
    const want = T.groundClearance + (forkAt(b.createdAt) - T.groundClearance) * (0.35 + 0.65 * attachOf(b));
    heightOn.set(b.id, Math.min(H - 20, takeSpot(trunkTaken, want, side)));
  });

  interface Sprout {
    b: Branch;
    x: number;
    y: number;
    side: -1 | 1;
    angle: number;
    dist: number;
    trunk?: boolean;
  }
  const sprouts: Sprout[] = [];
  const limbGeoms: LimbGeom[] = [];
  /** Legacy paths straight off the trunk: thickness where each joins, and how high. */
  const trunkLoads: { h: number; t: number }[] = [];
  const smooth = (v: number) => {
    const c = clamp(v, 0, 1);
    return c * c * (3 - 2 * c);
  };

  /** Cuts a spine into segment-length pieces (so the wood art tiles) and adds a short tapering tip. */
  const limbGeom = (limb: Limb, spine: SpinePoint[], length: number, tipAngle: number, main: boolean): LimbGeom => {
    const per = Math.max(2, Math.round(B.segmentLength / LC.stepLength));
    const pieces: Strip[] = [];
    for (let k = 0; k < spine.length - 1; k += per) {
      pieces.push({
        kind: 'limb',
        variant: 1 + ((hashString(limb.id) + k) % art.segmentVariants),
        depth: main ? -2 : -1,
        points: spine.slice(k, Math.min(spine.length, k + per + 1)),
        flip: limb.side < 0,
        branchId: '',
        entryId: '',
      });
    }
    const end = spine[spine.length - 1];
    const tipPts: SpinePoint[] = [end];
    let tx = end.x;
    let ty = end.y;
    for (let j = 1; j <= 3; j++) {
      const a = tipAngle + j * 8;
      tx += limb.side * Math.cos(a * DEG) * 14;
      ty += -Math.sin(a * DEG) * 14;
      tipPts.push({ x: tx, y: ty, t: end.t, h: screenAngle(a, limb.side) });
    }
    return {
      id: limb.id,
      side: limb.side,
      main,
      spine,
      pieces,
      tip: { kind: 'tip', variant: 1, depth: main ? -2 : -1, points: tipPts, flip: limb.side < 0, branchId: '', entryId: '' },
      length,
    };
  };
  const setThickness = (spine: SpinePoint[], tAt: (d: number) => number) => {
    let acc = 0;
    spine.forEach((p, k) => {
      if (k > 0) acc += Math.hypot(p.x - spine[k - 1].x, p.y - spine[k - 1].y);
      p.t = tAt(acc);
    });
  };
  /** Pipe model: thickness at distance d = what grows from beyond d. */
  const pipeBeyond = (dists: number[], loads: number[], d: number) => {
    let sum = 0;
    dists.forEach((x, i) => {
      if (x >= d - 1e-9) sum += loads[i] * loads[i];
    });
    return LC.pipeFactor * Math.sqrt(sum);
  };

  // A main limb's length when something was made on it: grows with every path and entry since it grew.
  const sinceLimb = (limb: Limb, iso: string | null) => {
    const p0 = limb.createdAt ? before(pathTimes, limb.createdAt) : 0;
    const e0 = limb.createdAt ? before(entryTimes, limb.createdAt) : 0;
    const p1 = iso === null ? pathTimes.length : before(pathTimes, iso);
    const e1 = iso === null ? entryTimes.length : before(entryTimes, iso);
    return { paths: Math.max(0, p1 - p0), entries: Math.max(0, e1 - e0) };
  };
  /** Length when `own` paths and side limbs had grown from it: mostly from what it carries, a little from the whole tree. */
  const mainLenAt = (limb: Limb, iso: string | null, own: number) => {
    const g = sinceLimb(limb, iso);
    return LC.mainBaseLength + LC.mainLengthPerOwn * own + LC.mainLengthPerPath * g.paths + LC.mainLengthPerEntry * g.entries;
  };

  // The lead: the most upright main limb, drawn as one piece of wood with the trunk (no seam).
  const lead = mains.reduce((a, b) => (b.angle > a.angle ? b : a));
  const forkX = swayX(-H);
  const mainGeoms: { limb: Limb; geom: LimbGeom; dists: number[]; loads: number[] }[] = [];

  for (const ml of mains) {
    const paths = onLimb.get(ml.id) ?? [];
    const subs = sidesOn.get(ml.id) ?? [];
    // Spots along it, in the order things grew: paths and side limbs.
    const items = [
      ...paths.map((b) => ({ kind: 'path' as const, b, at: b.createdAt, id: b.id })),
      ...subs.map((sl) => ({ kind: 'limb' as const, sl, at: sl.createdAt, id: sl.id })),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
    const taken: { d: number; side: number }[] = [];
    const distOf = new Map<string, number>();
    for (const [k, it] of items.entries()) {
      const len = mainLenAt(ml, it.at, k + 1);
      const f =
        it.kind === 'path'
          ? Math.max(attachOf(it.b), LC.mainAttachMin)
          : lerp(LC.sideAtMin, LC.sideAtMax, rng(it.sl.seed ^ 0x51de)());
      distOf.set(it.id, takeSpot(taken, f * len, 0));
    }
    const length = Math.max(mainLenAt(ml, null, items.length), ...[...distOf.values()].map((d) => d + LC.tipRoom));
    // The center line: fixed-length steps from the fork, steeper at first, spreading out further
    // along, with a gentle seeded wave. A longer limb only adds to its end.
    const r = rng(ml.seed ^ hashString(ml.id + ':main'));
    const phase = r() * TAU;
    const freq = 0.22 + r() * 0.15;
    const isLead = ml === lead;
    const y0 = isLead ? -H : -H + Math.min(40, H * 0.12);
    let x = isLead ? forkX : swayX(y0);
    let y = y0;
    const angleAt = (d: number) =>
      clamp(
        ml.angle + LC.mainLift * (1 - smooth(d / 220)) - LC.mainSpread * smooth(d / LC.mainSpreadOver) + LC.wave * Math.sin((d / LC.stepLength) * freq + phase) * smooth(d / 160),
        8,
        86,
      );
    const spine: SpinePoint[] = [{ x, y, t: 0, h: screenAngle(angleAt(0), ml.side) }];
    const steps = Math.ceil(length / LC.stepLength);
    for (let k = 1; k <= steps; k++) {
      const d0 = (k - 1) * LC.stepLength;
      const len = Math.min(LC.stepLength, length - d0);
      const a = angleAt(d0 + len / 2);
      x += ml.side * Math.cos(a * DEG) * len;
      y += -Math.sin(a * DEG) * len;
      spine.push({ x, y, t: 0, h: screenAngle(angleAt(d0 + len), ml.side) });
    }
    const geom = limbGeom(ml, spine, length, angleAt(length), true);
    const dists: number[] = [];
    const loads: number[] = [];
    paths.forEach((b) => {
      const d = distOf.get(b.id)!;
      dists.push(d);
      loads.push(thick(subtree(b.id)));
      const p = pointAt(spine, d);
      sprouts.push({ b, x: p.x, y: p.y, side: b.side ?? ml.side, angle: angleOf(b), dist: d + 160 });
    });
    mainGeoms.push({ limb: ml, geom, dists, loads });

    // Side limbs growing from it.
    for (const sl of subs) {
      const sp = onLimb.get(sl.id) ?? [];
      const at = distOf.get(sl.id)!;
      const pathsBy = (iso: string) => before(pathTimes, iso) - before(pathTimes, sl.createdAt);
      const lenAt = (i: number, iso: string) => LC.baseLength + LC.lengthPerPath * i + LC.lengthPerTreePath * Math.max(0, pathsBy(iso));
      const stk: { d: number; side: number }[] = [];
      const sd = sp.map((b, i) => takeSpot(stk, Math.max(attachOf(b), LC.attachMin) * lenAt(i, b.createdAt), 0));
      const slen = Math.max(
        LC.baseLength + LC.lengthPerPath * sp.length + LC.lengthPerTreePath * (pathTimes.length - before(pathTimes, sl.createdAt)),
        ...sd.map((d) => d + LC.tipRoom),
      );
      const sloads = sp.map((b) => thick(subtree(b.id)));
      const sr = rng(sl.seed ^ hashString(sl.id));
      const sph = sr() * TAU;
      const sfreq = 0.25 + sr() * 0.2;
      const p0 = pointAt(spine, at);
      let sx = p0.x;
      let sy = p0.y;
      const sspine: SpinePoint[] = [{ x: sx, y: sy, t: 0, h: screenAngle(sl.angle, sl.side) }];
      const ssteps = Math.ceil(slen / LC.stepLength);
      for (let k = 1; k <= ssteps; k++) {
        const a = clamp(sl.angle + LC.wave * Math.sin(k * sfreq + sph), 5, 85);
        const len = Math.min(LC.stepLength, slen - (k - 1) * LC.stepLength);
        sx += sl.side * Math.cos(a * DEG) * len;
        sy += -Math.sin(a * DEG) * len;
        sspine.push({ x: sx, y: sy, t: 0, h: screenAngle(a, sl.side) });
      }
      setThickness(sspine, (d) => LC.tipThickness + LC.baseExtra * (1 - d / slen) + pipeBeyond(sd, sloads, d));
      limbGeoms.push(limbGeom(sl, sspine, slen, sl.angle + LC.wave * Math.sin((ssteps + 1) * sfreq + sph), false));
      dists.push(at);
      loads.push(sspine[0].t);
      sp.forEach((b, i) => {
        const p = pointAt(sspine, sd[i]);
        sprouts.push({ b, x: p.x, y: p.y, side: b.side ?? sl.side, angle: angleOf(b), dist: at + sd[i] + 160 });
      });
    }
  }
  // Main limb thickness (now that the side limbs on them are known); the fork's width follows.
  let forkSum = 0;
  let thickestMain = 0;
  for (const mg of mainGeoms) {
    const L = mg.geom.length;
    setThickness(mg.geom.spine, (d) => LC.mainTipThickness + LC.mainBaseExtra * (0.4 + 0.6 * m) * (1 - d / L) + pipeBeyond(mg.dists, mg.loads, d));
    forkSum += mg.geom.spine[0].t ** 2;
    thickestMain = Math.max(thickestMain, mg.geom.spine[0].t);
  }
  // Never thinner at the fork than any limb it splits into (no ledge).
  const forkW = Math.max(LC.forkPipeFactor * Math.sqrt(forkSum), thickestMain);

  onTrunk.forEach((b, i) => {
    const y = -heightOn.get(b.id)!;
    const side: -1 | 1 = b.side ?? (i % 2 === 0 ? -1 : 1);
    sprouts.push({ b, x: swayX(y), y, side, angle: angleOf(b), dist: 0, trunk: true });
    trunkLoads.push({ h: -y, t: thick(subtree(b.id)) });
  });

  // ---- Trunk -----------------------------------------------------------------------
  // Thick at the base (and thicker with every branch, no cap), narrowing to the fork, where it is
  // as thick as the main limbs it splits into need.
  // Each legacy path's share fades out smoothly above where it joins, so there's no ledge.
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
  const baseW = Math.max(trunkWidth(nAll, cfg), forkW * 1.3, pipeAbove(-Infinity));
  const topW = Math.max(baseW * T.topFraction, forkW);
  const widthAt = (y: number) => {
    const h = Math.max(0, -y);
    return Math.max(topW, baseW * Math.pow(1 - clamp(h / H, 0, 1) * (1 - topW / baseW), 1.25), pipeAbove(h));
  };
  // The lead limb leaves the fork as thick as the trunk there and narrows into its own width.
  {
    const ls = mainGeoms.find((g) => g.limb === lead)!.geom.spine;
    const over = Math.max(60, topW * 2.2);
    let acc = 0;
    ls.forEach((p, k) => {
      if (k > 0) acc += Math.hypot(p.x - ls[k - 1].x, p.y - ls[k - 1].y);
      p.t = Math.max(p.t, lerp(topW, p.t, smooth(acc / over)));
    });
  }
  // Main limbs go after the side limbs in the list: drawn over them (and under the trunk).
  for (const mg of mainGeoms) limbGeoms.push(mg.geom);

  const out: BranchGeom[] = [];
  const leaves: SpriteGeom[] = [];
  const clusters: SpriteGeom[] = [];

  /**
   * A clump of leaves at a point on the wood: a few leaves whose stems sit at the wood's edges and
   * fan outward, away from the wood, so the branch itself stays visible through the clump.
   */
  // Each path has one main leaf drawing and an occasional second one, both picked from its stored
  // seed (weighted by art.leafWeights); which of the two a leaf uses comes from the seed and the
  // leaf's place on the path (`key`). So a tree always looks the same, a time lapse replays it
  // exactly, and none of it draws from an rng (the layout never shifts).
  const leafWeights = Array.from({ length: art.leafVariants }, (_, i) => art.leafWeights?.[i] ?? 1);
  const leafPair = (seed: number): [number, number] => {
    const main = pickWeighted(leafWeights, [], seed, 0x1eaf0001);
    const second = art.leafVariants > 1 ? pickWeighted(leafWeights, [main], seed, 0x1eaf0002) : main;
    return [main, second];
  };
  const clump = (p: SpinePoint, r: () => number, scale: number, seed: number, key: number) => {
    const [mainLeaf, secondLeaf] = leafPair(seed);
    const n = F.leavesPerClump[0] + Math.floor(r() * (F.leavesPerClump[1] - F.leavesPerClump[0] + 1));
    for (let j = 0; j < n; j++) {
      const sideOf = j % 2 ? -1 : 1;
      const along = (r() - 0.5) * F.clumpSize * 0.5;
      leaves.push({
        x: p.x + Math.cos(p.h) * along - Math.sin(p.h) * sideOf * p.t * 0.45,
        y: p.y + Math.sin(p.h) * along + Math.cos(p.h) * sideOf * p.t * 0.45,
        angle: p.h + sideOf * (0.55 + r() * 0.85),
        size: lerp(F.leafSizeMin, F.leafSizeMax, r()) * scale,
        variant: pickVersion(100, seed, key, j) <= SECOND_LEAF_SHARE ? secondLeaf : mainLeaf,
      });
      r(); // the draw that used to pick the drawing: kept so every later draw (and the layout) is unchanged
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
      for (let j = 0; j < clumps; j++) clump(pts[1 + Math.floor(lr() * N)], lr, 0.8 + 0.2 * leafy, br.layoutSeed, k * 64 + j);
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
      for (let j = 0; j < F.tipClumps; j++)
        clump(pts[Math.min(pts.length - 1, Math.floor((pts.length * (j + 1)) / F.tipClumps))], tr, 1, br.layoutSeed, 0x7fff0000 + j);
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
        figs.push({
          x: p.x,
          y: p.y + p.t * 0.4,
          angle: (fr() - 0.5) * 0.35,
          // About 1.2x an average leaf, so a fig reads clearly among them (drawn over the leaves).
          size: FIG_TO_LEAF * lerp(F.leafSizeMin, F.leafSizeMax, 0.4 + 0.3 * fr()),
          variant: pickVersion(art.figVariants ?? 1, br.layoutSeed, 0x6f160000 + j),
        });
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

  // Paths off limbs first, then (old trees) paths off the trunk below the fork, which stay put.
  const onTrunkIds = new Set<string>();
  let crownLeaves = -1;
  let crownClusters = -1;
  for (const sp of sprouts) {
    if (sp.trunk && crownLeaves < 0) {
      crownLeaves = leaves.length;
      crownClusters = clusters.length;
    }
    const r = rng(sp.b.layoutSeed ^ hashString(sp.b.id + ':start'));
    const pref = clamp(sp.angle - 4 + (r() - 0.5) * 10, B.minAngle + 10, B.maxAngle - 30);
    const geoms = grow(sp.b, { x: sp.x, y: sp.y }, sp.angle, pref, sp.side, 0, sp.dist);
    if (sp.trunk) for (const g of geoms) onTrunkIds.add(g.id);
    out.push(...geoms);
  }
  if (crownLeaves < 0) {
    crownLeaves = leaves.length;
    crownClusters = clusters.length;
  }

  // ---- The fork: a third of the way up ------------------------------------------------------
  // The trunk below the fork is half as tall as the crown above it (plus a little per path and
  // entry, so the tree always grows), so the split is about a third of the way up at every size.
  {
    let top = -H0;
    for (const l of limbGeoms) for (const p of [...l.spine, ...(l.tip?.points ?? [])]) top = Math.min(top, p.y);
    for (const br of out) {
      if (onTrunkIds.has(br.id)) continue;
      for (const st of br.tip ? [...br.segments, br.tip] : br.segments) for (const p of st.points) top = Math.min(top, p.y);
    }
    for (let i = 0; i < crownLeaves; i++) top = Math.min(top, leaves[i].y - leaves[i].size / 2);
    const crown = -top - H0;
    const grownBy = H0 - T.forkBase;
    H = Math.max(T.forkBase, T.forkRatio * crown) + grownBy;
    const dy = -(H - H0);
    const dx = swayX(-H) - swayX(-H0);
    const seen = new Set<object>();
    const move = (p: { x: number; y: number }) => {
      if (seen.has(p)) return;
      seen.add(p);
      p.x += dx;
      p.y += dy;
    };
    for (const l of limbGeoms) {
      l.spine.forEach(move);
      l.tip?.points.forEach(move);
    }
    for (const br of out) {
      if (onTrunkIds.has(br.id)) continue;
      for (const st of br.segments) st.points.forEach(move);
      br.tip?.points.forEach(move);
      br.figs.forEach(move);
      move(br.end);
      move(br.label);
    }
    for (let i = 0; i < crownLeaves; i++) move(leaves[i]);
    for (let i = 0; i < crownClusters; i++) move(clusters[i]);
  }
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
  out.sort((p, q) => q.depth - p.depth);

  // ---- Roots and grass: fixed sizes (like leaves), only more of them as the tree grows ----------
  const roots: Strip[] = [];
  const nRoots = Math.round(lerp(T.rootsYoung, T.rootsMature, m));
  for (let i = 0; i < nRoots; i++) {
    const rr = rng(0x2007 + i * 131);
    const side = i % 2 === 0 ? -1 : 1;
    // From the trunk's foot, spread across its width; fixed length and thickness.
    let x = side * baseW * (0.18 + 0.3 * ((i >> 1) / Math.max(1, nRoots / 2)) + rr() * 0.08);
    let y = -6 - rr() * 8;
    let a = -(18 + rr() * 22);
    const len = lerp(T.rootLengthMin, T.rootLengthMax, rr());
    const t0 = Math.min(T.rootMaxThickness, baseW * 0.34);
    const N = 10;
    const pts: SpinePoint[] = [];
    for (let j = 0; j <= N; j++) {
      if (j > 0) {
        a = lerp(a, -4 + rr() * 6, 0.25);
        x += side * Math.cos(a * DEG) * (len / N);
        y += -Math.sin(a * DEG) * (len / N);
      }
      pts.push({ x, y: Math.min(y, 10), t: lerp(t0, 2.5, j / N), h: screenAngle(a, side) });
    }
    roots.push({ kind: 'root', variant: 1 + (i % art.segmentVariants), depth: -1, points: pts, flip: side < 0, branchId: '', entryId: '' });
  }
  // The ground patch widens with the tree; its grass tufts are sprites of a fixed size.
  const G = cfg.ground;
  const groundW = Math.max(G.minWidth, baseW * G.widthPerTrunk);
  const grass: SpriteGeom[] = [];
  {
    const gr = rng(0x96a55);
    const n = Math.floor(groundW / G.tuftEvery);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (baseW * 0.55 + Math.pow(gr(), 1.2) * (groundW * 0.44 - baseW * 0.55));
      grass.push({
        x,
        y: 4 + gr() * 16,
        angle: (gr() - 0.5) * 0.2,
        size: lerp(G.tuftSizeMin, G.tuftSizeMax, gr()),
        variant: 1 + Math.floor(gr() * art.grassVariants),
      });
    }
  }

  // ---- Bounds ------------------------------------------------------------------------------
  const bounds: Bounds = { minX: -baseW, maxX: baseW, minY: -H - 60, maxY: 50 };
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
  for (const l of leaves) include(l.x, l.y, l.size);
  include(-groundW / 2, 0);
  include(groundW / 2, 0);
  const treeBounds = { ...bounds };
  for (const br of out) include(br.label.x + br.side * 160, br.label.y, 20);

  const trunk: TrunkGeom = {
    height: H,
    baseWidth: baseW,
    topWidth: topW,
    stage: trunkStage(nAll, art.trunkStages, cfg),
    spine,
    roots,
    lead: lead.id,
  };
  return {
    trunk,
    limbs: limbGeoms,
    branches: out,
    leaves,
    clusters,
    grass,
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
