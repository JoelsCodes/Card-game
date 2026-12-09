/**
 * Where a new path goes, decided once when it is created (and then stored).
 *
 * Trunk first (see layout.ts): every own path is a side branch of the trunk, in the next slot
 * above the newest one, sides alternating. The layout derives the slot and side from creation
 * order and the angle from the path's stored seed, so nothing here moves an existing branch.
 * A sub-path forks off its parent path, mostly upward. The tree grows no limbs any more.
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
  /** Limbs to grow now: always none under the trunk-first rule (kept for the stores' interface). */
  newLimbs: NewLimb[];
  /** Always null: paths sprout from the trunk or from their parent. */
  limbId: string | null;
  onNewLimb: number;
  attachT: number | null;
  side: -1 | 1;
  angle: number;
}

type PathLike = Pick<Branch, 'id' | 'parentBranchId' | 'limbId' | 'side' | 'createdAt'>;
type LimbLike = Pick<Limb, 'id' | 'ordinal' | 'side' | 'angle' | 'createdAt'>;

const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();

/** The side a tree's first trunk branch grows toward (later ones alternate). Matches layout.ts. */
export const firstTrunkSide = (userId: string): -1 | 1 => (hashString(userId + ':side') % 2 ? 1 : -1);

export function planPlacement(
  userId: string,
  _limbs: LimbLike[],
  paths: PathLike[],
  parent: (PathLike & { side: -1 | 1 | null }) | null,
  rand: () => number = Math.random,
  cfg: GrowthConfig = GROWTH,
): Placement {
  const B = cfg.branch;
  const T = cfg.trunk;
  if (parent) {
    const up = rand() >= B.forkDownChance;
    return {
      newLimbs: [],
      limbId: null,
      onNewLimb: -1,
      attachT: null,
      side: parent.side ?? 1,
      angle: (up ? 1 : -1) * between(rand, B.forkAngleMin, B.forkAngleMax),
    };
  }
  // The next trunk slot: sides alternate from the tree's first side.
  const k = paths.filter((p) => !p.parentBranchId).length;
  const s0 = firstTrunkSide(userId);
  return {
    newLimbs: [],
    limbId: null,
    onNewLimb: -1,
    attachT: null,
    side: k % 2 === 0 ? s0 : (-s0 as -1 | 1),
    angle: between(rand, T.lowAngle, T.highAngle),
  };
}
