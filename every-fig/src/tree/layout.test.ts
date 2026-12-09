/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDb } from '../../tests/e2e/fixture';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { figCount, growthForm, GROWTH_FORMS, hitTestBranch, layoutTree, trunkWidth, type BranchGeom, type GrowthFormKind, type SpinePoint, type TreeLayout } from './layout';
import { planPlacement } from './placement';

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5, clusterVariants: 3, grassVariants: 3 };

/** A grown tree of n paths, made through the real placement planner. */
const grown = (n: number, seed = 11, userId = 'u') => makeDb(n, { seed, userId });
const treeOf = (n: number, seed = 11, userId = 'u') => {
  const db = grown(n, seed, userId);
  return layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
};
/** A user id whose tree grows in the given form (and, for multi, with that many trunks). */
const userWith = (kind: GrowthFormKind, stems = 0) => {
  for (let i = 0; ; i++) {
    const f = growthForm(`user-${i}`);
    if (f.kind === kind && (!stems || f.stems === stems)) return `user-${i}`;
  }
};
const SPREADING = userWith('spreading');

function branch(i: number, extra: Partial<Branch> = {}): Branch {
  return {
    id: `b${i}`,
    userId: 'u',
    title: `Path ${i}`,
    origin: 'path',
    parentBranchId: null,
    forkEntryId: null,
    limbId: null,
    attachT: 0.5,
    side: i % 2 ? 1 : -1,
    angle: 40,
    layoutSeed: 1000 + i,
    visibility: 'private',
    entryCount: 0,
    lastGrownAt: '2026-01-01T00:00:00Z',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    ...extra,
  };
}

function seg(b: number, k: number, day = 0): EntrySegment {
  return {
    id: `e${b}-${k}`,
    branchId: `b${b}`,
    kind: 'note',
    segmentVariant: (k % 6) + 1,
    segmentScale: 1,
    segmentAngle: 0,
    createdAt: new Date(Date.UTC(2026, 0, 1 + day, 1, k)).toISOString(),
  };
}

const limb = (i: number, extra: Partial<Limb> = {}): Limb => ({
  id: `l${i}`,
  userId: 'u',
  ordinal: i,
  side: 1,
  angle: 40,
  seed: 77 + i,
  createdAt: new Date(Date.UTC(2025, 11, 31, 23, i)).toISOString(),
  ...extra,
});

const lay = (branches: Branch[], segments: EntrySegment[], limbs: Limb[] = []) =>
  layoutTree({ limbs, branches, segments }, ART);
const geom = (l: TreeLayout, id: string): BranchGeom => {
  const g = l.branches.find((b) => b.id === id);
  assert.ok(g, `branch ${id} laid out`);
  return g;
};
const first = (g: BranchGeom) => g.segments[0].points[0];
const last = <T,>(a: T[]): T => a[a.length - 1];
const xy = (p: { x: number; y: number }) => ({ x: +p.x.toFixed(6), y: +p.y.toFixed(6) });
const arc = (pts: { x: number; y: number }[]) =>
  pts.slice(1).reduce((acc, p, i) => acc + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
const distToPolyline = (pts: SpinePoint[], p: { x: number; y: number }) =>
  Math.min(
    ...pts.slice(1).map((b, i) => {
      const a = pts[i];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
      return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t);
    }),
  );

// ---- Entries and branches -----------------------------------------------------------------

test('each entry adds exactly one curved segment to its branch, chained end to start', () => {
  const l = lay([branch(0), branch(1)], [seg(0, 0), seg(0, 1), seg(0, 2), seg(1, 0)]);
  const s = geom(l, 'b0').segments;
  assert.equal(s.length, 3);
  assert.equal(geom(l, 'b1').segments.length, 1);
  assert.deepEqual(s.map((x) => x.entryId), ['e0-0', 'e0-1', 'e0-2']);
  assert.deepEqual(xy(s[1].points[0]), xy(last(s[0].points)));
});

test('segment length follows the stored 85-115% scale', () => {
  const a = { ...seg(0, 0), segmentScale: 0.85 };
  const b = { ...seg(0, 1), segmentScale: 1.15 };
  const [s0, s1] = geom(lay([branch(0)], [a, b]), 'b0').segments;
  // (Both scaled by the branch's size for its height.)
  assert.ok(Math.abs(arc(s1.points) / arc(s0.points) - 1.15 / 0.85) < 1e-6);
  assert.ok(arc(s0.points) >= GROWTH.branch.segmentLength * 0.85 * GROWTH.trunk.topScale - 1e-6);
});

// ---- Limbs ----------------------------------------------------------------------------------

// ---- Forks -------------------------------------------------------------------------------------

test('only a sub-path forks a branch, at its fork entry', () => {
  const l = lay(
    [branch(0), branch(1), branch(2, { parentBranchId: 'b0', forkEntryId: 'e0-1', angle: 35 })],
    [seg(0, 0), seg(0, 1), seg(0, 2), seg(1, 0), seg(2, 0)],
  );
  const parent = geom(l, 'b0');
  assert.deepEqual(xy(first(geom(l, 'b2'))), xy(last(parent.segments[1].points)));
  assert.equal(geom(l, 'b2').parentId, 'b0');
  assert.ok(first(geom(l, 'b2')).t <= last(parent.segments[1].points).t + 1e-9, 'no thicker than its parent');
});

test('a sub-path whose parent is missing or newer grows as a path of its own', () => {
  const l = lay([branch(0, { parentBranchId: 'b9' }), branch(1, { parentBranchId: 'b2' }), branch(2)], [seg(0, 0), seg(1, 0), seg(2, 0)]);
  assert.equal(geom(l, 'b0').depth, 0);
  assert.equal(geom(l, 'b1').depth, 0);
});

// ---- Placement (decided once, when a path is created) ------------------------------------------

test('new paths are angled up and outward; sub-paths fork off their parent', () => {
  const B = GROWTH.branch;
  const p = planPlacement('u', [], [], null, () => 0.5);
  assert.ok(p.angle >= B.angleMin && p.angle <= B.angleMax);
  const sub = planPlacement('u', [], [], { id: 'x', parentBranchId: null, limbId: null, side: -1, createdAt: '' }, () => 0.9);
  assert.equal(sub.side, -1);
  assert.equal(sub.limbId, null);
  assert.ok(sub.angle >= B.forkAngleMin && sub.angle <= B.forkAngleMax);
});

// ---- Time lapse / stability ----------------------------------------------------------------------

test('time lapse: the tree at any earlier moment is the same tree, cut short', () => {
  const db = grown(60);
  const full = layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
  for (const cut of [8, 20, 41]) {
    const at = db.branches[cut].createdAt;
    const data = { limbs: [], branches: db.branches.filter((b) => b.createdAt <= at), segments: db.entries.filter((e) => e.createdAt <= at) };
    const then = layoutTree(data, ART);
    // The same cut always lays out the same way (the time lapse replays exactly)...
    assert.deepEqual(layoutTree(data, ART), then);
    // ...every path that existed then starts where it starts now, on the same side...
    for (const b of then.branches) {
      if (!b.segments.length || b.depth > 0) continue; // (a fork starts where its parent's entry ends, and the parent's size follows the tree)
      const now = geom(full, b.id);
      assert.equal(now.side, b.side);
      assert.deepEqual(xy(first(now)), xy(first(b)));
    }
    // ...and the tree then was a smaller tree.
    assert.ok(then.treeBounds.minY > full.treeBounds.minY);
  }
});

test('layout is deterministic, whatever order the data arrives in', () => {
  const db = grown(40);
  const a = layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
  const b = layoutTree(
    { limbs: [...db.limbs].reverse(), branches: [...db.branches].reverse(), segments: [...db.entries].reverse() },
    ART,
  );
  assert.deepEqual(a, b);
});

test('old paths without stored placement still lay out the same way every time', () => {
  const old = [0, 1, 2].map((i) => branch(i, { attachT: null, side: null, angle: null }));
  const segs = [seg(0, 0), seg(1, 0), seg(2, 0)];
  assert.deepEqual(lay(old, segs), lay(old, segs));
});

// ---- Trunk ---------------------------------------------------------------------------------------------

test('a full head of leaves at 30, and it keeps filling in', () => {
  let prev = 0;
  for (const n of [3, 10, 20, 30]) {
    const c = treeOf(n).leaves.length;
    assert.ok(c > prev, `more leaves at ${n}`);
    prev = c;
  }
  assert.ok(treeOf(30).leaves.length >= 400, `leafy at 30 (${treeOf(30).leaves.length})`);
});

test('wood tapers: thickness never grows toward the tip', () => {
  for (const br of treeOf(30).branches) {
    const ts = br.segments.flatMap((s) => s.points.map((p) => p.t));
    for (let k = 1; k < ts.length; k++) assert.ok(ts[k] <= ts[k - 1] + 1e-9, `${br.id} tapers`);
  }
});

// ---- Figs, withering, taps, bounds -------------------------------------------------------------------

test('figs appear at the configured entry count', () => {
  const min = GROWTH.figs.minEntries;
  const list = (n: number) => Array.from({ length: n }, (_, k) => seg(0, k));
  assert.equal(figCount(list(min - 1)), 0);
  assert.equal(figCount(list(min)), 1);
  const l = lay([branch(0)], list(min));
  assert.equal(geom(l, 'b0').bearsFigs, true);
  assert.equal(geom(l, 'b0').figs.length, 1);
});

test('fig rules can require time between entries', () => {
  const cfg = { ...GROWTH, figs: { ...GROWTH.figs, minDaysSpan: 3 } };
  const sameDay = Array.from({ length: 6 }, (_, k) => seg(0, k, 0));
  const spread = Array.from({ length: 6 }, (_, k) => seg(0, k, k));
  assert.equal(figCount(sameDay, cfg), 0);
  assert.ok(figCount(spread, cfg) > 0);
});

test('nothing withers: layout ignores how long a branch was untouched', () => {
  const old = [seg(0, 0), seg(0, 1)];
  assert.deepEqual(lay([branch(0)], old), lay([{ ...branch(0), lastGrownAt: '2010-01-01T00:00:00Z' }], old));
});

test('tapping a branch finds it; tapping empty paper finds nothing', () => {
  const l = lay([branch(0), branch(1)], [seg(0, 0), seg(0, 1), seg(1, 0)]);
  const p = geom(l, 'b0').segments[1].points[3];
  assert.equal(hitTestBranch(l, p.x, p.y), 'b0');
  assert.equal(hitTestBranch(l, 5000, 5000), null);
});

test('bounds contain every branch and limb so they can be panned to', () => {
  const t = treeOf(60);
  const pts = [...t.branches.flatMap((b) => b.segments.flatMap((s) => s.points)), ...t.limbs.flatMap((l) => l.spine)];
  for (const p of pts) {
    assert.ok(p.x >= t.bounds.minX && p.x <= t.bounds.maxX);
    assert.ok(p.y >= t.bounds.minY && p.y <= t.bounds.maxY);
  }
  const long = lay([branch(0)], Array.from({ length: 40 }, (_, k) => seg(0, k)));
  assert.ok(long.bounds.maxX - long.bounds.minX > 1500, 'a 40-entry branch runs far off screen');
});

// ---- Spacing and the trunk top ------------------------------------------------------------------

// ---- Leaf and fig drawings (versions) -----------------------------------------------------------

const noVariants = (l: TreeLayout) => JSON.stringify(l, (k, v) => (k === 'variant' ? undefined : v));

test('adding leaf or fig drawings never moves anything: only which drawing each uses', () => {
  const db = grown(40);
  const data = { limbs: db.limbs, branches: db.branches, segments: db.entries };
  const three = layoutTree(data, ART);
  const five = layoutTree(data, { ...ART, leafVariants: 5, figVariants: 5 });
  assert.equal(noVariants(three), noVariants(five));
  const used = new Set(five.leaves.map((s) => s.variant));
  assert.deepEqual([...used].sort(), [1, 2, 3, 4, 5], 'all five leaf drawings are used');
  const figs = new Set(five.branches.flatMap((b) => b.figs.map((f) => f.variant)));
  assert.ok(figs.size > 1 && [...figs].every((v) => v >= 1 && v <= 5), 'figs use several of the five drawings');
});

test("each leaf's drawing comes from its path's stored seed", () => {
  const db = grown(20);
  const data = { limbs: db.limbs, branches: db.branches, segments: db.entries };
  const a = layoutTree(data, { ...ART, leafVariants: 5 });
  assert.deepEqual(
    a.leaves.map((s) => s.variant),
    layoutTree(data, { ...ART, leafVariants: 5 }).leaves.map((s) => s.variant),
    'same tree, same drawings',
  );
  const reseeded = { ...data, branches: data.branches.map((b) => ({ ...b, layoutSeed: b.layoutSeed + 1 })) };
  const b = layoutTree(reseeded, { ...ART, leafVariants: 5 });
  const differ = a.leaves.filter((s, i) => s.variant !== b.leaves[i]?.variant).length;
  assert.ok(differ > a.leaves.length / 2, 'another seed picks other drawings');
});

test('time lapse: leaves keep their drawings as the path grows', () => {
  const art = { ...ART, leafVariants: 5 };
  const segs = Array.from({ length: 14 }, (_, k) => seg(0, k));
  const then = layoutTree({ limbs: [], branches: [branch(0)], segments: segs.slice(0, 8) }, art);
  const now = layoutTree({ limbs: [], branches: [branch(0)], segments: segs }, art);
  // Leaves are listed entry by entry, then the tip's. The first entries' leaves are the same
  // leaves (same angle; they sit a little wider as the wood thickens), with the same drawings.
  const rel = (l: TreeLayout) => l.leaves.slice(0, l.pathLeafCount).map((s) => `${s.angle.toFixed(6)},${s.variant}`);
  const a = rel(then);
  const b = rel(now);
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const tipLeaves = GROWTH.foliage.tipClumps * GROWTH.foliage.leavesPerClump[1];
  assert.ok(same >= a.length - tipLeaves && same > 10, `${same} of ${a.length} leaves unchanged`);
});

test('each path has one main leaf drawing and an occasional second, weighted toward the favourites', () => {
  const weights = [4, 4, 0.6, 1.5, 4];
  const art = { ...ART, leafVariants: 5, leafWeights: weights };
  const segs = Array.from({ length: 10 }, (_, k) => seg(0, k));
  const mains = [0, 0, 0, 0, 0];
  for (let s = 0; s < 400; s++) {
    const br = { ...branch(0), layoutSeed: 1000 + s * 7919 };
    const l = layoutTree({ limbs: [], branches: [br], segments: segs }, art);
    const counts = new Map<number, number>();
    for (const leaf of l.leaves.slice(0, l.pathLeafCount)) counts.set(leaf.variant, (counts.get(leaf.variant) ?? 0) + 1);
    assert.ok(counts.size <= 2, `a path uses at most two leaf drawings (got ${[...counts.keys()]})`);
    const [main, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
    assert.ok(n >= l.pathLeafCount * 0.6, 'the main drawing carries most of the path');
    mains[main - 1]++;
    // Same seed, same drawings: the time lapse replays exactly.
    assert.deepEqual(
      layoutTree({ limbs: [], branches: [br], segments: segs }, art).leaves.map((x) => x.variant),
      l.leaves.map((x) => x.variant),
    );
  }
  const greens = mains[0] + mains[1] + mains[4];
  assert.ok(greens > 400 * 0.7, `green leaves lead most paths (${mains})`);
  assert.ok(mains[2] < 400 * 0.1, `teal leads few paths (${mains})`);
});

// ---- Trunk first ----------------------------------------------------------------------------------

const slot = (k: number) => GROWTH.trunk.firstSlot + k * GROWTH.trunk.slotStep;
const ownOf = (db: ReturnType<typeof grown>) => db.branches.filter((b) => !b.parentBranchId);
/** Where a branch's wood is (thickness also follows what grows beyond, which later forks can add to). */
const shape = (b: BranchGeom) => b.segments.map((s) => s.points.map((p) => [p.x, p.y]));

test('own paths sprout from the trunk, oldest lowest, in their own slot, sides alternating', () => {
  const t = treeOf(35);
  const own = ownOf(grown(35));
  assert.ok(own.length <= GROWTH.dome.splitAfter, 'not split yet');
  assert.equal(t.limbs.length, 3, 'only the crown limbs');
  own.forEach((b, k) => {
    const g = geom(t, b.id);
    assert.ok(Math.abs(first(g).y + slot(k)) < 1e-6, `${b.id} at its slot`);
    if (k > 0) assert.equal(g.side, -geom(t, own[k - 1].id).side, 'sides alternate');
  });
  // Same side: twice the slot step apart, so never crowded.
  assert.ok(2 * GROWTH.trunk.slotStep >= 60);
});

test('branches start at the bark and grow outward, never across the trunk face', () => {
  const t = treeOf(120);
  const db = grown(120);
  const sway = (y: number) => t.trunk.spine.reduce((a, p) => (Math.abs(p.y - y) < Math.abs(a.y - y) ? p : a)).x;
  for (const b of ownOf(db).slice(0, GROWTH.dome.splitAfter)) {
    const g = geom(t, b.id);
    const p = first(g);
    assert.ok(Math.sign(p.x - sway(p.y)) === g.side || Math.abs(p.x - sway(p.y)) < 1, 'starts on its own side');
    for (const s of g.segments) for (const q of s.points.slice(1)) assert.ok(Math.sign(q.x - sway(q.y)) === g.side, 'grows outward');
  }
  const half = (y: number) => t.trunk.spine.reduce((a, q) => (Math.abs(q.y - y) < Math.abs(a.y - y) ? q : a)).t / 2;
  for (const l of t.leaves) assert.ok(l.y <= -t.trunk.height || l.y >= 0 || Math.abs(l.x - sway(l.y)) >= half(l.y) - 15, 'no leaf over the trunk');
  for (const br of t.branches) for (const f of br.figs) assert.ok(f.y <= -t.trunk.height || Math.abs(f.x - sway(f.y)) >= half(f.y) - 15, 'no fig over the trunk');
});

test('nothing moves: adding paths never changes an existing branch, and a time lapse replays exactly', () => {
  const db = grown(120);
  const all = { limbs: [], branches: db.branches, segments: db.entries };
  const full = layoutTree(all, ART);
  for (const cut of [5, 30, 77, 119]) {
    const at = db.branches[cut].createdAt;
    const then = layoutTree(
      { limbs: [], branches: db.branches.filter((b) => b.createdAt <= at), segments: db.entries.filter((e) => e.createdAt <= at) },
      ART,
    );
    for (const b of then.branches) {
      const now = geom(full, b.id);
      if (b.depth > 0 || !b.segments.length) continue;
      assert.deepEqual(xy(first(now)), xy(first(b)), `${b.id} starts where it did`);
    }
  }
  // Adding a path never moves any other.
  const extra = [...db.branches, branch(900, { createdAt: '2030-01-01T00:00:00Z', layoutSeed: 5 })];
  const more = layoutTree({ limbs: [], branches: extra, segments: [...db.entries, { ...seg(900, 0), createdAt: '2030-01-01T00:00:01Z' }] }, ART);
  for (const b of full.branches.filter((x) => x.depth === 0 && x.segments.length)) assert.deepEqual(xy(first(geom(more, b.id))), xy(first(b)));
});

test('the trunk gets taller with every path until it splits, then stays that height', () => {
  let prev = 0;
  const splitAfter = growthForm('u').splitAfter;
  const top = slot(splitAfter - 1) + GROWTH.trunk.leader;
  for (const n of [3, 12, 30, 50, 90, 200, 600]) {
    const t = treeOf(n);
    const own = ownOf(grown(n)).length;
    if (own <= splitAfter) {
      assert.ok(t.trunk.height > prev);
      assert.ok(Math.abs(t.trunk.height - (slot(own - 1) + GROWTH.trunk.leader)) < 1e-6);
    } else assert.ok(Math.abs(t.trunk.height - top) < 1e-6, `${n}: the trunk stopped at the split`);
    prev = t.trunk.height;
  }
});

// ---- The dome ------------------------------------------------------------------------------------

test('after the split, the trunk carries 3 to 5 main limbs and later paths grow from limbs', () => {
  const D = GROWTH.dome;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const user = `user-${seed}`;
    const db = grown(300, seed, user);
    const t = layoutTree({ limbs: [], branches: db.branches, segments: db.entries }, ART);
    const mains = t.limbs.filter((l) => l.main && l.id.startsWith('dome-'));
    assert.ok(mains.length >= D.limbsMin && mains.length <= D.limbsMax, `${mains.length} main limbs`);
    assert.ok(t.limbs.filter((l) => !l.main).length > 0, 'side limbs grow off the main limbs');
    for (const b of ownOf(db).slice(growthForm(user).splitAfter)) {
      const g = geom(t, b.id);
      if (!g.segments.length) continue;
      const near = Math.min(...t.limbs.map((l) => distToPolyline(l.spine, first(g))));
      assert.ok(near < D.tipThickness, `${b.id} starts on a limb (${near.toFixed(1)})`);
    }
  }
});

test('a big tree is a dome: wider than tall, on a short trunk', () => {
  for (const n of [600, 2000]) {
    const t = treeOf(n, 1, SPREADING);
    const b = t.treeBounds;
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    assert.ok(w > h, `${n}: ${w.toFixed(0)} wide, ${h.toFixed(0)} tall`);
    const f = t.trunk.height / h;
    assert.ok(f > 0.12 && f < 0.35, `${n}: trunk is ${(f * 100).toFixed(0)}% of the height`);
  }
  // A mid-size tree is a younger dome already: a short trunk, slim for its crown.
  const mid = treeOf(150, 1, SPREADING);
  const mh = mid.treeBounds.maxY - mid.treeBounds.minY;
  assert.ok(mid.trunk.height / mh < 0.55, 'short trunk at 150');
  assert.ok(mid.trunk.baseWidth < (mid.treeBounds.maxX - mid.treeBounds.minX) * 0.1, 'slim for its crown');
});

for (const [kind, stems] of [['spreading', 0], ['upright', 0], ['leaning', 0], ['multi', 2], ['multi', 3]] as const)
test(`nothing moves, ever: every branch keeps its wood as the tree grows (${kind}${stems ? ` ${stems}` : ''})`, () => {
  const db = grown(400, 11, userWith(kind, stems));
  const full = layoutTree({ limbs: [], branches: db.branches, segments: db.entries }, ART);
  const pts = (s: { points: SpinePoint[] }) => s.points.map(xy);
  for (const cut of [30, 60, 150, 260, 399]) {
    const at = db.branches[cut].createdAt;
    const then = layoutTree(
      { limbs: [], branches: db.branches.filter((b) => b.createdAt <= at), segments: db.entries.filter((e) => e.createdAt <= at) },
      ART,
    );
    for (const b of then.branches) {
      const now = geom(full, b.id);
      // Every entry's wood is exactly where it was (later entries only add on).
      b.segments.forEach((s, k) => assert.deepEqual(pts(now.segments[k]), pts(s), `${b.id} entry ${k} unchanged at cut ${cut}`));
    }
    // Limb wood is only ever added to.
    for (const l of then.limbs.filter((x) => x.id.startsWith('dome-'))) {
      const now = full.limbs.find((x) => x.id === l.id);
      assert.ok(now, `${l.id} still there`);
      l.spine.forEach((p, k) => assert.deepEqual(xy(now.spine[k]), xy(p), `${l.id} point ${k}`));
    }
  }
});

// ---- Growth forms ------------------------------------------------------------------------------

test('every tree gets a growth form from its user, for good, and all four forms occur', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const f = growthForm(`user-${i}`);
    assert.deepEqual(growthForm(`user-${i}`), f, 'the same every time');
    assert.ok(Math.abs(f.tilt) >= GROWTH.forms.tiltMin && Math.abs(f.tilt) <= GROWTH.forms.tiltMax, 'a slight lean');
    assert.equal(f.stems, f.kind === 'multi' ? f.stems : 1);
    if (f.kind === 'multi') assert.ok(f.stems === 2 || f.stems === 3);
    seen.add(f.kind);
  }
  assert.deepEqual([...seen].sort(), [...GROWTH_FORMS].sort());
});

test('forms differ in shape: upright is narrower than spreading, multi has extra trunks, leaning bends', () => {
  const box = (t: TreeLayout) => (t.treeBounds.maxX - t.treeBounds.minX) / (t.treeBounds.maxY - t.treeBounds.minY);
  const spreading = treeOf(600, 1, SPREADING);
  const upright = treeOf(600, 1, userWith('upright'));
  assert.ok(box(upright) < box(spreading) * 0.8, `upright ${box(upright).toFixed(2)} vs spreading ${box(spreading).toFixed(2)}`);
  assert.ok(upright.trunk.height > spreading.trunk.height, 'upright: a taller trunk');
  for (const n of [2, 3]) {
    const t = treeOf(300, 1, userWith('multi', n));
    assert.equal(t.limbs.filter((l) => l.id.startsWith('stem-')).length, n - 1, `${n} trunks`);
  }
  const lu = userWith('leaning');
  const lean = treeOf(300, 1, lu);
  const top = lean.trunk.spine[lean.trunk.spine.length - 1];
  assert.ok(Math.sign(top.x) === growthForm(lu).dir && Math.abs(top.x) > lean.trunk.height * 0.2, 'the trunk bends to its side');
});

test('main limbs are uneven: one or two dominate, and the two sides do not mirror', () => {
  for (const user of ['user-1', 'user-2', 'user-3', 'user-4', 'user-5']) {
    const t = treeOf(600, 1, user);
    const mains = t.limbs.filter((l) => l.main && l.id.startsWith('dome-'));
    // A main limb's reach: how many paths and side limbs it carries shows in its thickness and length.
    const reach = mains.map((l) => l.length);
    assert.ok(Math.max(...reach) > Math.min(...reach) * 1.3, `${user}: limb lengths ${reach.map((r) => r.toFixed(0))}`);
    // Main limbs come in order round the crown (right to left): read the other way, they differ.
    const odd = reach.reduce((acc, r, i) => acc + Math.abs(r - reach[reach.length - 1 - i]), 0);
    assert.ok(odd > 0.15 * reach.reduce((a, r) => a + r, 0), `${user}: mirrored ${reach.map((r) => r.toFixed(0))}`);
  }
});

test('trunk width: quick while young, slowing, levelling off under the cap', () => {
  const T = GROWTH.trunk;
  const ws = [0, 5, 10, 20, 40, 80, 160, 320, 600, 2000].map((n) => trunkWidth(n));
  for (let i = 1; i < ws.length; i++) assert.ok(ws[i] > ws[i - 1], 'still growing');
  // The drawn trunk never gets thinner as the tree grows, through the split too.
  let w = 0;
  for (let n = 7; n <= 700; n += 7) {
    const d = treeOf(n, 1).trunk.baseWidth;
    assert.ok(d >= w - 1e-9, `${n}: ${d} after ${w}`);
    w = d;
  }
  const gains = ws.slice(1).map((w, i) => (w - ws[i]) / ([5, 5, 10, 20, 40, 80, 160, 280, 1400][i]));
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] < gains[i - 1], 'slower per path');
  assert.ok(ws[ws.length - 1] <= T.maxWidth, 'never past the cap');
  assert.ok(trunkWidth(600) > T.maxWidth * 0.97, 'near the cap by 600 paths');
  // About half a 390-pt screen at the close-up scale.
  assert.ok(T.maxWidth * GROWTH.view.scale <= 390 * 0.52);
  for (const n of [12, 120, 300]) assert.ok(treeOf(n).trunk.baseWidth <= T.maxWidth + 1e-9);
  // Very large trees keep thickening a little past the cap, to hold up their wide crown.
  const big = treeOf(2000, 1).trunk.baseWidth;
  assert.ok(big > T.maxWidth * 1.3 && big <= T.maxWidth + GROWTH.dome.bigExtra, `2000 paths: ${big.toFixed(0)}`);
  assert.ok(treeOf(600, 1).trunk.baseWidth <= T.maxWidth, 'up to 600 paths, unchanged');
});

test('fewer leaves per branch as the tree grows', () => {
  const per = (n: number) => {
    const t = treeOf(n);
    return t.leaves.length / t.branches.reduce((a, b) => a + b.segments.length + 1, 0);
  };
  assert.ok(per(300) < per(40) * 0.85, `${per(300).toFixed(2)} vs ${per(40).toFixed(2)}`);
  assert.ok(per(300) > 0, 'still leafy');
});

test('every branch of a big tree carries leaves at its tip (no bare fans)', () => {
  const t = treeOf(300);
  const sway = (y: number) => t.trunk.spine.reduce((a, p) => (Math.abs(p.y - y) < Math.abs(a.y - y) ? p : a));
  const bare = t.branches.filter((b) => b.segments.length && !t.leaves.some((l) => Math.hypot(l.x - b.end.x, l.y - b.end.y) < 140));
  // The only bare ones are short paths the thickening trunk has grown over (their tip is under the bark).
  for (const b of bare) {
    const c = sway(b.end.y);
    assert.ok(Math.abs(b.end.x - c.x) < c.t / 2 + 20, `${b.id} is bare only where the trunk covers it`);
  }
  assert.ok(bare.length < t.branches.length * 0.03);
});

test('new paths alternate sides from the planner too, and need no limbs', () => {
  const db = grown(30);
  assert.equal(db.limbs.length, 0);
  ownOf(db).forEach((b, k) => k && assert.equal(b.side, -ownOf(db)[k - 1].side!));
});
