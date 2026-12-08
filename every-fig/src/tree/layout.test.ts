/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment } from '../types';
import { figCount, hitTestBranch, layoutTree, trunkHeight, trunkWidth } from './layout';

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5 };

function branch(i: number): Branch {
  return {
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

test('each entry adds exactly one segment to its branch', () => {
  const segs = [seg(0, 0), seg(0, 1), seg(0, 2), seg(1, 0)];
  const l = layoutTree([branch(0), branch(1)], segs, ART);
  assert.equal(l.branches[0].segments.length, 3);
  assert.equal(l.branches[1].segments.length, 1);
  // Segments are chained end to start.
  const s = l.branches[0].segments;
  assert.equal(s[1].x0, s[0].x1);
  assert.equal(s[1].y0, s[0].y1);
});

test('segment length follows the stored 85-115% scale', () => {
  const a = { ...seg(0, 0), segmentScale: 0.85 };
  const b = { ...seg(0, 1), segmentScale: 1.15 };
  const l = layoutTree([branch(0)], [a, b], ART);
  const [s0, s1] = l.branches[0].segments;
  assert.ok(Math.abs(s0.length - GROWTH.branch.segmentLength * 0.85) < 1e-9);
  assert.ok(Math.abs(s1.length - GROWTH.branch.segmentLength * 1.15) < 1e-9);
  assert.ok(Math.abs(Math.hypot(s0.x1 - s0.x0, s0.y1 - s0.y0) - s0.length) < 1e-9);
});

test('the tree grows taller with every entry and every branch', () => {
  assert.ok(trunkHeight(3, 11) > trunkHeight(3, 10));
  assert.ok(trunkHeight(12, 10) > trunkHeight(11, 10));
});

test('the trunk thickens with each branch and is mature at ~30', () => {
  let prev = 0;
  for (let n = 0; n <= 30; n++) {
    const w = trunkWidth(n);
    assert.ok(w > prev, `width grows at ${n}`);
    prev = w;
  }
  assert.equal(trunkWidth(30), GROWTH.trunk.matureWidth);
  assert.equal(trunkWidth(60), GROWTH.trunk.matureWidth);
});

test('figs appear at the configured entry count', () => {
  const min = GROWTH.figs.minEntries;
  const list = (n: number) => Array.from({ length: n }, (_, k) => seg(0, k));
  assert.equal(figCount(list(min - 1)), 0);
  assert.equal(figCount(list(min)), 1);
  const l = layoutTree([branch(0)], list(min), ART);
  assert.equal(l.branches[0].bearsFigs, true);
  assert.equal(l.branches[0].figs.length, 1);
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
  assert.deepEqual(
    c.branches.slice(0, 3).map((x) => x.side),
    a.branches.map((x) => x.side),
  );
});

test('tapping a branch finds it; tapping empty paper finds nothing', () => {
  const l = layoutTree([branch(0), branch(1)], [seg(0, 0), seg(0, 1), seg(1, 0)], ART);
  const s = l.branches[0].segments[1];
  assert.equal(hitTestBranch(l, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2), 'b0');
  assert.equal(hitTestBranch(l, 5000, 5000), null);
});

test('bounds contain every segment so long branches can be panned to', () => {
  const segs = Array.from({ length: 40 }, (_, k) => seg(0, k));
  const l = layoutTree([branch(0)], segs, ART);
  for (const s of l.branches[0].segments) {
    assert.ok(s.x1 >= l.bounds.minX && s.x1 <= l.bounds.maxX);
    assert.ok(s.y1 >= l.bounds.minY && s.y1 <= l.bounds.maxY);
  }
  assert.ok(l.bounds.maxX - l.bounds.minX > 2000, 'a 40-entry branch runs far off screen');
});
