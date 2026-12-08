/**
 * Where a new path goes, decided once when it is created (and then stored).
 *
 * - The trunk grows a new main limb on its own about every 8-10 paths, on the lighter side
 *   (so the crown stays balanced) at a random angle. Limbs are structure only.
 * - An own path sprouts from a random point along an existing limb (favoring limbs with fewer
 *   paths), angled up and outward; from the trunk while there are no limbs yet.
 * - A sub-path forks off its parent path. Nothing else splits a branch. (Sub-paths are paths
 *   too: they count toward the next limb, which the trunk may grow when one is made.)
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
  /** A limb the trunk grows now, before this path is placed (it gets the path's limb if `onNewLimb`). */
  newLimb: NewLimb | null;
  /** The existing limb the path sprouts from (null = the trunk, the new limb, or a sub-path). */
  limbId: string | null;
  onNewLimb: boolean;
  attachT: number | null;
  side: -1 | 1;
  angle: number;
}

type PathLike = Pick<Branch, 'id' | 'parentBranchId' | 'limbId' | 'side' | 'createdAt'>;
type LimbLike = Pick<Limb, 'id' | 'ordinal' | 'side' | 'angle' | 'createdAt'>;

const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();

/** How many paths the trunk waits for before growing limb number `ordinal` (8-10 by default). */
export function limbInterval(userId: string, ordinal: number, cfg: GrowthConfig = GROWTH): number {
  const { everyMin, everyMax } = cfg.limb;
  return everyMin + (hashString(`${userId}:limb:${ordinal}`) % (everyMax - everyMin + 1));
}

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

  let newLimb: NewLimb | null = null;
  if (since >= limbInterval(userId, sorted.length, cfg)) {
    // Early (low) limbs spread out; later (high) ones reach up: a rounded crown.
    const up = Math.min(1, sorted.length / L.uprightBy);
    // Limbs alternate sides (the side with fewer limbs; on a tie, opposite the last one), so both
    // sides fill evenly up the trunk.
    const left = sorted.filter((l) => l.side < 0).length;
    const right = sorted.length - left;
    const limbSide: -1 | 1 = left < right ? -1 : right < left ? 1 : last ? (-last.side as -1 | 1) : lighter();
    newLimb = {
      ordinal: sorted.length,
      side: limbSide,
      angle: between(rand, L.angleMin + (L.angleMinHigh - L.angleMin) * up, L.angleMax + (L.angleMaxHigh - L.angleMax) * up),
      seed: Math.floor(rand() * 2 ** 31),
    };
  }

  // A sub-path forks off its parent, mostly upward.
  if (parent) {
    const up = rand() >= B.forkDownChance;
    return {
      newLimb,
      limbId: null,
      onNewLimb: false,
      attachT: null,
      side: parent.side ?? 1,
      angle: (up ? 1 : -1) * between(rand, B.forkAngleMin, B.forkAngleMax),
    };
  }

  const angle = between(rand, B.angleMin, B.angleMax);
  if (!sorted.length && !newLimb) {
    // No limbs yet: straight off the trunk.
    return { newLimb: null, limbId: null, onNewLimb: false, attachT: rand(), side: lighter(), angle };
  }

  // A random limb, favoring ones with fewer paths so the crown fills in evenly.
  // ...and toward the side with fewer paths, so the crown stays balanced.
  const count = new Map<string, number>();
  const sidePaths = { [-1]: 0, [1]: 0 } as Record<-1 | 1, number>;
  for (const p of paths) {
    if (p.limbId) count.set(p.limbId, (count.get(p.limbId) ?? 0) + 1);
    if (!p.parentBranchId && p.side) sidePaths[p.side] += 1;
  }
  const sideBoost = (side: -1 | 1) => 1 + Math.min(3, Math.max(0, sidePaths[-side as -1 | 1] - sidePaths[side]) / 3);
  const options: { id: string | null; side: -1 | 1; w: number }[] = sorted.map((l) => ({
    id: l.id,
    side: l.side,
    w: sideBoost(l.side) / (1 + (count.get(l.id) ?? 0)),
  }));
  if (newLimb) options.push({ id: null, side: newLimb.side, w: sideBoost(newLimb.side) });
  let pick = rand() * options.reduce((a, o) => a + o.w, 0);
  let chosen = options[options.length - 1];
  for (const o of options) {
    pick -= o.w;
    if (pick <= 0) {
      chosen = o;
      break;
    }
  }
  // Up and outward, but close to the limb's own direction so it doesn't cross into the limb above.
  const limbAngle = chosen.id ? sorted.find((l) => l.id === chosen.id)!.angle : newLimb!.angle;
  return {
    newLimb,
    limbId: chosen.id,
    onNewLimb: chosen.id === null,
    attachT: between(rand, L.attachMin, 1),
    side: chosen.side,
    angle: Math.min(B.angleMax, Math.max(B.angleMin, limbAngle + between(rand, B.limbOffsetMin, B.limbOffsetMax))),
  };
}
