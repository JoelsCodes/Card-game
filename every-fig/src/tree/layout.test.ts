/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment } from '../types';
import { figCount, hitTestBranch, layoutTree, trunkWidth, type BranchGeom, type TreeLayout } from './layout';

/** A tree with n branches, each with `per` entries. */
function treeOf(n: number, per = 4) {
  const bs = Array.from({ length: n }, (_, i) => branch(i));
  const ss = bs.flatMap((_, i) => Array.from({ length: per }, (_, k) => seg(i, k)));
  return layoutTree(bs, ss, ART);
}

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5, washVariants: 3 };

function branch(i: number, parent: number | null = null, forkEntry: string | null = null): Branch {
  return {
    parentBranchId: parent === null ? null : `b${parent}`,
    forkEntryId: forkEntry,
    id: `b${i}`,
    userId: 'u',
    title: `Path ${i}`,
    origin: 'path',
    layoutSeed: 1000 + i,
    visibility: 'private',
    entryCount: 0,
    lastGrownAt: '2026-01-01T00:00:00Z',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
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

const geom = (l: TreeLayout, id: string): BranchGeom => {
  const g = l.branches.find((b) => b.id === id);
  assert.ok(g, `branch ${id} laid out`);
  return g;
};
const first = (g: BranchGeom) => g.segments[0].points[0];
const last = <T,>(a: T[]): T => a[a.length - 1];
const arc = (pts: { x: number; y: number }[]) =>
  pts.slice(1).reduce((acc, p, i) => acc + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

test('each entry adds exactly one curved segment to its branch, chained end to start', () => {
  const segs = [seg(0, 0), seg(0, 1), seg(0, 2), seg(1, 0)];
  const l = layoutTree([branch(0), branch(1)], segs, ART);
  const s = geom(l, 'b0').segments;
  assert.equal(s.length, 3);
  assert.equal(geom(l, 'b1').segments.length, 1);
  assert.deepEqual(s.map((x) => x.entryId), ['e0-0', 'e0-1', 'e0-2']);
  assert.deepEqual(first({ segments: [s[1]] } as BranchGeom), last(s[0].points));
});

test('segment length follows the stored 85-115% scale', () => {
  const a = { ...seg(0, 0), segmentScale: 0.85 };
  const b = { ...seg(0, 1), segmentScale: 1.15 };
  const [s0, s1] = geom(layoutTree([branch(0)], [a, b], ART), 'b0').segments;
  // Chords of gentle curves: a hair shorter than the arc, never longer.
  assert.ok(Math.abs(arc(s0.points) - GROWTH.branch.segmentLength * 0.85) < 1e-6);
  assert.ok(Math.abs(arc(s1.points) - GROWTH.branch.segmentLength * 1.15) < 1e-6);
});

test('branches always grow from the tree: the trunk, or the path they forked from', () => {
  const l = layoutTree(
    [branch(0), branch(1), branch(2, 0, 'e0-1')],
    [seg(0, 0), seg(0, 1), seg(0, 2), seg(1, 0), seg(2, 0)],
    ART,
  );
  // A fork starts exactly where its fork entry's segment ends on the parent.
  const parent = geom(l, 'b0');
  assert.deepEqual(
    { x: first(geom(l, 'b2')).x, y: first(geom(l, 'b2')).y },
    { x: last(parent.segments[1].points).x, y: last(parent.segments[1].points).y },
  );
  assert.equal(geom(l, 'b2').parentId, 'b0');
  assert.equal(geom(l, 'b2').depth, 1);
  // Trunk branches start inside the trunk, below its top.
  for (const id of ['b0', 'b1']) {
    const p = first(geom(l, id));
    assert.ok(Math.abs(p.x) < l.trunk.baseWidth, `${id} starts at the trunk`);
    assert.ok(p.y < 0 && p.y > -l.trunk.height, `${id} starts below the trunk top`);
  }
  // A fork is no thicker than the parent where it leaves.
  assert.ok(first(geom(l, 'b2')).t <= last(parent.segments[1].points).t + 1e-9);
});

test('a fork without a fork entry branches off where the parent was when it began', () => {
  const b2 = { ...branch(2, 0), createdAt: '2026-01-01T01:01:30.000Z' }; // after e0-1, before e0-2
  const l = layoutTree([branch(0), b2], [seg(0, 0), seg(0, 1), seg(0, 2), seg(2, 0)], ART);
  const p = last(geom(l, 'b0').segments[1].points);
  assert.deepEqual({ x: first(geom(l, 'b2')).x, y: first(geom(l, 'b2')).y }, { x: p.x, y: p.y });
});

test('a fork whose parent is missing or newer grows from the trunk', () => {
  const l = layoutTree([branch(0, 9), branch(1, 2), branch(2)], [seg(0, 0), seg(1, 0), seg(2, 0)], ART);
  assert.equal(geom(l, 'b0').depth, 0);
  assert.equal(geom(l, 'b1').depth, 0);
});

test('the tree gets taller with every entry and every branch from the trunk', () => {
  const h = (bs: Branch[], ss: EntrySegment[]) => layoutTree(bs, ss, ART).trunk.height;
  const base = [seg(0, 0), seg(1, 0), seg(2, 0)];
  const three = [branch(0), branch(1), branch(2)];
  assert.ok(h(three, [...base, seg(0, 1)]) > h(three, base), 'taller per entry');
  assert.ok(h([...three, branch(3)], [...base, seg(3, 0)]) > h(three, [...base, seg(3, 0)].slice(0, 3)), 'taller per branch');
  // Every new trunk branch finds room below the top: the trunk stretches to hold it.
  for (const n of [5, 30, 120]) {
    const l = treeOf(n);
    const ys = l.branches.filter((b) => b.depth === 0).map((b) => first(b).y);
    assert.ok(Math.min(...ys) > -l.trunk.height, `room at ${n}`);
  }
});

test('older branches keep their place on the trunk when new ones grow', () => {
  const a = treeOf(10);
  const b = treeOf(11);
  // The bare lower trunk stretches as the tree grows (the crown lifts), but the spacing
  // between earlier branches never changes and none of them moves down.
  const y = (l: TreeLayout, i: number) => first(geom(l, `b${i}`)).y;
  for (let i = 1; i < 10; i++) assert.ok(Math.abs(y(b, i) - y(b, i - 1) - (y(a, i) - y(a, i - 1))) < 1e-6);
  for (let i = 0; i < 10; i++) assert.ok(y(b, i) <= y(a, i) + 1e-6);
});

test('wood tapers: thickness never grows toward the tip', () => {
  const l = treeOf(12, 8);
  for (const br of l.branches) {
    const ts = br.segments.flatMap((s) => s.points.map((p) => p.t));
    for (let k = 1; k < ts.length; k++) assert.ok(ts[k] <= ts[k - 1] + 1e-9, `${br.id} tapers`);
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
  assert.ok(treeOf(30).maturity === 1);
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

test('figs appear at the configured entry count', () => {
  const min = GROWTH.figs.minEntries;
  const list = (n: number) => Array.from({ length: n }, (_, k) => seg(0, k));
  assert.equal(figCount(list(min - 1)), 0);
  assert.equal(figCount(list(min)), 1);
  const l = layoutTree([branch(0)], list(min), ART);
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
  const a = layoutTree([branch(0)], old, ART);
  const b = layoutTree([{ ...branch(0), lastGrownAt: '2010-01-01T00:00:00Z' }], old, ART);
  assert.deepEqual(a, b);
});

test('layout is deterministic and earlier branches keep their side', () => {
  const segs = [seg(0, 0), seg(1, 0), seg(2, 0)];
  const a = layoutTree([branch(0), branch(1), branch(2)], segs, ART);
  const b = layoutTree([branch(2), branch(0), branch(1)], [...segs].reverse(), ART);
  assert.deepEqual(a, b);
  const c = layoutTree([branch(0), branch(1), branch(2), branch(3)], [...segs, seg(3, 0)], ART);
  for (const id of ['b0', 'b1', 'b2']) assert.equal(geom(c, id).side, geom(a, id).side);
});

test('tapping a branch finds it; tapping empty paper finds nothing', () => {
  const l = layoutTree([branch(0), branch(1)], [seg(0, 0), seg(0, 1), seg(1, 0)], ART);
  const p = geom(l, 'b0').segments[1].points[3];
  assert.equal(hitTestBranch(l, p.x, p.y), 'b0');
  assert.equal(hitTestBranch(l, 5000, 5000), null);
});

test('bounds contain every segment so long branches can be panned to', () => {
  const segs = Array.from({ length: 40 }, (_, k) => seg(0, k));
  const l = layoutTree([branch(0)], segs, ART);
  for (const s of geom(l, 'b0').segments)
    for (const p of s.points) {
      assert.ok(p.x >= l.bounds.minX && p.x <= l.bounds.maxX);
      assert.ok(p.y >= l.bounds.minY && p.y <= l.bounds.maxY);
    }
  assert.ok(l.bounds.maxX - l.bounds.minX > 1500, 'a 40-entry branch runs far off screen');
});
