/**
 * Where path names go on screen. Pure, so it can be unit tested.
 *
 * Rules: a label sits at its branch's tip, is fully on screen, never overlaps another label and
 * never sits on top of any wood (branches, trunk). Where labels would collide, the most recently
 * grown paths win (then the busiest), and at most `max` show at once; the rest stay hidden until
 * their branch is tapped. The selected (tapped) branch's label is always shown.
 * Labels are a fixed size on screen, so the result is in screen units relative to each tip.
 */
import type { TreeLayout } from './layout';

export interface WoodDot {
  x: number;
  y: number;
  r: number;
}

/** Wood as world-space dots (center line points with half their thickness), sampled once per layout. */
export function woodDots(layout: TreeLayout): WoodDot[] {
  const dots: WoodDot[] = [];
  const add = (pts: { x: number; y: number; t: number }[]) => {
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      dots.push({ x: p.x, y: p.y, r: p.t / 2 });
      // Fill long gaps so thin, long pieces are covered too.
      const q = pts[j + 1];
      if (q) {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        const n = Math.floor(d / Math.max(6, p.t));
        for (let k = 1; k < n; k++) dots.push({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n, r: p.t / 2 });
      }
    }
  };
  for (const br of layout.branches) {
    for (const s of br.segments) add(s.points);
    if (br.tip) add(br.tip.points);
  }
  for (const l of layout.limbs) {
    add(l.spine);
    if (l.tip) add(l.tip.points);
  }
  add(layout.trunk.spine);
  return dots;
}

export interface Camera {
  tx: number;
  ty: number;
  s: number;
}

export interface Viewport {
  w: number;
  h: number;
  /** Labels stay below this (header) and above h - bottom (buttons). */
  top: number;
  bottom: number;
}

export interface PlacedLabel {
  id: string;
  text: string;
  /** World anchor: the branch tip. */
  ax: number;
  ay: number;
  /** Text baseline-left, in screen points from the anchor. */
  dx: number;
  dy: number;
  w: number;
}

export interface LabelInput {
  layout: TreeLayout;
  dots: WoodDot[];
  cam: Camera;
  view: Viewport;
  /** Text width in screen points. */
  measure: (text: string) => number;
  fontSize: number;
  /** The tapped branch: always shown. */
  selected?: string | null;
  /** Ids in priority order after the selected one. Others follow by latest growth, then size. */
  prefer?: string[];
  /** Show at most this many labels (the selected one always shows). */
  max?: number;
  /** Spread: at most `crowdMax` labels within `crowdRadius` screen points of each other (selected one excepted). */
  crowdRadius?: number;
  crowdMax?: number;
  pad?: number;
  /** Labels stay at least this far inside the left and right screen edges (default: pad). */
  edge?: number;
}

export const labelText = (title: string) => (title.length > 30 ? title.slice(0, 29).trimEnd() + '…' : title);

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function placeLabels(inp: LabelInput): PlacedLabel[] {
  const { layout, cam, view, fontSize: fs } = inp;
  const pad = inp.pad ?? 4;
  const edge = inp.edge ?? pad;
  const CELL = 48;
  // Wood dots on screen, in a grid for quick lookups.
  const grid = new Map<string, WoodDot[]>();
  for (const d of inp.dots) {
    const x = d.x * cam.s + cam.tx;
    const y = d.y * cam.s + cam.ty;
    const r = d.r * cam.s;
    if (x + r < -CELL || y + r < -CELL || x - r > view.w + CELL || y - r > view.h + CELL) continue;
    const dot = { x, y, r };
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++)
      for (let gy = Math.floor((y - r) / CELL); gy <= Math.floor((y + r) / CELL); gy++) {
        const k = `${gx},${gy}`;
        const list = grid.get(k);
        if (list) list.push(dot);
        else grid.set(k, [dot]);
      }
  }
  const onWood = (b: Rect) => {
    for (let gx = Math.floor((b.x0 - pad) / CELL); gx <= Math.floor((b.x1 + pad) / CELL); gx++)
      for (let gy = Math.floor((b.y0 - pad) / CELL); gy <= Math.floor((b.y1 + pad) / CELL); gy++)
        for (const d of grid.get(`${gx},${gy}`) ?? []) {
          const cx = Math.max(b.x0, Math.min(d.x, b.x1));
          const cy = Math.max(b.y0, Math.min(d.y, b.y1));
          if (Math.hypot(d.x - cx, d.y - cy) < d.r + pad) return true;
        }
    return false;
  };
  const onScreen = (b: Rect) => b.x0 >= edge && b.x1 <= view.w - edge && b.y0 >= view.top && b.y1 <= view.h - view.bottom;
  const placed: Rect[] = [];
  // Two names closer than this (the paper outline counts) never both show: the more recent wins.
  const gapL = pad + 6;
  const hitsLabel = (b: Rect) => placed.some((p) => b.x0 < p.x1 + gapL && b.x1 > p.x0 - gapL && b.y0 < p.y1 + gapL && b.y1 > p.y0 - gapL);

  const byId = new Map(layout.branches.map((b) => [b.id, b]));
  const size = (id: string) => byId.get(id)!.segments.length;
  const grown = (id: string) => byId.get(id)!.grownAt;
  const prefer = (inp.prefer ?? []).filter((id) => byId.has(id));
  const rest = layout.branches
    .map((b) => b.id)
    .filter((id) => id !== inp.selected && !prefer.includes(id))
    .sort((a, b) => (grown(a) > grown(b) ? -1 : grown(a) < grown(b) ? 1 : 0) || size(b) - size(a) || (a < b ? -1 : 1));
  const order = [...(inp.selected && byId.has(inp.selected) ? [inp.selected] : []), ...prefer.filter((id) => id !== inp.selected), ...rest];

  const out: PlacedLabel[] = [];
  const max = inp.max ?? Infinity;
  for (const id of order) {
    if (out.length >= max && id !== inp.selected) break;
    const br = byId.get(id)!;
    const text = labelText(br.title);
    const w = inp.measure(text);
    const ax = br.label.x * cam.s + cam.tx;
    const ay = br.label.y * cam.s + cam.ty;
    const out1 = br.side > 0 ? 10 : -10 - w; // beside the tip, reading away from the trunk
    const candidates: [number, number][] = [
      [out1, fs * 0.3],
      [out1, -10],
      [out1, fs + 8],
      [-w / 2, -14],
      [-w / 2, fs + 12],
      // Near the screen edge: on the trunk side of the tip, so the name stays fully on screen.
      [br.side > 0 ? -10 - w : 10, -10],
      [br.side > 0 ? -10 - w : 10, fs + 8],
    ];
    const rectOf = ([dx, dy]: [number, number]): Rect => ({
      x0: ax + dx,
      x1: ax + dx + w,
      y0: ay + dy - fs * 0.8,
      y1: ay + dy + fs * 0.25,
    });
    let pick = candidates.find((c) => {
      const b = rectOf(c);
      return onScreen(b) && !hitsLabel(b) && !onWood(b);
    });
    if (!pick && id === inp.selected) {
      // The tapped branch always shows its name: nearest spot on screen, wood or not.
      pick = candidates.find((c) => onScreen(rectOf(c)));
      if (!pick) {
        const b = rectOf(candidates[0]);
        const sx = Math.min(Math.max(b.x0, edge), view.w - edge - w) - b.x0;
        const sy = Math.min(Math.max(b.y0, view.top), view.h - view.bottom - (b.y1 - b.y0)) - b.y0;
        pick = [candidates[0][0] + sx, candidates[0][1] + sy];
      }
    }
    if (!pick) continue;
    if (id !== inp.selected) {
      const r = rectOf(pick);
      const cx = (r.x0 + r.x1) / 2;
      const cy = (r.y0 + r.y1) / 2;
      const R = inp.crowdRadius ?? 0;
      const max = (inp.crowdMax ?? Infinity) - 1; // other names allowed near any one name
      const ctr = (q: Rect) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2];
      const dist = (a: Rect, b: Rect) => Math.hypot(ctr(a)[0] - ctr(b)[0], ctr(a)[1] - ctr(b)[1]);
      const near = placed.filter((q) => dist(q, r) < R);
      // Neither this name nor any name it would join may end up with too many neighbours.
      if (near.length > max || near.some((q) => placed.filter((o) => o !== q && dist(o, q) < R).length + 1 > max)) continue; // shows when tapped
    }
    placed.push(rectOf(pick));
    out.push({ id, text, ax: br.label.x, ay: br.label.y, dx: pick[0], dy: pick[1], w });
  }
  return out;
}

/** Which placed label (if any) is at screen point (x, y). */
export function labelAt(labels: PlacedLabel[], cam: Camera, fs: number, x: number, y: number, slop = 6): string | null {
  for (const l of labels) {
    const lx = l.ax * cam.s + cam.tx + l.dx;
    const ly = l.ay * cam.s + cam.ty + l.dy;
    if (x >= lx - slop && x <= lx + l.w + slop && y >= ly - fs * 0.8 - slop && y <= ly + fs * 0.25 + slop) return l.id;
  }
  return null;
}
