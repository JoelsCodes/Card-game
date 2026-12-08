/**
 * Where a new path goes, decided once when it is created (and then stored).
 *
 * - About a third of the way up, the trunk splits into MAIN LIMBS that angle outward (an oak or
 *   fig shape). The very first path splits it into two; the trunk adds a third (and for some trees
 *   a fourth) main limb later. After that, about every 8-10 paths a SIDE LIMB grows from a main
 *   limb. All limbs are structure only: no entries, no label.
 * - An own path sprouts from a random point along a limb (favoring limbs with fewer paths and the
 *   lighter side), angled outward.
 * - A sub-path forks off its parent path. Nothing else splits a branch. (Sub-paths are paths
 *   too: they count toward the next limb, which the tree may grow when one is made.)
 *
 * Pure: used by both stores and by tests/fixtures.
 */
import { GROWTH, type GrowthConfig } from '../config/growth';
import type { Branch, Limb } from '../types';
import { hashString } from './random';

export interface NewLimb {
  ordinal: number;
  side: -1 | 1;
  angle: number;
  seed: number;
}

export interface Placement {
  /**
   * Limbs the tree grows now, before this path is placed (the first path grows two: the fork).
   * The path goes on `newLimbs[onNewLimb]` when onNewLimb >= 0.
   */
  newLimbs: NewLimb[];
  /** The existing limb the path sprouts from (null = a new limb, the trunk, or a sub-path). */
  limbId: string | null;
  onNewLimb: number;
  attachT: number | null;
  side: -1 | 1;
  angle: number;
}

type PathLike = Pick<Branch, 'id' | 'parentBranchId' | 'limbId' | 'side' | 'createdAt'>;
type LimbLike = Pick<Limb, 'id' | 'ordinal' | 'side' | 'angle' | 'createdAt'>;

const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();

/** How many paths the tree waits for before growing limb number `ordinal` (8-10 by default). */
export function limbInterval(userId: string, ordinal: number, cfg: GrowthConfig = GROWTH): number {
  const { everyMin, everyMax } = cfg.limb;
  return everyMin + (hashString(`${userId}:limb:${ordinal}`) % (everyMax - everyMin + 1));
}

/** How many main limbs this tree's trunk splits into in the end (3 or 4; it starts with 2). */
export function mainLimbCount(userId: string, cfg: GrowthConfig = GROWTH): number {
  const { mainMin, mainMax } = cfg.limb;
  return mainMin + (hashString(`${userId}:main`) % (mainMax - mainMin + 1));
}

/** Main limbs are the first ones grown (ordinal below the tree's main limb count). */
export const isMainLimb = (userId: string, ordinal: number, cfg: GrowthConfig = GROWTH) =>
  ordinal < mainLimbCount(userId, cfg);

export function planPlacement(
  userId: string,
  limbs: LimbLike[],
  paths: PathLike[],
  parent: (PathLike & { side: -1 | 1 | null }) | null,
  rand: () => number = Math.random,
  cfg: GrowthConfig = GROWTH,
): Placement {
  const L = cfg.limb;
  const B = cfg.branch;

  const sorted = [...limbs].sort((a, b) => a.ordinal - b.ordinal);
  const last = sorted[sorted.length - 1];
  const since = last ? paths.filter((p) => p.createdAt > last.createdAt).length : paths.length;

  // Balance: count limbs, and paths straight off the trunk, on each side.
  const weight = { [-1]: 0, [1]: 0 } as Record<-1 | 1, number>;
  for (const l of sorted) weight[l.side] += 2;
  for (const p of paths) if (!p.parentBranchId && !p.limbId && p.side) weight[p.side] += 1;
  const lighter = (): -1 | 1 => (weight[-1] === weight[1] ? (rand() < 0.5 ? -1 : 1) : weight[-1] < weight[1] ? -1 : 1);

  const newLimbs: NewLimb[] = [];
  const seed = () => Math.floor(rand() * 2 ** 31);
  if (!sorted.length) {
    // The first path: the trunk splits into two main limbs, one each side, angled outward.
    const first: -1 | 1 = rand() < 0.5 ? -1 : 1;
    for (const [i, side] of [first, -first as -1 | 1].entries())
      newLimbs.push({ ordinal: i, side, angle: between(rand, L.pairAngleMin, L.pairAngleMax), seed: seed() });
  } else if (since >= limbInterval(userId, sorted.length, cfg)) {
    const ordinal = sorted.length;
    // Limbs alternate sides (the side with fewer limbs; on a tie, opposite the last one).
    const left = sorted.filter((l) => l.side < 0).length;
    const right = sorted.length - left;
    const limbSide: -1 | 1 = left < right ? -1 : right < left ? 1 : last ? (-last.side as -1 | 1) : lighter();
    if (isMainLimb(userId, ordinal, cfg)) {
      // A third main limb reaches up through the middle; a fourth spreads wide and low.
      const upright = ordinal === 2;
      newLimbs.push({
        ordinal,
        side: limbSide,
        angle: upright ? between(rand, L.uprightAngleMin, L.uprightAngleMax) : between(rand, L.wideAngleMin, L.wideAngleMax),
        seed: seed(),
      });
    } else {
      // A side limb off a main limb: spreading, a little flatter than the main limbs.
      newLimbs.push({ ordinal, side: limbSide, angle: between(rand, L.angleMin, L.angleMax), seed: seed() });
    }
  }

  // A sub-path forks off its parent, mostly upward.
  if (parent) {
    const up = rand() >= B.forkDownChance;
    return {
      newLimbs,
      limbId: null,
      onNewLimb: -1,
      attachT: null,
      side: parent.side ?? 1,
      angle: (up ? 1 : -1) * between(rand, B.forkAngleMin, B.forkAngleMax),
    };
  }

  // A random limb, favoring ones with fewer paths so the crown fills in evenly,
  // and toward the side with fewer paths, so the crown stays balanced.
  const count = new Map<string, number>();
  const sidePaths = { [-1]: 0, [1]: 0 } as Record<-1 | 1, number>;
  for (const p of paths) {
    if (p.limbId) count.set(p.limbId, (count.get(p.limbId) ?? 0) + 1);
    if (!p.parentBranchId && p.side) sidePaths[p.side] += 1;
  }
  const sideBoost = (side: -1 | 1) => 1 + Math.min(3, Math.max(0, sidePaths[-side as -1 | 1] - sidePaths[side]) / 3);
  const options: { id: string | null; isNew: number; side: -1 | 1; angle: number; main: boolean; w: number }[] = sorted.map((l) => ({
    id: l.id,
    isNew: -1,
    side: l.side,
    angle: l.angle,
    main: isMainLimb(userId, l.ordinal, cfg),
    w: sideBoost(l.side) / (1 + (count.get(l.id) ?? 0)),
  }));
  newLimbs.forEach((l, i) =>
    options.push({ id: null, isNew: i, side: l.side, angle: l.angle, main: isMainLimb(userId, l.ordinal, cfg), w: sideBoost(l.side) }),
  );
  if (!options.length) {
    // (Not reached: the first path always splits the trunk.) Straight off the trunk.
    return { newLimbs, limbId: null, onNewLimb: -1, attachT: rand(), side: lighter(), angle: between(rand, B.angleMin, B.angleMax) };
  }
  let pick = rand() * options.reduce((a, o) => a + o.w, 0);
  let chosen = options[options.length - 1];
  for (const o of options) {
    pick -= o.w;
    if (pick <= 0) {
      chosen = o;
      break;
    }
  }
  // Outward. Off a main limb (steep), flatter than the limb so the crown spreads; off a side limb
  // (flat), a little steeper, close to its direction so it doesn't cross into the limb above.
  // Some paths off a main limb grow up and inward instead, filling the middle of the crown.
  const inward = chosen.main && rand() < B.inwardChance;
  const angle = inward
    ? between(rand, B.inwardAngleMin, B.inwardAngleMax)
    : chosen.main
      ? chosen.angle - between(rand, B.mainOffsetMin, B.mainOffsetMax)
      : chosen.angle + between(rand, B.limbOffsetMin, B.limbOffsetMax);
  return {
    newLimbs,
    limbId: chosen.id,
    onNewLimb: chosen.isNew,
    attachT: between(rand, chosen.main ? L.mainAttachMin : L.attachMin, 1),
    side: inward ? (-chosen.side as -1 | 1) : chosen.side,
    angle: Math.min(B.angleMax, Math.max(B.angleMin, angle)),
  };
}
