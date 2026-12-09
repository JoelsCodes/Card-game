/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDb } from '../../tests/e2e/fixture';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { figCount, hitTestBranch, layoutTree, trunkWidth, type BranchGeom, type SpinePoint, type TreeLayout } from './layout';
import { isMainLimb, limbInterval, mainLimbCount, planPlacement } from './placement';

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5, clusterVariants: 3, grassVariants: 3 };

/** A grown tree of n paths, made through the real placement planner. */
const grown = (n: number, seed = 11) => makeDb(n, { seed });
const treeOf = (n: number, seed = 11) => {
  const db = grown(n, seed);
  return layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
};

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
  assert.ok(Math.abs(arc(s0.points) - GROWTH.branch.segmentLength * 0.85) < 1e-6);
  assert.ok(Math.abs(arc(s1.points) - GROWTH.branch.segmentLength * 1.15) < 1e-6);
});

test('a path starts at its stored angle and side', () => {
  const l = lay([branch(0, { side: 1, angle: 60 })], [seg(0, 0)]);
  const p = first(geom(l, 'b0'));
  assert.ok(Math.abs(p.h - Math.atan2(-Math.sin(Math.PI / 3), Math.cos(Math.PI / 3))) < 1e-9);
  assert.equal(geom(l, 'b0').side, 1);
});

// ---- Limbs ----------------------------------------------------------------------------------

test('a path on a limb sprouts from its stored point along that limb', () => {
  const ls = [limb(0, { side: -1 })];
  const bs = [branch(0, { limbId: 'l0', attachT: 0.6 }), branch(1, { limbId: 'l0', attachT: 1 })];
  const l = lay(bs, [seg(0, 0), seg(1, 0)], ls);
  const lg = l.limbs[0];
  assert.equal(l.limbs.length, 1);
  assert.ok(lg.main, 'the first limb is a main limb');
  for (const id of ['b0', 'b1']) assert.ok(distToPolyline(lg.spine, first(geom(l, id))) < 1e-6, `${id} on the limb`);
  // The point is attachT of the limb's length when the path was made.
  const L = GROWTH.limb;
  const along = (p: SpinePoint) => {
    let acc = 0;
    for (let j = 1; j < lg.spine.length; j++) {
      const a = lg.spine[j - 1];
      const b = lg.spine[j];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (distToPolyline([a, b], p) < 1e-6) return acc + Math.hypot(p.x - a.x, p.y - a.y);
      acc += seg;
    }
    return NaN;
  };
  assert.ok(Math.abs(along(first(geom(l, 'b0'))) - 0.6 * (L.mainBaseLength + L.mainLengthPerOwn)) < 1e-6);
  // b1 came after b0: the limb carried two paths then, and the tree had one more path.
  assert.ok(Math.abs(along(first(geom(l, 'b1'))) - (L.mainBaseLength + 2 * L.mainLengthPerOwn + L.mainLengthPerPath)) < 1e-6);
  // Paths on a left limb grow left.
  assert.equal(geom(l, 'b0').side, -1);
});

test('limbs are structure only: not paths, not tappable, no label', () => {
  const ls = [limb(0)];
  const l = lay([branch(0, { limbId: 'l0', attachT: 1 })], [seg(0, 0)], ls);
  assert.equal(l.branches.length, 1, 'only the path is a branch');
  // Near the trunk end of the limb (paths sprout further out): nothing to tap.
  const p = l.limbs[0].spine[2];
  assert.equal(hitTestBranch(l, p.x, p.y, 0), null);
});

test('limbs lengthen and thicken a little as paths are added to them', () => {
  const ls = [limb(0)];
  const one = lay([branch(0, { limbId: 'l0' })], [seg(0, 0)], ls).limbs[0];
  const three = lay(
    [branch(0, { limbId: 'l0' }), branch(1, { limbId: 'l0' }), branch(2, { limbId: 'l0' })],
    [seg(0, 0), seg(1, 0), seg(2, 0)],
    ls,
  ).limbs[0];
  const L = GROWTH.limb;
  assert.ok(three.length > one.length);
  assert.ok(three.length - one.length <= 2 * (L.mainLengthPerOwn + L.mainLengthPerPath + L.mainLengthPerEntry) + 1e-9, 'only a little');
  assert.ok(three.spine[0].t > one.spine[0].t);
  // Lengthening only adds to the end: the existing part keeps its shape (the fork itself rises).
  const rel = (p: SpinePoint, o: SpinePoint) => xy({ x: p.x - o.x, y: p.y - o.y });
  one.spine.slice(0, -1).forEach((p, j) => assert.deepEqual(rel(p, one.spine[0]), rel(three.spine[j], three.spine[0])));
});

test('a limb tapers from the trunk out', () => {
  const t = treeOf(60);
  assert.ok(t.limbs.length >= 5);
  for (const lg of t.limbs)
    for (let j = 1; j < lg.spine.length; j++) assert.ok(lg.spine[j].t <= lg.spine[j - 1].t + 1e-9);
});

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

test('own paths never start on another path; sub-paths always do', () => {
  const t = treeOf(80);
  const db = grown(80);
  const ends = new Map(t.branches.map((b) => [b.id, b.segments.flatMap((s) => s.points)]));
  for (const b of db.branches) {
    const p = first(geom(t, b.id));
    if (b.parentBranchId) {
      assert.ok(distToPolyline(ends.get(b.parentBranchId)!, p) < 1e-6, `${b.id} forks off its parent`);
    } else if (b.limbId) {
      const lg = t.limbs.find((x) => x.id === b.limbId)!;
      assert.ok(distToPolyline(lg.spine, p) < 1e-6, `${b.id} sprouts from its limb`);
    } else {
      // The trunk's drawn center line is sampled every ~14 points: allow for the chord.
      assert.ok(distToPolyline(t.trunk.spine, p) < 1, `${b.id} sprouts from the trunk`);
    }
  }
});

test('a sub-path whose parent is missing or newer grows as a path of its own', () => {
  const l = lay([branch(0, { parentBranchId: 'b9' }), branch(1, { parentBranchId: 'b2' }), branch(2)], [seg(0, 0), seg(1, 0), seg(2, 0)]);
  assert.equal(geom(l, 'b0').depth, 0);
  assert.equal(geom(l, 'b1').depth, 0);
});

// ---- Placement (decided once, when a path is created) ------------------------------------------

test('the trunk splits in two with the first path, then grows a limb every 8-10 paths, on its own', () => {
  const db = grown(120);
  // Both grow with the first path (before the second one).
  assert.equal(db.limbs[0].createdAt, db.limbs[1].createdAt);
  assert.ok(db.limbs[1].createdAt < db.branches[1].createdAt);
  assert.equal(db.branches[0].limbId && db.limbs.slice(0, 2).some((l) => l.id === db.branches[0].limbId), true);
  assert.notEqual(db.limbs[0].side, db.limbs[1].side, 'the first two main limbs go opposite ways');
  assert.ok(db.limbs.length >= 12 && db.limbs.length <= 16, `${db.limbs.length} limbs for 120 paths`);
  db.limbs.slice(2).forEach((l, k) => {
    const i = k + 2;
    const since = db.branches.filter((b) => b.createdAt > db.limbs[i - 1].createdAt && b.createdAt < l.createdAt);
    assert.equal(since.length, limbInterval('u', i), `limb ${i} after its interval`);
    assert.ok(limbInterval('u', i) >= 8 && limbInterval('u', i) <= 10);
  });
  // 3 or 4 main limbs in the end; the rest are side limbs.
  const mains = db.limbs.filter((l) => isMainLimb('u', l.ordinal)).length;
  assert.equal(mains, mainLimbCount('u'));
  assert.ok(mains >= 3 && mains <= 4);
});

test('own paths come off the trunk only until there are limbs; sub-paths have no limb', () => {
  const db = grown(80);
  const firstLimb = db.limbs[0].createdAt;
  for (const b of db.branches) {
    if (b.parentBranchId) assert.equal(b.limbId, null);
    else if (b.createdAt > firstLimb) assert.ok(b.limbId, `${b.title} is on a limb`);
    else assert.equal(b.limbId, null);
  }
});

test('the crown stays balanced: limbs and paths on both sides', () => {
  for (const seed of [3, 11, 29]) {
    const db = grown(120, seed);
    const left = db.limbs.filter((l) => l.side < 0).length;
    assert.ok(Math.abs(2 * left - db.limbs.length) <= 2, `limbs balanced (seed ${seed})`);
    const own = db.branches.filter((b) => !b.parentBranchId);
    const lp = own.filter((b) => b.side === -1).length / own.length;
    assert.ok(lp > 0.35 && lp < 0.65, `paths balanced (seed ${seed}: ${lp.toFixed(2)})`);
  }
});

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
  const rel = (p: { x: number; y: number }, o: { x: number; y: number }) => xy({ x: p.x - o.x, y: p.y - o.y });
  for (const cut of [8, 20, 41]) {
    const at = db.branches[cut].createdAt;
    const then = layoutTree(
      {
        limbs: db.limbs.filter((l) => l.createdAt <= at),
        branches: db.branches.filter((b) => b.createdAt <= at),
        segments: db.entries.filter((e) => e.createdAt <= at),
      },
      ART,
    );
    // The tree has grown taller since (the crown rose with the fork), but every branch that existed
    // then has the same shape now, on the same limb: it only got longer.
    for (const b of then.branches) {
      if (!b.segments.length) continue; // no entries yet then
      const now = geom(full, b.id);
      assert.equal(now.side, b.side);
      const o0 = first(b);
      const o1 = first(now);
      b.segments.forEach((s, k) => s.points.forEach((p, j) => assert.deepEqual(rel(p, o0), rel(now.segments[k].points[j], o1))));
    }
    for (const l of then.limbs) {
      const now = full.limbs.find((x) => x.id === l.id)!;
      l.spine.slice(0, -1).forEach((p, j) => assert.deepEqual(rel(p, l.spine[0]), rel(now.spine[j], now.spine[0])));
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

test('the tree gets taller with every path and every entry', () => {
  const h = (n: number, extraEntry = false) => {
    const db = grown(n);
    const segs = extraEntry ? [...db.entries, { ...db.entries[0], id: 'extra', createdAt: '2030-01-01T00:00:00Z' }] : db.entries;
    return -layoutTree({ limbs: db.limbs, branches: db.branches, segments: segs }, ART).treeBounds.minY;
  };
  for (const n of [3, 12, 30, 90]) {
    assert.ok(h(n, true) > h(n), `taller per entry at ${n}`);
    assert.ok(h(n + 1) > h(n), `taller per path at ${n}`);
  }
});

test('the trunk splits about a third of the way up, at every size', () => {
  for (const seed of [3, 11, 29])
    for (const n of [5, 12, 30, 80, 140]) {
      const t = treeOf(n, seed);
      const r = t.trunk.height / -t.treeBounds.minY;
      assert.ok(r > 0.28 && r < 0.42, `fork at ${r.toFixed(2)} of the height (${n} paths, seed ${seed})`);
    }
});

test('the trunk thickens with each branch, is mature at 30, and never stops', () => {
  let prev = 0;
  for (let n = 0; n <= 500; n++) {
    const w = trunkWidth(n);
    assert.ok(w > prev, `width grows at ${n}`);
    prev = w;
  }
  assert.equal(trunkWidth(30), GROWTH.trunk.matureWidth);
  assert.ok(trunkWidth(60) > GROWTH.trunk.matureWidth * 1.4);
});

test('a full head of leaves at 30, and it keeps filling in', () => {
  let prev = 0;
  for (const n of [3, 10, 20, 30]) {
    const c = treeOf(n).leaves.length;
    assert.ok(c > prev, `more leaves at ${n}`);
    prev = c;
  }
  assert.ok(treeOf(30).leaves.length >= 400, `leafy at 30 (${treeOf(30).leaves.length})`);
});

test('after 30 the tree keeps getting taller and wider', () => {
  let prev = treeOf(30);
  for (const n of [45, 60, 90, 150, 250]) {
    const t = treeOf(n);
    const w = (l: TreeLayout) => l.treeBounds.maxX - l.treeBounds.minX;
    const h = (l: TreeLayout) => l.treeBounds.maxY - l.treeBounds.minY;
    assert.ok(h(t) > h(prev), `taller at ${n}`);
    assert.ok(w(t) > w(prev), `wider at ${n}`);
    assert.ok(t.trunk.baseWidth > prev.trunk.baseWidth, `thicker at ${n}`);
    prev = t;
  }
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

test('branch attach points keep at least 1.5 leaf clumps apart; the tree grows to make room', () => {
  const gap = GROWTH.foliage.clumpSize * GROWTH.foliage.attachGap;
  const db = grown(120);
  const t = layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
  const starts = (ids: string[]) => ids.map((id) => first(geom(t, id)));
  for (const lg of t.limbs) {
    // Along each limb: its paths, and on a main limb the side limbs that grow from it too.
    const pts = starts(db.branches.filter((b) => b.limbId === lg.id && !b.parentBranchId).map((b) => b.id));
    if (lg.main)
      for (const sl of t.limbs) if (!sl.main && distToPolyline(lg.spine, sl.spine[0]) < 1e-6) pts.push(sl.spine[0]);
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= gap * 0.9, 'gap on limb');
  }
  // Every side limb grows from a main limb.
  for (const sl of t.limbs.filter((l) => !l.main))
    assert.ok(t.limbs.some((m) => m.main && distToPolyline(m.spine, sl.spine[0]) < 1e-6), 'side limb on a main limb');
  // Crowding a limb lengthens it rather than squeezing paths in.
  const ls = [limb(0)];
  const many = Array.from({ length: 8 }, (_, i) => branch(i, { limbId: 'l0', attachT: 0.5 }));
  const l = lay(many, many.map((_, i) => seg(i, 0)), ls);
  const d = many.map((b) => first(geom(l, b.id)));
  for (let i = 1; i < d.length; i++) assert.ok(Math.hypot(d[i].x - d[i - 1].x, d[i].y - d[i - 1].y) >= gap * 0.9);
  assert.ok(l.limbs[0].length >= GROWTH.limb.mainBaseLength + 8 * GROWTH.limb.mainLengthPerOwn);
});

test('the trunk splits into 2-4 main limbs angled outward: no straight trunk to the top, no stub', () => {
  for (const n of [5, 30, 80, 140]) {
    const t = treeOf(n);
    const ts = t.trunk.spine.map((p) => p.t);
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i] <= ts[i - 1] + 1e-9, 'never thickens going up');
    const top = last(t.trunk.spine);
    const mains = t.limbs.filter((l) => l.main);
    assert.ok(mains.length >= 2 && mains.length <= 4, `${mains.length} main limbs`);
    if (n >= 30) assert.ok(mains.length >= 3);
    assert.ok(mains.some((l) => l.side < 0) && mains.some((l) => l.side > 0), 'both ways');
    // The lead main limb carries on from the trunk's top, as thick as the trunk there (no ledge)...
    const lead = mains.find((l) => l.id === t.trunk.lead)!;
    assert.deepEqual(xy(lead.spine[0]), xy(top));
    assert.ok(Math.abs(lead.spine[0].t - top.t) < 1e-6);
    // ...the others come out from inside the trunk just below the fork...
    for (const m of mains.filter((l) => l !== lead)) {
      assert.ok(m.spine[0].y > top.y && m.spine[0].y < top.y + 60);
      assert.ok(Math.abs(m.spine[0].x - top.x) < top.t / 2);
    }
    for (const m of mains) {
      // ...every main limb tapers to a fine tip, angled outward, well above the fork.
      for (let j = 1; j < m.spine.length; j++) assert.ok(m.spine[j].t <= m.spine[j - 1].t + 1e-9);
      const end = last(m.spine);
      assert.ok(end.t <= GROWTH.limb.mainTipThickness + GROWTH.limb.tipRoom, 'fine at the end');
      assert.ok(Math.sign(end.x - top.x) === m.side, 'outward');
      assert.ok(end.y < top.y - 100, 'above the fork');
      assert.ok(m.tip);
    }
  }
});

test('a mature tree spreads wide like an oak, with a thick trunk that keeps thickening', () => {
  for (const seed of [3, 11, 29]) {
    const t = treeOf(120, seed);
    const w = t.treeBounds.maxX - t.treeBounds.minX;
    const h = t.treeBounds.maxY - t.treeBounds.minY;
    assert.ok(w / h > 0.75, `crown width/height ${(w / h).toFixed(2)}`);
  }
  const widths = [30, 80, 140].map((n) => treeOf(n).trunk.baseWidth);
  assert.ok(widths[0] < widths[1] && widths[1] < widths[2]);
  // Fixed world sizes: leaves, grass and roots are the same size whatever the tree's size.
  const small = treeOf(5);
  const big = treeOf(140);
  const range = (xs: number[]) => [Math.min(...xs), Math.max(...xs)];
  assert.ok(range(big.leaves.map((l) => l.size))[1] <= GROWTH.foliage.leafSizeMax + 1e-9);
  assert.deepEqual(range(small.grass.map((g) => g.size)).map((v) => v <= GROWTH.ground.tuftSizeMax), [true, true]);
  assert.deepEqual(range(big.grass.map((g) => g.size)).map((v) => v <= GROWTH.ground.tuftSizeMax), [true, true]);
  assert.ok(big.grass.length > small.grass.length, 'more grass, not bigger grass');
  for (const r of big.trunk.roots) assert.ok(r.points[0].t <= GROWTH.trunk.rootMaxThickness && arc(r.points) <= GROWTH.trunk.rootLengthMax + 1);
});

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
  const rel = (l: TreeLayout) => l.leaves.map((s) => `${s.angle.toFixed(6)},${s.variant}`);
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
    for (const leaf of l.leaves) counts.set(leaf.variant, (counts.get(leaf.variant) ?? 0) + 1);
    assert.ok(counts.size <= 2, `a path uses at most two leaf drawings (got ${[...counts.keys()]})`);
    const [main, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
    assert.ok(n >= l.leaves.length * 0.6, 'the main drawing carries most of the path');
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
