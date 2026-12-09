/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeDb } from '../../tests/e2e/fixture';
import { labelAt, placeLabels, woodDots, type PlacedLabel } from './labels';
import { layoutTree } from './layout';

const ART = { segmentVariants: 6, leafVariants: 3, trunkStages: 5, clusterVariants: 3, grassVariants: 3 };
const FS = 16;
const view = { w: 390, h: 800, top: 96, bottom: 110 };
const measure = (t: string) => t.length * 7.5;

function setup(n: number, s?: number) {
  const db = makeDb(n);
  const layout = layoutTree({ limbs: db.limbs, branches: db.branches, segments: db.entries }, ART);
  const tb = layout.treeBounds;
  const scale = s ?? Math.min(360 / (tb.maxX - tb.minX), 580 / (tb.maxY - tb.minY));
  const cam = { s: scale, tx: 195 - ((tb.minX + tb.maxX) / 2) * scale, ty: 110 - tb.minY * scale };
  return { layout, dots: woodDots(layout), cam };
}

const rect = (l: PlacedLabel, cam: { tx: number; ty: number; s: number }) => {
  const x = l.ax * cam.s + cam.tx + l.dx;
  const y = l.ay * cam.s + cam.ty + l.dy;
  return { x0: x, x1: x + l.w, y0: y - FS * 0.8, y1: y + FS * 0.25 };
};

for (const n of [5, 30, 80]) {
  test(`labels at ${n} paths: on screen, never overlapping, never on wood`, () => {
    const { layout, dots, cam } = setup(n);
    const labels = placeLabels({ layout, dots, cam, view, measure, fontSize: FS });
    assert.ok(labels.length > 0, 'some names show');
    const rs = labels.map((l) => rect(l, cam));
    for (const r of rs) {
      assert.ok(r.x0 >= 0 && r.x1 <= view.w && r.y0 >= view.top && r.y1 <= view.h - view.bottom, 'fully on screen');
      for (const d of dots) {
        const x = d.x * cam.s + cam.tx;
        const y = d.y * cam.s + cam.ty;
        const cx = Math.max(r.x0, Math.min(x, r.x1));
        const cy = Math.max(r.y0, Math.min(y, r.y1));
        assert.ok(Math.hypot(x - cx, y - cy) >= d.r * cam.s, 'not on a branch');
      }
    }
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
        assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, 'no overlap');
      }
    // Each label is near its own branch tip.
    for (const l of labels) {
      const br = layout.branches.find((b) => b.id === l.id)!;
      assert.equal(l.ax, br.label.x);
      assert.ok(Math.abs(l.dx) < l.w + 20 && Math.abs(l.dy) < FS * 2 + 4);
    }
  });
}

test('a hidden name shows when its branch is tapped (others make way)', () => {
  const { layout, dots, cam } = setup(80);
  const shown = placeLabels({ layout, dots, cam, view, measure, fontSize: FS });
  const hidden = layout.branches.find((b) => !shown.some((l) => l.id === b.id));
  assert.ok(hidden, 'at 80 paths some names are hidden at the overview zoom');
  const again = placeLabels({ layout, dots, cam, view, measure, fontSize: FS, selected: hidden.id });
  const sel = again.find((l) => l.id === hidden.id);
  assert.ok(sel, 'the tapped branch shows its name');
  const r = rect(sel, cam);
  assert.ok(r.x0 >= 0 && r.x1 <= view.w && r.y0 >= view.top && r.y1 <= view.h - view.bottom);
  // And it can be tapped to open.
  assert.equal(labelAt(again, cam, FS, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2), hidden.id);
});

test("the newest growth's name shows on screen even inside a dense crown (over wood if it must)", () => {
  const { layout, dots } = setup(600, 0.45);
  let newest = layout.branches[0];
  for (const b of layout.branches) if (b.grownAt > newest.grownAt) newest = b;
  // The tip in the middle of the screen, as the opening view puts it.
  const cam = { s: 0.45, tx: 195 - newest.end.x * 0.45, ty: 330 - newest.end.y * 0.45 };
  const forced = placeLabels({ layout, dots, cam, view, measure, fontSize: FS, max: 10, force: [newest.id] });
  const l = forced.find((x) => x.id === newest.id);
  assert.ok(l, 'its name shows');
  const r = rect(l, cam);
  assert.ok(r.x0 >= 0 && r.x1 <= view.w && r.y0 >= view.top && r.y1 <= view.h - view.bottom, 'fully on screen');
  const rs = forced.map((x) => rect(x, cam));
  for (let i = 0; i < rs.length; i++)
    for (let j = i + 1; j < rs.length; j++)
      assert.ok(rs[i].x1 <= rs[j].x0 || rs[j].x1 <= rs[i].x0 || rs[i].y1 <= rs[j].y0 || rs[j].y1 <= rs[i].y0, 'no overlap');
});
