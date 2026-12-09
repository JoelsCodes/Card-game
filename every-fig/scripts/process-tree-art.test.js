// Checks the background removal in process-tree-art.js on small made-up images.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { removePaper, trimBox } = require('./process-tree-art');

/** w×h RGB image filled with `bg`, with `paint(x, y)` returning a colour or null. */
function image(w, h, bg, paint) {
  const px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x, y) ?? bg;
      px.set(c, (y * w + x) * 3);
    }
  return px;
}
const at = (rgba, w, x, y) => [...rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
const over = ([r, g, b, a], bg) => [r, g, b].map((c, k) => Math.round((c * a + bg[k] * (255 - a)) / 255));

test('white becomes transparent and a pale wash stays a see-through wash, with no white halo', () => {
  const W = [255, 255, 255];
  const wash = [200, 230, 180];
  const px = image(20, 20, W, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? wash : null));
  const out = removePaper(px, 20, 20, false);
  assert.equal(at(out, 20, 0, 0)[3], 0, 'paper is transparent');
  const p = at(out, 20, 10, 10);
  assert.ok(p[3] > 0 && p[3] < 255, 'the wash is see-through');
  // Over white it looks exactly as drawn; over a dark background it is not whitened.
  assert.deepEqual(over(p, W).map((c, k) => Math.abs(c - wash[k]) <= 1), [true, true, true]);
  const onDark = over(p, [40, 60, 90]);
  assert.ok(onDark.every((c, k) => c < wash[k]), 'no white mixed in: darker over a dark background');
});

test('slightly off-white scanner paper is treated as the paper', () => {
  const P = [246, 243, 236];
  const px = image(20, 20, P, (x, y) => (x === 10 && y === 10 ? [40, 30, 20] : null));
  const out = removePaper(px, 20, 20, false);
  assert.equal(at(out, 20, 2, 2)[3], 0);
  assert.ok(at(out, 20, 10, 10)[3] > 200, 'ink stays nearly solid');
});

test('wood is solid inside its ink outline, soft outside it', () => {
  // A bark band with an ink line above and below, and a pale highlight inside.
  const px = image(40, 30, [255, 255, 255], (x, y) => {
    if (y === 8 || y === 21) return [40, 30, 20]; // outline
    if (y > 8 && y < 21) return x === 20 && y === 15 ? [250, 248, 245] : [140, 105, 75]; // bark + highlight
    if (y === 7 || y === 22) return [235, 225, 215]; // soft wash outside the line
    return null;
  });
  const out = removePaper(px, 40, 30, true);
  assert.equal(at(out, 40, 20, 15)[3], 255, 'a pale highlight inside the outline is solid');
  assert.equal(at(out, 40, 5, 12)[3], 255, 'bark is solid');
  const soft = at(out, 40, 5, 7);
  assert.ok(soft[3] > 0 && soft[3] < 128, 'the wash outside the line stays soft');
  assert.equal(at(out, 40, 5, 2)[3], 0, 'paper is transparent');
  assert.deepEqual(trimBox(out, 40, 30), { left: 0, top: 7, width: 40, height: 16 });
});

test('art with its own transparency keeps it; wood is still filled inside its outline', () => {
  const { keepAlpha, hasOwnAlpha } = require('./process-tree-art.js');
  // 5x5: clear border, an ink ring (alpha 255) around a half-transparent centre.
  const w = 5, h = 5, px = Buffer.alloc(w * h * 4);
  for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) px.set([200, 180, 40, x === 2 && y === 2 ? 60 : 255], (y * w + x) * 4);
  assert.ok(hasOwnAlpha(px, w, h));
  const leaf = keepAlpha(px, w, h, false);
  assert.deepEqual([...leaf.subarray(48, 52)], [200, 180, 40, 60], 'colours and alpha are kept as drawn');
  assert.equal(keepAlpha(px, w, h, true)[51], 255, 'enclosed wood becomes solid');
  assert.equal(keepAlpha(px, w, h, true)[3], 0, 'outside stays clear');
  assert.ok(!hasOwnAlpha(Buffer.alloc(16, 255), 2, 2), 'an opaque image has no own transparency');
});
