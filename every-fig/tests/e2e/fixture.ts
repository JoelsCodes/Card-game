/**
 * Builds a believable local-store tree by "creating" paths one at a time through the real
 * placement planner (limbs every 8-10 paths, sub-paths as forks). Deterministic.
 */
import { planPlacement } from '../../src/tree/placement';
import { rng } from '../../src/tree/random';
import type { Branch, Entry, Limb } from '../../src/types';

export interface FixtureOptions {
  /** Share of new paths that are sub-paths of an existing path. */
  subPathChance?: number;
  titles?: string[];
  seed?: number;
  userId?: string;
  name?: string;
}

export function makeDb(n: number, opts: FixtureOptions = {}) {
  const r = rng(opts.seed ?? 11);
  const userId = opts.userId ?? 'u';
  const limbs: Limb[] = [];
  const branches: Branch[] = [];
  const entries: Entry[] = [];
  let t = Date.parse('2026-01-01T00:00:00Z');
  const stamp = () => new Date((t += 60e3)).toISOString();
  for (let i = 0; i < n; i++) {
    const id = `b${i}`;
    const parent = i >= 3 && r() < (opts.subPathChance ?? 0.2) ? branches[Math.floor(r() * i)] : null;
    const plan = planPlacement(userId, limbs, branches, parent, r);
    let limbId = plan.limbId;
    const createdAt = stamp();
    plan.newLimbs.forEach((nl, k) => {
      const limb: Limb = { id: `l${limbs.length}`, userId, ...nl, createdAt };
      limbs.push(limb);
      if (plan.onNewLimb === k) limbId = limb.id;
    });
    const parentEntries = parent ? entries.filter((e) => e.branchId === parent.id) : [];
    branches.push({
      id,
      userId,
      title: opts.titles?.[i] ?? `Path ${i + 1}`,
      origin: 'path',
      parentBranchId: parent?.id ?? null,
      forkEntryId: parentEntries.length ? parentEntries[parentEntries.length - 1].id : null,
      limbId,
      attachT: plan.attachT,
      side: plan.side,
      angle: plan.angle,
      layoutSeed: Math.floor(r() * 1e9),
      visibility: 'private',
      entryCount: 0,
      lastGrownAt: createdAt,
      createdAt: new Date((t += 1000)).toISOString(),
    });
    // Independent of n, so a bigger tree is the same tree grown on (good for time-lapse checks).
    const count = 1 + Math.floor(r() * r() * 9);
    for (let k = 0; k < count; k++) {
      entries.push({
        id: `${id}-${k}`,
        branchId: id,
        kind: 'note',
        name: `Entry ${k + 1}`,
        body: null,
        photoPath: null,
        createdAt: stamp(),
        segmentVariant: 1 + Math.floor(r() * 6),
        segmentScale: 0.85 + r() * 0.3,
        segmentAngle: r() * 8 - 4,
      });
    }
  }
  return {
    userId,
    profile: { id: userId, displayName: opts.name ?? 'Esther', treeVisibility: 'private', onboardedAt: '2026-01-01T00:00:00.000Z' },
    limbs,
    branches,
    entries,
  };
}
