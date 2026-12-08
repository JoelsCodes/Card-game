/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDb } from '../../tests/e2e/fixture';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { figCount, hitTestBranch, layoutTree, trunkWidth, type BranchGeom, type SpinePoint, type TreeLayout } from './layout';
import { limbInterval, planPlacement } from './placement';

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5, clusterVariants: 3 };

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
  for (const id of ['b0', 'b1']) assert.ok(distToPolyline(lg.spine, first(geom(l, id))) < 1e-6, `${id} on the limb`);
  // The point is attachT of the limb's length when the path was made (base length for the first).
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
  assert.ok(Math.abs(along(first(geom(l, 'b0'))) - 0.6 * L.baseLength) < 1e-6);
  // b1 came after b0: the limb had one path on it and the tree one more path.
  assert.ok(Math.abs(along(first(geom(l, 'b1'))) - 1 * (L.baseLength + L.lengthPerPath + L.lengthPerTreePath)) < 1e-6);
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
  assert.ok(three.length > one.length);
  assert.ok(three.length - one.length <= 2 * (GROWTH.limb.lengthPerPath + GROWTH.limb.lengthPerTreePath) + 1e-9, 'only a little');
  assert.ok(three.spine[0].t > one.spine[0].t);
  // Lengthening only adds to the end: the existing part keeps its shape.
  one.spine.slice(0, -1).forEach((p, j) => assert.deepEqual(xy(p), xy(three.spine[j])));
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

test('the trunk grows a new limb every 8-10 paths, on its own', () => {
  const db = grown(120);
  assert.ok(db.limbs.length >= 10 && db.limbs.length <= 15, `${db.limbs.length} limbs for 120 paths`);
  db.limbs.forEach((l, i) => {
    const since = db.branches.filter((b) => b.createdAt < l.createdAt && (i === 0 || b.createdAt > db.limbs[i - 1].createdAt));
    assert.equal(since.length, limbInterval('u', i), `limb ${i} after its interval`);
    assert.ok(limbInterval('u', i) >= 8 && limbInterval('u', i) <= 10);
  });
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
    // Every branch that existed then is in exactly the same place now (it only got longer/thicker).
    for (const b of then.branches) {
      const now = geom(full, b.id);
      b.segments.forEach((s, k) => s.points.forEach((p, j) => assert.deepEqual(xy(p), xy(now.segments[k].points[j]))));
    }
    for (const l of then.limbs) {
      const now = full.limbs.find((x) => x.id === l.id)!;
      l.spine.slice(0, -1).forEach((p, j) => assert.deepEqual(xy(p), xy(now.spine[j])));
    }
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
    // The top of the tree: the tip of the crown limb the trunk curves into.
    const lead = layoutTree({ limbs: db.limbs, branches: db.branches, segments: segs }, ART).trunk.leader;
    return -last(last(lead).points).y;
  };
  for (const n of [3, 12, 30, 90]) {
    assert.ok(h(n, true) > h(n), `taller per entry at ${n}`);
    assert.ok(h(n + 1) > h(n), `taller per path at ${n}`);
  }
});

test('new limbs grow near the top of the trunk', () => {
  const t = treeOf(90);
  const newest = t.limbs[t.limbs.length - 1].spine[0];
  assert.ok(-newest.y > t.trunk.height * 0.85, 'newest limb high up');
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
  // Along each limb.
  for (const lg of t.limbs) {
    const pts = starts(db.branches.filter((b) => b.limbId === lg.id && !b.parentBranchId).map((b) => b.id));
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= gap * 0.9, 'gap on limb');
  }
  // Along the trunk (limbs and early paths).
  const ys = [...t.limbs.map((l) => l.spine[0].y), ...starts(db.branches.filter((b) => !b.limbId && !b.parentBranchId).map((b) => b.id)).map((p) => p.y)].sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= gap / 2 - 1e-6, 'gap on trunk (opposite sides need half)');
  // Crowding a limb lengthens it rather than squeezing paths in.
  const ls = [limb(0)];
  const many = Array.from({ length: 8 }, (_, i) => branch(i, { limbId: 'l0', attachT: 0.5 }));
  const l = lay(many, many.map((_, i) => seg(i, 0)), ls);
  const d = many.map((b) => first(geom(l, b.id)));
  for (let i = 1; i < d.length; i++) assert.ok(Math.hypot(d[i].x - d[i - 1].x, d[i].y - d[i - 1].y) >= gap * 0.9);
  assert.ok(l.limbs[0].length > GROWTH.limb.baseLength + 7 * GROWTH.limb.lengthPerPath);
});

test('the trunk tapers into its limbs and curves into a crown limb with a fine tip: no stub', () => {
  for (const n of [5, 30, 80]) {
    const t = treeOf(n);
    const ts = t.trunk.spine.map((p) => p.t);
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i] <= ts[i - 1] + 1e-9, 'never thickens going up');
    const top = last(t.trunk.spine);
    // The crown limb starts just inside the trunk's top (hiding its end), as thick as the
    // trunk is there (no ledge)...
    const lead = t.trunk.leader;
    assert.ok(lead.length >= 2);
    const st = lead[0].points[0];
    assert.ok(st.y > top.y && st.y <= top.y + top.t * 1.6 + 1e-6, 'starts inside the trunk top');
    assert.ok(Math.abs(st.x - top.x) < top.t);
    assert.ok(st.t >= top.t - 1e-9 && st.t <= ts[0]);
    // ...tapers all the way to a fine tip...
    const pts = lead.slice(0, -1).flatMap((s) => s.points);
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].t <= pts[i - 1].t + 1e-9);
    assert.ok(last(pts).t < top.t * 0.5 && last(pts).t <= GROWTH.limb.tipThickness);
    assert.equal(last(lead).kind, 'tip');
    // ...curving away from straight up (nothing straight shows at the top)...
    const tipH = last(last(lead).points).h;
    assert.ok(Math.abs(tipH + Math.PI / 2) > 0.3, 'bends outward');
    // ...and covered by leaves.
    const end = last(pts);
    assert.ok(t.leaves.filter((l) => Math.hypot(l.x - end.x, l.y - end.y) < 80).length >= 8);
    // It is the highest wood: the trunk ends just above the last limb.
    if (t.limbs.length) {
      const lastLimbY = Math.min(...t.limbs.map((l) => l.spine[0].y));
      assert.ok(top.y < lastLimbY && top.y > lastLimbY - 120);
    }
  }
});

test('the crown is rounded: lower limbs spread, higher limbs reach up', () => {
  const db = grown(120);
  const early = db.limbs.slice(0, 2).map((l) => l.angle);
  const late = db.limbs.slice(-3).map((l) => l.angle);
  assert.ok(Math.max(...early) < Math.min(...late));
  // Not a pole: wide relative to its height.
  const t = treeOf(120);
  const w = t.treeBounds.maxX - t.treeBounds.minX;
  const h = t.treeBounds.maxY - t.treeBounds.minY;
  assert.ok(w / h > 0.7, `crown width/height ${(w / h).toFixed(2)}`);
});
