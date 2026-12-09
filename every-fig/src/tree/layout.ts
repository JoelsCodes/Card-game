/**
 * Pure tree layout: branches + entry segments in, drawable geometry out.
 * No React, no Skia, so it can be unit tested and reused (feed previews, sharing).
 *
 * World coordinates: the trunk base is at (0, 0); y grows downward like the
 * screen, so the tree grows into negative y.
 *
 * Structure (trunk first)
 * - The trunk grows taller with each of the first dome.splitAfter own paths: path k (oldest first)
 *   sprouts at its own slot, firstSlot + k * slotStep up, sides alternating.
 * - Then the trunk stops growing taller and splits into 3 to 5 main limbs that spread up and out;
 *   every later own path grows from a limb, at the free slot nearest the fork, so the crown fills
 *   from the inside out into a rounded dome, wider than tall. Limbs grow side limbs as their share
 *   of the dome widens (see GROWTH.dome).
 * - FORKS: a sub-path grows as a fork off its parent path. Nothing else splits a branch.
 * - Each entry is one curved segment. Branches wander in gentle waves and many end in a curl.
 * - Nothing moves: a branch's place and shape come only from its slot, its stored seed and its own
 *   entries, so adding paths never changes existing branches, and a time lapse (the same data cut
 *   at a moment) replays exactly. Sizes are in fixed world units: leaves, grass and roots stay
 *   the same size however big the tree gets; big trees carry fewer leaves per branch.
 * - Wood thickness follows how much grows beyond each point, so the trunk carries it all.
 * - Nothing withers: no input about time since the last entry is used.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { firstTrunkSide } from './placement';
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
  /** When it last grew: its newest entry (or when it was made). Newest growth wins a label first. */
  grownAt: string;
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
  /** The first this many leaves belong to paths; the rest are the crown's. */
  pathLeafCount: number;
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

const smooth01 = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return c * c * (3 - 2 * c);
};
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0..1: how grown-up the tree looks. Linear in branches, 1 from matureBranches on. */
export function maturity(n: number, cfg: GrowthConfig = GROWTH): number {
  return clamp(n / cfg.trunk.matureBranches, 0, 1);
}

/**
 * Trunk width from branch count alone: thickens quickly while the tree is young, slows as paths are
 * added and levels off toward maxWidth (about half a phone screen in the close-up), so it never
 * swallows the branches. Always growing, never past the cap.
 */
export function trunkWidth(n: number, cfg: GrowthConfig = GROWTH): number {
  const t = cfg.trunk;
  return t.maxWidth - (t.maxWidth - t.minWidth) * Math.exp(-Math.max(0, n) / t.widthTau);
}

/**
 * The trunk's drawn width: trunkWidth until the split, then slower toward the same cap (see
 * GROWTH.dome.widthTau). Branches still start where trunkWidth put the bark, so nothing moves.
 */
export function drawnTrunkWidth(n: number, atSplit: number | null, cfg: GrowthConfig = GROWTH): number {
  if (atSplit === null) return trunkWidth(n, cfg);
  const D = cfg.dome;
  const w = trunkWidth(atSplit, cfg);
  const big = n > D.bigFrom ? D.bigExtra * (1 - Math.exp(-(n - D.bigFrom) / D.bigTau)) : 0;
  return w + (cfg.trunk.maxWidth - w) * (1 - Math.exp(-Math.max(0, n - atSplit) / D.widthTau)) + big;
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

export const GROWTH_FORMS = ['spreading', 'upright', 'leaning', 'multi'] as const;
export type GrowthFormKind = (typeof GROWTH_FORMS)[number];
export interface GrowthForm {
  kind: GrowthFormKind;
  /** Slight lean, degrees (+ toward +x). */
  tilt: number;
  /** leaning: the side the trunk bends to; multi with two trunks: the side of the second one. */
  dir: -1 | 1;
  /** Number of trunks (multi: 2 or 3). */
  stems: number;
  splitAfter: number;
}

/** A tree's growth form, from its user's id: fixed for good. */
export function growthForm(userId: string, cfg: GrowthConfig = GROWTH): GrowthForm {
  const Fo = cfg.forms;
  const r = rng(hashString(userId + ':form'));
  const kind = GROWTH_FORMS[Math.floor(r() * GROWTH_FORMS.length)];
  const dir: -1 | 1 = r() < 0.5 ? -1 : 1;
  const amount = lerp(Fo.tiltMin, Fo.tiltMax, r());
  // A leaning tree leans the way it bends; the others either way.
  const tilt = (kind === 'leaning' ? dir : r() < 0.5 ? -1 : 1) * amount;
  const stems = kind === 'multi' ? (r() < 0.5 ? 2 : 3) : 1;
  return { kind, tilt, dir, stems, splitAfter: Fo[kind].splitAfter };
}

export interface TreeInput {
  limbs?: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
}

export function layoutTree(tree: TreeInput, art: ArtCounts, cfg: GrowthConfig = GROWTH): TreeLayout {
  const T = cfg.trunk;
  const B = cfg.branch;
  const F = cfg.foliage;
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
  const thickAt = (remaining: number) => B.tipThickness + B.thicknessPerSqrtEntry * Math.sqrt(Math.max(0, remaining));

  // A path's own placement randomness, from its stored seed.
  const placeRand = (b: Branch) => rng(b.layoutSeed ^ hashString(b.id + ':place'));

  const nAll = branches.length;
  const m = maturity(nAll, cfg);

  // ---- Growth form (fixed per user): the trunks' centre lines -----------------------------------
  const Fo = cfg.forms;
  const form = growthForm(ownPaths[0]?.userId ?? '', cfg);
  const FK = Fo[form.kind];
  const splitAfter = form.splitAfter;
  /** The trunk's height once it has split (fixed: it never grows past it). */
  const Hs = T.firstSlot + (splitAfter - 1) * T.slotStep + T.leader;
  const MU = Fo.multi;
  const twoStemShift = form.kind === 'multi' && form.stems === 2 ? -form.dir * MU.mainShift : 0;
  const bend = form.kind === 'leaning' ? form.dir * Fo.leaning.bend * Hs : 0;
  const leanTan = Math.tan(form.tilt * DEG);
  /** Where the main trunk's centre is, `h` up from the ground (a fixed curve: it never moves). */
  const offsetAt = (h: number) =>
    leanTan * h + bend * (h / Hs) * (h / Hs) + twoStemShift * (1 - Math.exp(-h / MU.spreadLength));
  const swayX = (y: number) => {
    const env = clamp(-y / 300, 0, 1); // the base stays planted
    return T.swayAmplitude * env * Math.sin((-y / T.swayWavelength) * TAU + 0.8) + offsetAt(Math.max(0, -y));
  };

  // ---- Trunk first: every own path is a side branch of the trunk, oldest lowest ----------------
  // Own path number k (in creation order) sprouts at height firstSlot + k * slotStep, sides
  // alternating, so the same side repeats only every 2 * slotStep. A new path always takes the next
  // slot above the newest one and the trunk grows taller to carry it: nothing already on the tree
  // moves or changes shape. Sub-paths fork off their parent path. Each path's angle comes from its
  // stored seed. (Limbs and the attach points, sides and angles stored by the old crown rule are
  // not used.)
  const s0: -1 | 1 = ownPaths.length ? firstTrunkSide(ownPaths[0].userId) : 1;
  interface Sprout {
    b: Branch;
    x: number;
    y: number;
    side: -1 | 1;
    angle: number;
    /** Height up the trunk, 0..1 (of its full height). */
    u: number;
    /** How grown the trunk was when the path was made, 0..1. */
    g: number;
  }
  // The first D.splitAfter own paths grow from the trunk; after that the trunk splits into the
  // dome's main limbs (see the dome below) and stops growing taller.
  const D = cfg.dome;
  const split = ownPaths.length > splitAfter;
  const trunkPaths = split ? ownPaths.slice(0, splitAfter) : ownPaths;
  const limbPaths = split ? ownPaths.slice(splitAfter) : [];
  /** The trunk: up to the newest path, plus a leader above it, where the crown splits off. */
  const H = split ? Hs : T.firstSlot + Math.max(0, ownPaths.length - 1) * T.slotStep + T.leader;

  // ---- Trunk width -------------------------------------------------------------------
  // Thick at the base (trunkWidth: soft cap), narrowing steadily to crownW at the top, where it
  // splits into the crown's main limbs.
  // (Branch count when the trunk split: when the first path on a limb was made.)
  const atSplitN = split ? branches.indexOf(limbPaths[0]) + 1 : null;
  const baseW = drawnTrunkWidth(nAll, atSplitN, cfg);
  // Several trunks share the work: each is thinner (the main one by mainScale, the others by scale).
  const mainScale = form.stems > 1 ? MU.mainScale : 1;
  const topOf = (scale: number) => (split ? baseW * D.topFraction * scale : Math.max(T.leaderTipWidth, baseW * T.crownFraction * scale));
  const topW = topOf(mainScale);
  const widthAt = (y: number) => lerp(baseW * mainScale, topW, Math.pow(clamp(-y / H, 0, 1), T.taperCurve));

  // The trunks: the main one, and in a multi-trunk tree one or two more from the same base, each
  // spreading out to its side, stopping lower down. Each is a fixed curve, so nothing on it moves.
  interface Stem {
    i: number;
    x: (y: number) => number;
    /** Its height as a share of the main trunk's. */
    ratio: number;
    scale: number;
    /** The side its paths grow on (0: both sides, alternating). */
    out: -1 | 0 | 1;
    height: number;
    topW: number;
    width: (y: number) => number;
  }
  const stems: Stem[] = [{ i: 0, x: swayX, ratio: 1, scale: mainScale, out: form.stems === 2 ? (-form.dir as -1 | 1) : 0, height: H, topW, width: widthAt }];
  if (form.stems > 1) {
    const sr = rng(hashString((ownPaths[0]?.userId ?? '') + ':stems'));
    const sides: (-1 | 1)[] = form.stems === 2 ? [form.dir] : [-1, 1];
    sides.forEach((side, j) => {
      const ratio = lerp(MU.heightMin, MU.heightMax, sr());
      const spread = MU.spread * lerp(0.8, 1.2, sr());
      const x = (y: number) => swayX(y) + side * (MU.offset + spread * (1 - Math.exp(-Math.max(0, -y) / MU.spreadLength)));
      const height = H * ratio;
      const tw = topOf(MU.scale);
      stems.push({
        i: j + 1,
        x,
        ratio,
        scale: MU.scale,
        out: side,
        height,
        topW: tw,
        width: (y: number) => lerp(baseW * MU.scale, tw, Math.pow(clamp(-y / height, 0, 1), T.taperCurve)),
      });
    });
  }
  const stemOf = (k: number) => stems[k % stems.length];

  // Branch size by height: lower (older) branches are longer and thicker, in proportion to how
  // grown the trunk is (so a young tree has no giants and an old one's branches are never twigs).
  // Both from when the path was made (its slot against the trunk's full height, and the trunk's
  // width then), so a branch never changes as the tree grows.
  const grownUp = baseW / T.maxWidth;
  const lenMult = (u: number, g: number) => lerp(T.topScale, 1 + T.lengthBoost * g, Math.pow(1 - u, T.scaleCurve));
  const thickMult = (u: number, g: number) => lerp(T.topThick, 1 + T.thickBoost * g, Math.pow(1 - u, T.scaleCurve));

  // Each branch starts at the bark: the trunk's outer edge on its side, at its slot, and grows out.
  // The edge is where the bark was when the path was made (from the path count then, not now), so
  // it never moves as paths are added; the trunk, which draws over its branches, thickens around it.
  const stemCount = stems.map(() => 0);
  const sprouts: Sprout[] = trunkPaths.map((b, k) => {
    // In a multi-trunk tree the paths are dealt to the trunks in turn, each lower on a shorter trunk.
    const st = stemOf(k);
    const nth = stemCount[st.i]++;
    const h = (T.firstSlot + k * T.slotStep) * st.ratio;
    const y = -h;
    const side = (st.out !== 0 ? (st.i > 0 || nth % 3 !== 2 ? st.out : -st.out) : stems.length > 1 ? (nth % 2 === 0 ? s0 : -s0) : k % 2 === 0 ? s0 : -s0) as -1 | 1;
    const Hk = h + T.leader * st.ratio;
    const edge = lerp(Math.min(T.maxWidth, trunkWidth(k + 1, cfg)) * st.scale, T.leaderTipWidth, Math.pow(h / Hk, 0.75)) / 2;
    // Angle: flatter low down (the lower limbs spread wide), steeper higher up, each with its own
    // seeded variation; they also droop a little more the lower they are (see grow).
    const u = Math.min(1, h / Hs);
    const g = Math.min(T.maxWidth, trunkWidth(k + 1, cfg)) / T.maxWidth;
    const pr = placeRand(b);
    // Mostly a slow wave up the trunk (so neighbours on a side stay roughly parallel and don't
    // cross), with a little of the path's own seed on top.
    const wave = Math.sin(k * T.angleWave + (hashString(ownPaths[0].userId + ':ang') % 628) / 100);
    // The middle of three trunks sends its paths up between the others.
    const steeper = stems.length === 3 && st.i === 0 ? 18 : 0;
    const angle = lerp(T.lowAngle, T.highAngle, u) + steeper + T.angleSpread * (0.8 * wave + 0.9 * (pr() - 0.5));
    return { b, x: st.x(y) + side * edge * T.barkInset, y, side, angle, u, g };
  });

  // Fewer leaves per branch as the tree grows, so the wood stays visible and figs stand out.
  // Each leaf clump keeps or drops by its own hash, so leaves thin out without the rest shifting.
  const density = clamp(1 - F.densityPerDoubling * Math.log2(Math.max(1, nAll / F.densityFrom)), F.densityMin, 1);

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
  /** Whether a leaf clump (or cluster) shows at this tree size: by its own hash, see `density`. */
  const shows = (seed: number, key: number) => pickVersion(1000, seed, 0xde45, key) <= density * 1000;
  // Large trees also drop an even share of single leaves (see foliage.thinShare), each by its own
  // seed and place, so a leaf never flickers and a time lapse replays exactly.
  const thinShare = F.thinShare * clamp(Math.log2(Math.max(1, nAll / F.densityFrom)) / Math.log2(F.thinFullAt / F.densityFrom), 0, 1);
  const thinned = (seed: number, key: number, j: number) => thinShare > 0 && pickVersion(1000, seed, 0x7417 ^ key, j) <= thinShare * 1000;
  const clump = (p: SpinePoint, r: () => number, scale: number, seed: number, key: number, always = false) => {
    const [mainLeaf, secondLeaf] = leafPair(seed);
    const show = always || shows(seed, key);
    const n = F.leavesPerClump[0] + Math.floor(r() * (F.leavesPerClump[1] - F.leavesPerClump[0] + 1));
    for (let j = 0; j < n; j++) {
      const sideOf = j % 2 ? -1 : 1;
      const along = (r() - 0.5) * F.clumpSize * 0.5;
      const leaf: SpriteGeom = {
        x: p.x + Math.cos(p.h) * along - Math.sin(p.h) * sideOf * p.t * 0.45,
        y: p.y + Math.sin(p.h) * along + Math.cos(p.h) * sideOf * p.t * 0.45,
        angle: p.h + sideOf * (0.55 + r() * 0.85),
        size: lerp(F.leafSizeMin, F.leafSizeMax, r()) * scale,
        variant: pickVersion(100, seed, key, j) <= SECOND_LEAF_SHARE ? secondLeaf : mainLeaf,
      };
      if (show && ((always && j === 0) || !thinned(seed, key, j))) leaves.push(leaf);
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
    waveScale: number,
    sc: { len: number; thick: number; droop: number },
  ): BranchGeom[] => {
    const thick = (remaining: number) => thickAt(remaining) * sc.thick;
    const r = rng(br.layoutSeed ^ hashString(br.id));
    // Branches off the trunk wander less (waveScale), so neighbours never cross; forks follow suit.
    const amp = lerp(B.waveMin, B.waveMax, r()) * waveScale;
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
      const target = pref + amp * Math.sin(k * freq + phase) - sc.droop * k;
      let aEnd = a + (target - a) * B.pull + e.segmentAngle * 1.6;
      if (y > -60) aEnd = Math.max(aEnd, 25); // never dig into the ground
      aEnd = clamp(aEnd, B.minAngle, B.maxAngle);
      const len = B.segmentLength * clamp(e.segmentScale, 0.85, 1.15) * sc.len;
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
      const clumps = Math.floor(F.clumpsPerSegment * Math.sqrt(sc.len) * leafy + lr());
      for (let j = 0; j < clumps; j++) clump(pts[1 + Math.floor(lr() * N)], lr, 0.8 + 0.2 * leafy, br.layoutSeed, k * 64 + j);
      if (leafy > 0.35 && lr() < F.clusterChance) {
        const p = pts[Math.floor(N / 2)];
        const cl: SpriteGeom = {
          x: p.x + (lr() - 0.5) * 70,
          y: p.y + (lr() - 0.6) * 70,
          angle: lr() * TAU,
          size: lerp(F.clusterSizeMin, F.clusterSizeMax, lr()),
          variant: 1 + Math.floor(lr() * art.clusterVariants),
        };
        if (shows(br.layoutSeed, 0xc1000000 + k)) clusters.push(cl);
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
        clump(pts[Math.min(pts.length - 1, Math.floor((pts.length * (j + 1)) / F.tipClumps))], tr, 1, br.layoutSeed, 0x7fff0000 + j, j === 0);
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
      kidGeoms.push(...grow(c.b, at, ka0, kpref, side, depth + 1, at.dist, waveScale, sc));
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
      grownAt: es.length ? es[es.length - 1].createdAt : br.createdAt,
      label,
    };
    return [...kidGeoms, geom];
  };

  // Each own path from its trunk slot, oldest first.
  for (const sp of sprouts) {
    const r = rng(sp.b.layoutSeed ^ hashString(sp.b.id + ':start'));
    const pref = clamp(sp.angle + (r() - 0.5) * 8, B.minAngle + 10, B.maxAngle - 30);
    out.push(...grow(sp.b, { x: sp.x, y: sp.y }, sp.angle, pref, sp.side, 0, T.branchStartDist, T.branchWave, {
      len: lenMult(sp.u, sp.g),
      thick: thickMult(sp.u, sp.g),
      droop: T.droop * (1 - sp.u),
    }));
  }

  // ---- The dome: main limbs from the fork, side limbs off them, and every later path on a limb ----
  // Built one path at a time in creation order, so the tree at any earlier moment is this one cut
  // short: a limb's wood is only ever added to (ahead of its outermost path), never redrawn, and a
  // path's place, angle and size are settled when it is made.
  interface DomeLimb {
    id: string;
    depth: number;
    /** Its share of the dome: angles (radians above horizontal) seen from the fork. */
    s0: number;
    s1: number;
    /** Wood every D.step along it; phi = direction (radians above horizontal). */
    pts: { x: number; y: number; phi: number }[];
    /** Distances along it of the paths on it, and its side limbs. */
    slots: number[];
    kids: { at: number; l: DomeLimb }[];
    first: number;
    lastSplit: number;
    nextSide: -1 | 1;
    phase: number;
    parent: { l: DomeLimb; at: number } | null;
    lead: boolean;
    /** The top of the trunk it grows from (what it steers around), and that trunk. */
    org: { x: number; y: number };
    stem: Stem;
    /** Main limbs differ: a strong one reaches farther and takes more paths (side limbs inherit it). */
    vigor: number;
  }
  const dome: DomeLimb[] = [];
  const fork = { x: swayX(-H), y: -H };
  // Crown edge bumps: a fixed wobble by direction from the fork, so the outline isn't an even fan.
  const or = rng(hashString((ownPaths[0]?.userId ?? '') + ':outline'));
  const op = [or() * TAU, or() * TAU, or() * TAU];
  const outline = (th: number) => 1 + Fo.outline * (0.5 * Math.sin(4 * th + op[0]) + 0.3 * Math.sin(7 * th + op[1]) + 0.2 * Math.sin(11 * th + op[2]));
  const ptAt = (l: DomeLimb, d: number) => l.pts[Math.min(l.pts.length - 1, Math.round(d / D.step))];
  const slotD = (l: DomeLimb) => l.first + l.slots.length * D.slotStep;
  const extend = (l: DomeLimb, d: number) => {
    while ((l.pts.length - 1) * D.step < d) {
      const p = l.pts[l.pts.length - 1];
      const along = (l.pts.length - 1) * D.step;
      const r = Math.hypot(p.x - l.org.x, p.y - l.org.y);
      // Aim at the middle line of its share, a little ahead; turn gently toward it.
      const c = (l.s0 + l.s1) / 2 + D.wave * DEG * Math.sin((along / D.waveLength) * TAU + l.phase);
      const tx = l.org.x + (r + D.lookAhead) * Math.cos(c);
      const ty = l.org.y - (r + D.lookAhead) * Math.sin(c);
      let turn = Math.atan2(-(ty - p.y), tx - p.x) - p.phi;
      while (turn > Math.PI) turn -= TAU;
      while (turn < -Math.PI) turn += TAU;
      const phi = clamp(p.phi + clamp(turn, -D.steer * DEG, D.steer * DEG), -6 * DEG, 186 * DEG);
      l.pts.push({ x: p.x + Math.cos(phi) * D.step, y: p.y - Math.sin(phi) * D.step, phi });
    }
  };
  if (split) {
    const uid = ownPaths[0].userId;
    const hid = hashString(uid + ':dome');
    const vr = rng(hashString(uid + ':limbs'));
    const nMain = Math.max(stems.length, D.limbsMin + (hid % (D.limbsMax - D.limbsMin + 1)));
    // One or two dominant limbs, at random places; the rest weaker, each its own share of the crown.
    const order = Array.from({ length: nMain }, (_, i) => i).sort((a, b) => hashString(`${uid}:${a}`) - hashString(`${uid}:${b}`));
    const nTop = vr() < 0.5 ? 1 : 2;
    const top = new Set(order.slice(0, Math.min(nTop, nMain - 1)));
    const shares = Array.from({ length: nMain }, (_, i) => (top.has(i) ? lerp(Fo.shareTop[0], Fo.shareTop[1], vr()) : lerp(Fo.shareRest[0], Fo.shareRest[1], vr())));
    const vigors = Array.from({ length: nMain }, (_, i) => (top.has(i) ? lerp(Fo.vigorTop[0], Fo.vigorTop[1], vr()) : lerp(Fo.vigorRest[0], Fo.vigorRest[1], vr())));
    const lifts = Array.from({ length: nMain }, () => lerp(Fo.liftLow, Fo.liftHigh, vr()));
    // The crown's span, turned by the lean (and, leaning, swept back the other way).
    const turn = -form.tilt + (form.kind === 'leaning' ? form.dir * Fo.leaning.sweep : 0);
    let lo = FK.spanLow + turn;
    let hi = FK.spanHigh + turn;
    if (hi > 182) hi = 182;
    if (lo < -2) lo = -2;
    const sum = shares.reduce((a, b) => a + b, 0);
    const bounds0: number[] = [lo];
    shares.forEach((w) => bounds0.push(bounds0[bounds0.length - 1] + ((hi - lo) * w) / sum));
    const edges = bounds0.map((v) => v * DEG);
    const mids = Array.from({ length: nMain }, (_, i) => (edges[i] + edges[i + 1]) / 2);
    // Leaning: the limbs on the side it sweeps to are stronger.
    if (form.kind === 'leaning') mids.forEach((c, i) => (vigors[i] *= 1 + Fo.leaning.sweepVigor * Math.max(0, -form.dir * Math.cos(c))));
    // Which trunk each limb grows from: the right-most trunk takes the right-most limbs.
    const byX = [...stems].sort((a, b) => b.x(-b.height) - a.x(-a.height));
    const stemFor = (i: number) => byX[Math.min(byX.length - 1, Math.floor((i * byX.length) / nMain))];
    // Each trunk's lead (nearest upright) carries straight on from its top.
    const leads = new Set<number>();
    for (const st of stems) {
      let best = -1;
      mids.forEach((c, i) => {
        if (stemFor(i) === st && (best < 0 || Math.abs(c - Math.PI / 2) < Math.abs(mids[best] - Math.PI / 2))) best = i;
      });
      if (best >= 0) leads.add(best);
    }
    mids.forEach((c, i) => {
      const st = stemFor(i);
      const lead = leads.has(i);
      const H0 = st.height;
      const org = { x: st.x(-H0), y: -H0 };
      // Placed by the trunk's top as it was at the split (it thickens later, over the limbs' bases).
      const topAtSplit = Math.min(T.maxWidth, trunkWidth(atSplitN!, cfg)) * D.topFraction * st.scale;
      // Paths start clear of the trunk's top.
      const firstMain = Math.ceil(Math.max(D.firstSlot, topAtSplit * 1.1) / D.step) * D.step;
      // The lead carries straight on from the trunk's top, in its direction; the others come out from inside it.
      const y0 = lead ? -H0 : -H0 + Math.min(topAtSplit * 0.6, 160);
      const dx = st.x(-H0) - st.x(-H0 + 10);
      const up = Math.atan2(10, dx);
      const lift = D.lift * lifts[i] * DEG;
      const phi0 = c < up ? Math.min(up, c + lift) : Math.max(up, c - lift);
      const l: DomeLimb = {
        id: `dome-${i}`,
        depth: 0,
        s0: edges[i],
        s1: edges[i + 1],
        pts: [{ x: st.x(y0), y: y0, phi: lead ? up : phi0 }],
        slots: [],
        kids: [],
        first: firstMain,
        lastSplit: 0,
        nextSide: i % 2 ? 1 : -1,
        phase: ((hid >>> (i * 3)) % 628) / 100,
        parent: null,
        lead,
        org,
        stem: st,
        vigor: vigors[i],
      };
      extend(l, l.first + D.tipRoom);
      dome.push(l);
    });
    for (const b of limbPaths) {
      // The free slot nearest the fork (height counting more than width): the dome fills from inside out.
      let l = dome[0];
      let best = Infinity;
      for (const c of dome) {
        const q = ptAt(c, slotD(c));
        const dx = q.x - fork.x;
        const dy = q.y - fork.y;
        // Narrower or wider by form, farther for strong limbs, and bumpy all round.
        const rr = Math.hypot(dx * FK.wx, dy * FK.wy * D.squash) / (c.vigor * outline(Math.atan2(-dy, dx)));
        if (rr < best - 1e-9) {
          best = rr;
          l = c;
        }
      }
      const d = slotD(l);
      const q = ptAt(l, d);
      // Its share has grown too wide here: a side limb takes half of it.
      const r = Math.hypot(q.x - l.org.x, q.y - l.org.y);
      if (r * (l.s1 - l.s0) > 2 * D.spacing && d - l.lastSplit >= D.splitGap) {
        const m = (l.s0 + l.s1) / 2;
        const upper = Math.atan2(-(q.y - l.org.y), q.x - l.org.x) < m; // the limb is in the lower half
        const kid: DomeLimb = {
          id: `dome-${dome.length}`,
          depth: l.depth + 1,
          s0: upper ? m : l.s0,
          s1: upper ? l.s1 : m,
          pts: [{ x: q.x, y: q.y, phi: q.phi + (upper ? 1 : -1) * D.sideAngle * DEG }],
          slots: [],
          kids: [],
          first: D.firstSlot,
          lastSplit: 0,
          nextSide: upper ? -1 : 1,
          phase: ((hashString(b.id) % 628) / 100),
          parent: { l, at: d },
          lead: false,
          org: l.org,
          stem: l.stem,
          vigor: l.vigor,
        };
        if (upper) l.s1 = m;
        else l.s0 = m;
        l.lastSplit = d;
        l.kids.push({ at: d, l: kid });
        extend(kid, kid.first + D.tipRoom);
        dome.push(kid);
      }
      const side = l.nextSide;
      l.nextSide = (-side) as -1 | 1;
      l.slots.push(d);
      extend(l, slotD(l) + D.tipRoom);
      // The path: from the limb's bark (as thin as the limb was there then), off its direction.
      const pr = placeRand(b);
      const psi = q.phi + side * lerp(D.pathAngleMin, D.pathAngleMax, pr()) * DEG;
      const off = (D.tipThickness / 2) * T.barkInset;
      const start = { x: q.x - Math.sin(q.phi) * side * off, y: q.y - Math.cos(q.phi) * side * off };
      const cs = Math.cos(psi);
      const ps = Math.atan2(Math.sin(psi), cs) / DEG;
      const pside: -1 | 1 = cs >= 0 ? 1 : -1;
      const a = pside > 0 ? ps : ps > 0 ? 180 - ps : -180 - ps;
      const a0 = clamp(a, B.minAngle, B.maxAngle);
      const sr = rng(b.layoutSeed ^ hashString(b.id + ':start'));
      const pref = clamp(a0 + (sr() - 0.5) * 8, B.minAngle + 10, B.maxAngle - 30);
      out.push(...grow(b, start, a0, pref, pside, 0, T.branchStartDist, T.branchWave, {
        len: D.pathLength,
        thick: D.pathThick,
        droop: D.pathDroop,
      }));
    }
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

  // ---- The crown: the trunk splits at its top into a few main limbs (one upright, two spreading) ----
  // Structure only (no entries, no label), with leaves along them. Sized from the trunk, placed at
  // the top, so they carry on up as the tree gets taller; every path's own branch is untouched.
  const limbGeoms: LimbGeom[] = [];
  const crownLeafStart = leaves.length;
  if (split) {
    // Wood thickness: what grows beyond each point (paths on it and on its side limbs), like a pipe.
    const total = (l: DomeLimb): number => l.slots.length + l.kids.reduce((acc, k) => acc + total(k.l), 0);
    const beyond = (l: DomeLimb, d: number) =>
      l.slots.filter((x) => x >= d).length + l.kids.reduce((acc, k) => acc + (k.at >= d ? total(k.l) : 0), 0);
    const tOf = new Map<DomeLimb, (d: number) => number>();
    for (const l of dome) {
      const w0 = l.stem.topW;
      const cap = l.parent ? tOf.get(l.parent.l)!(l.parent.at) * D.sideFraction : w0 * D.maxFraction;
      const pipe = (d: number) => Math.min(cap, D.tipThickness + D.perSqrtPath * Math.sqrt(beyond(l, d)));
      // The lead starts as wide as the trunk's top and narrows into its own width.
      tOf.set(l, l.lead ? (d: number) => lerp(w0, pipe(d), smooth01(d / (w0 * 3))) : pipe);
    }
    // Deepest first, so side limbs are drawn under the limbs they grow from.
    for (const l of [...dome].sort((p, q) => q.depth - p.depth)) {
      const len = (l.slots.length ? l.slots[l.slots.length - 1] : 0) + D.tipRoom;
      const n = Math.round(len / D.step);
      const t = tOf.get(l)!;
      const spine: SpinePoint[] = l.pts.slice(0, n + 1).map((p, k) => ({ x: p.x, y: p.y, t: t(k * D.step), h: -p.phi }));
      const side: -1 | 1 = Math.cos(l.pts[0].phi) < -1e-9 ? -1 : 1;
      const per = Math.max(2, Math.round(B.segmentLength / D.step));
      const pieces: Strip[] = [];
      for (let k = 0; k < spine.length - 1; k += per)
        pieces.push({
          kind: 'limb',
          variant: 1 + ((hashString(l.id) + k) % art.segmentVariants),
          depth: -2,
          points: spine.slice(k, Math.min(spine.length, k + per + 1)),
          flip: side < 0,
          branchId: '',
          entryId: '',
        });
      const end = spine[spine.length - 1];
      const tipPts: SpinePoint[] = [end];
      let tx = end.x;
      let ty = end.y;
      const phiEnd = l.pts[n].phi;
      for (let j = 1; j <= 3; j++) {
        tx += Math.cos(phiEnd) * 14;
        ty -= Math.sin(phiEnd) * 14;
        tipPts.push({ x: tx, y: ty, t: end.t, h: -phiEnd });
      }
      limbGeoms.push({
        id: l.id,
        side,
        main: l.depth === 0,
        spine,
        pieces,
        tip: { kind: 'tip', variant: 1, depth: -2, points: tipPts, flip: side < 0, branchId: '', entryId: '' },
        length: len,
      });
      // A few leaves at its tip, thinned like a path's.
      const cr = rng(hashString(l.id + ':leaves'));
      const seed = hashString(l.id) ^ 0x6c0a;
      for (let j = 0; j < 2; j++) clump(tipPts[Math.min(tipPts.length - 1, j + 1)], cr, 1, seed, 100 + j, j === 0);
    }
  } else {
    const topX = swayX(-H);
    const reach = T.crownLength + T.crownLengthBoost * grownUp;
    const specs = [
      { id: 'crown-lead', side: s0, angle: T.crownLeadAngle, len: reach * 1.25, lead: true },
      { id: 'crown-a', side: -1 as -1 | 1, angle: T.crownSideAngle, len: reach, lead: false },
      { id: 'crown-b', side: 1 as -1 | 1, angle: T.crownSideAngle + 6, len: reach * 0.9, lead: false },
    ];
    for (const sp of specs) {
      const r = rng(hashString(sp.id + (ownPaths[0]?.userId ?? '')));
      const phase = r() * TAU;
      const freq = 0.2 + r() * 0.12;
      const step = 22;
      const angleAt = (d: number) => clamp(sp.angle + 8 * Math.sin((d / step) * freq + phase) - 10 * smooth01(d / (sp.len * 1.1)), 12, 88);
      const y0 = sp.lead ? -H : -H + Math.min(40, topW * 0.5);
      let x = sp.lead ? topX : swayX(y0);
      let y = y0;
      const spine: SpinePoint[] = [{ x, y, t: 0, h: screenAngle(angleAt(0), sp.side) }];
      const n = Math.ceil(sp.len / step);
      for (let k = 1; k <= n; k++) {
        const d0 = (k - 1) * step;
        const seg = Math.min(step, sp.len - d0);
        const a = angleAt(d0 + seg / 2);
        x += sp.side * Math.cos(a * DEG) * seg;
        y += -Math.sin(a * DEG) * seg;
        spine.push({ x, y, t: 0, h: screenAngle(angleAt(d0 + seg), sp.side) });
      }
      const w0 = sp.lead ? topW : topW * 0.8;
      let acc = 0;
      spine.forEach((p, k) => {
        if (k > 0) acc += Math.hypot(p.x - spine[k - 1].x, p.y - spine[k - 1].y);
        p.t = lerp(w0, T.crownTipWidth, Math.pow(acc / sp.len, 0.8));
      });
      const per = Math.max(2, Math.round(B.segmentLength / step));
      const pieces: Strip[] = [];
      for (let k = 0; k < spine.length - 1; k += per)
        pieces.push({
          kind: 'limb',
          variant: 1 + ((hashString(sp.id) + k) % art.segmentVariants),
          depth: -2,
          points: spine.slice(k, Math.min(spine.length, k + per + 1)),
          flip: sp.side < 0,
          branchId: '',
          entryId: '',
        });
      const end = spine[spine.length - 1];
      const tipPts: SpinePoint[] = [end];
      let tx = end.x;
      let ty = end.y;
      for (let j = 1; j <= 3; j++) {
        const a = angleAt(sp.len) + j * 8;
        tx += sp.side * Math.cos(a * DEG) * 14;
        ty += -Math.sin(a * DEG) * 14;
        tipPts.push({ x: tx, y: ty, t: end.t, h: screenAngle(a, sp.side) });
      }
      limbGeoms.push({
        id: sp.id,
        side: sp.side,
        main: true,
        spine,
        pieces,
        tip: { kind: 'tip', variant: 1, depth: -2, points: tipPts, flip: sp.side < 0, branchId: '', entryId: '' },
        length: sp.len,
      });
      // Leaves along the limb (a full crown, whatever the tree's size), the most at its end.
      const cr = rng(hashString(sp.id + ':leaves'));
      const seed = hashString(sp.id) ^ 0x6c0a;
      const clumpsN = 4 + Math.round(reach / 120);
      for (let j = 0; j < clumpsN; j++) clump(spine[Math.min(spine.length - 1, 2 + Math.floor(((spine.length - 3) * (j + 1)) / clumpsN))], cr, 1, seed, j, true);
      for (let j = 0; j < 3; j++) clump(tipPts[Math.min(tipPts.length - 1, j + 1)], cr, 1, seed, 100 + j, true);
    }
  }

  // ---- The other trunks of a multi-trunk tree: wood from the ground to their tops (drawn over their limbs).
  for (const st of stems.slice(1)) {
    const sp: SpinePoint[] = [];
    const n = Math.max(8, Math.ceil(st.height / 14));
    for (let j = 0; j <= n; j++) {
      const y = lerp(14, -st.height, j / n);
      sp.push({ x: st.x(y), y, t: st.width(y), h: -Math.PI / 2 });
    }
    for (let j = 0; j < sp.length; j++) {
      const a = sp[Math.max(0, j - 1)];
      const b = sp[Math.min(sp.length - 1, j + 1)];
      sp[j].h = Math.atan2(b.y - a.y, b.x - a.x);
    }
    const per = Math.max(2, Math.round(B.segmentLength / 14));
    const pieces: Strip[] = [];
    for (let k = 0; k < sp.length - 1; k += per)
      pieces.push({ kind: 'limb', variant: 1 + ((st.i * 7 + k) % art.segmentVariants), depth: -2, points: sp.slice(k, Math.min(sp.length, k + per + 1)), flip: false, branchId: '', entryId: '' });
    // Before the split it ends in a fine tip, like the main trunk's leader; after, its lead limb carries on.
    let tip: Strip | null = null;
    if (!split) {
      const end = sp[sp.length - 1];
      const tipPts: SpinePoint[] = [end];
      for (let j = 1; j <= 3; j++) tipPts.push({ x: end.x + st.out * j * 3, y: end.y - j * 14, t: end.t, h: end.h });
      tip = { kind: 'tip', variant: 1, depth: -2, points: tipPts, flip: false, branchId: '', entryId: '' };
      const cr = rng(hashString(`stem-${st.i}:leaves`));
      for (let j = 0; j < 2; j++) clump(tipPts[j + 1], cr, 1, hashString(`stem-${st.i}`) ^ 0x6c0a, 100 + j, j === 0);
    }
    limbGeoms.push({ id: `stem-${st.i}`, side: st.out === 0 ? 1 : st.out, main: true, spine: sp, pieces, tip, length: st.height });
  }

  // ---- Nothing across the trunk's face: leaves, clusters and figs whose center is over a trunk are dropped.
  const onTrunk = (q: { x: number; y: number }) =>
    stems.some((st) => q.y > -st.height && q.y < 0 && Math.abs(q.x - st.x(q.y)) < st.width(q.y) / 2);
  const keep = <Q extends { x: number; y: number }>(list: Q[]) => list.filter((q) => !onTrunk(q));
  const visibleLeaves = [...keep(leaves.slice(0, crownLeafStart))];
  const pathLeafCount = visibleLeaves.length;
  visibleLeaves.push(...keep(leaves.slice(crownLeafStart)));
  const visibleClusters = keep(clusters);
  for (const br of out) br.figs = keep(br.figs);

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
  for (const l of visibleLeaves) include(l.x, l.y, l.size);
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
    lead: split ? (dome.find((l) => l.lead && l.stem.i === 0)?.id ?? '') : 'crown-lead',
  };
  return {
    trunk,
    limbs: limbGeoms,
    branches: out,
    leaves: visibleLeaves,
    pathLeafCount,
    clusters: visibleClusters,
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
