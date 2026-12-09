/**
 * The storybook tree, drawn with Skia from the assets in assets/tree.
 * Drawn at one fixed scale: only the tree grows, so growth shows. Drag to follow branches past the
 * screen edge, pinch to zoom, tap a branch to open it, "Whole tree" to see all of it at once.
 *
 * Wood is drawn by bending the straight hand-drawn images along each branch's curve
 * (triangle meshes textured with the image), so every branch can wander and curl.
 * Leaves and figs are batched into one atlas draw per image.
 */
import {
  Atlas,
  BlurMask,
  Canvas,
  BlendMode,
  FilterMode,
  MipmapMode,
  Group,
  Image,
  ImageShader,
  LinearGradient,
  Mask,
  Picture,
  Rect,
  vec,
  Skia,
  TileMode,
  VertexMode,
  Text as SkText,
  useFont,
  Vertices,
  type SkFont,
  type SkImage,
  type SkPicture,
  type SkPoint,
  type SkRSXform,
  type SkRect,
} from '@shopify/react-native-skia';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useCompetingGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import { useAnimatedReaction, useDerivedValue, useSharedValue, withDecay, withTiming, Easing, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { colors, fonts } from '../theme';
import { ART_COUNTS, ART_METRICS, SHOW_CLUSTERS, useTreeImages, type TreeImages } from './art';
import { labelAt, placeLabels, woodDots, type PlacedLabel } from './labels';
import { hashString } from './random';
import { hitTestBranch, layoutTree, type SpinePoint, type SpriteGeom, type Strip, type TreeLayout } from './layout';

interface Props {
  limbs: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
  onBranchPress?: (branchId: string) => void;
  /** When this changes, the view glides to that branch's end (e.g. right after adding to it). */
  focus?: { branchId: string; at: number } | null;
  /** Extra space at the bottom of the screen that UI covers (safe area). */
  bottomInset?: number;
  /** Space at the top that the header covers. */
  topInset?: number;
}

const LABEL_SIZE = 16;
/** In the whole-tree view, the bottom of the tree stays this far above the safe area: clear of the buttons. */
const WHOLE_BOTTOM_ROOM = 66;
/** Room a path's name needs beside its tip (screen points), for the opening view. */
const NAME_ROOM = 130;
/** Path names stay this far inside the left and right screen edges (room for their outline too). */
const LABEL_EDGE = 12;
/**
 * Leaves, figs and grass are drawn much smaller than their images: sample them smoothly, through
 * mipmaps, so they don't sparkle or look speckled when scaled down.
 */
const SMOOTH = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };
const LABEL_FONT = require('@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf');

export function TreeCanvas({ limbs, branches, segments, onBranchPress, focus, bottomInset = 0, topInset = 110 }: Props) {
  const images = useTreeImages();
  const font = useFont(LABEL_FONT, LABEL_SIZE);
  const layout = useMemo(() => layoutTree({ limbs, branches, segments }, ART_COUNTS), [limbs, branches, segments]);
  const dots = useMemo(() => woodDots(layout), [layout]);
  // The branch that grew last: the view opens on it, and its name always shows when it is on screen.
  const newestId = useMemo(() => {
    let n: (typeof layout.branches)[number] | null = null;
    for (const br of layout.branches) if (!n || br.grownAt > n.grownAt) n = br;
    return n?.id ?? null;
  }, [layout]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);
  // Pan limits in world units, read by the gesture worklets.
  const bounds = useSharedValue({ minX: 0, maxX: 0, minY: 0, maxY: 0, w: 0, h: 0 });
  const placed = useSharedValue(false);

  // Labels are laid out on screen whenever the view comes to rest.
  const [labels, setLabels] = useState<PlacedLabel[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [lod, setLod] = useState(0);
  // Which chunks of the tree are drawn: those near the screen, kept current while panning (see CHUNK).
  const [vis, setVis] = useState<Visible | null>(null);
  const updateVis = useCallback(() => {
    if (!size.w) return;
    const v = visibleFor(tx.value, ty.value, scale.value, size.w, size.h, bounds.value);
    setVis((o) => (o && visKey(o) === visKey(v) ? o : v));
  }, [size, tx, ty, scale, bounds]);
  const visSize = size;
  useAnimatedReaction(
    () => {
      if (!visSize.w) return -1;
      const v = visibleFor(tx.value, ty.value, scale.value, visSize.w, visSize.h, bounds.value);
      return ((v.cx0 + 512) * 1024 + (v.cx1 + 512)) * 1024 * 1024 + (v.cy0 + 512) * 1024 + (v.cy1 + 512);
    },
    (k, prev) => {
      if (k !== prev) scheduleOnRN(updateVis);
    },
    [visSize, updateVis],
  );
  const settle = useCallback(() => {
    if (!font || !size.w) return;
    const V = GROWTH.view;
    const sc = scale.value;
    setLod(sc < V.lodTips ? 3 : sc < V.lodFar ? 2 : sc < V.lodNear ? 1 : 0);
    setLabels(
      placeLabels({
        layout,
        dots,
        cam: { tx: tx.value, ty: ty.value, s: scale.value },
        view: { w: size.w, h: size.h, top: Math.max(V.labelTopInset, topInset), bottom: Math.max(V.labelBottomInset, bottomInset + 90) },
        measure: (t) => font.getTextWidth(t),
        fontSize: LABEL_SIZE,
        selected,
        prefer: focus ? [focus.branchId] : [],
        force: newestId ? [newestId] : [],
        max: V.maxLabels,
        pad: V.labelPadding,
        edge: LABEL_EDGE,
      }),
    );
  }, [font, size, layout, dots, tx, ty, scale, selected, focus, bottomInset, topInset, newestId]);
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const settleSoon = useCallback(() => settleRef.current(), []);
  useEffect(() => settle(), [settle]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  }, []);

  // The view it opens at: the fixed scale, on the newest growth (the branch that grew last, between
  // the trunk and its tip, newestFromTop down the screen). A small tree whose newest growth already
  // shows sits with its trunk centered and the ground just above the buttons.
  const home = useCallback(() => {
    const s = GROWTH.view.scale;
    const groundY = size.h - bottomInset - GROWTH.view.groundFromBottom;
    let newest: (typeof layout.branches)[number] | null = null;
    for (const br of layout.branches) if (!newest || br.grownAt > newest.grownAt) newest = br;
    if (!newest) return { s, x: size.w / 2, y: groundY };
    const m = GROWTH.view.margin;
    const b = layout.bounds;
    const y = Math.max(groundY, size.h * GROWTH.view.newestFromTop - newest.end.y * s);
    let x = clampAxis(size.w / 2 - (newest.end.x / 2) * s, b.minX - m, b.maxX + m, size.w, s);
    // If that leaves no room for the newest path's name (it reads outward from the tip), bring the
    // tip in from the edge, as when gliding to a path.
    const tip = x + newest.end.x * s;
    const fits = newest.side < 0 ? tip >= NAME_ROOM && tip <= size.w - LABEL_EDGE : tip <= size.w - NAME_ROOM && tip >= LABEL_EDGE;
    if (!fits) x = clampAxis(size.w * (newest.side < 0 ? 0.62 : 0.38) - newest.end.x * s, b.minX - m, b.maxX + m, size.w, s);
    return { s, x, y };
  }, [layout, size, bottomInset]);
  // The whole tree as large as fits: its top leaves just below the header and the ground just
  // above the bottom buttons. A crown too wide for that is scaled to the screen width instead
  // (small margin) and centred vertically in the same space. A tree so big that it would shrink
  // below wholeMinScale stays at that scale, ground just above the buttons, and is panned.
  const whole = useCallback(() => {
    // The ground patch hangs below the trunk's foot: keep all of it above the buttons.
    const groundBottom = layout.ground.height * (1 - ART_METRICS.groundHorizon);
    const tb = { ...layout.treeBounds, maxY: Math.max(layout.treeBounds.maxY, groundBottom) };
    const margin = 12;
    const top = topInset + 16; // just clear of the paper fading in under the header
    const bottom = size.h - bottomInset - WHOLE_BOTTOM_ROOM;
    let byHeight = (bottom - top) / (tb.maxY - tb.minY);
    let byWidth = (size.w - margin * 2) / (tb.maxX - tb.minX);
    let fit = Math.min(GROWTH.view.maxScale, byHeight, byWidth);
    if (fit < GROWTH.view.lodTips) {
      // That far out the tips carry big leaf clusters (see tipClusters): keep them inside too.
      const V = GROWTH.view;
      const pad = V.tipClusterSpread + (GROWTH.foliage.leafSizeMax * V.tipClusterSize) / 2;
      tb.minX -= pad;
      tb.maxX += pad;
      tb.minY -= pad;
      byHeight = (bottom - top) / (tb.maxY - tb.minY);
      byWidth = (size.w - margin * 2) / (tb.maxX - tb.minX);
      fit = Math.min(GROWTH.view.maxScale, byHeight, byWidth);
    }
    const s = Math.max(GROWTH.view.wholeMinScale, fit);
    const x = size.w / 2 - ((tb.minX + tb.maxX) / 2) * s;
    const centred = byWidth < byHeight && s === fit;
    const y = centred ? (top + bottom) / 2 - ((tb.minY + tb.maxY) / 2) * s : bottom - tb.maxY * s;
    return { s, x, y };
  }, [layout, size, topInset, bottomInset]);
  const [wholeView, setWholeView] = useState(false);
  const glide = useCallback(
    (to: { s: number; x: number; y: number }) => {
      const cfg = { duration: 650, easing: Easing.inOut(Easing.cubic) };
      scale.value = withTiming(to.s, cfg);
      tx.value = withTiming(to.x, cfg);
      ty.value = withTiming(to.y, cfg, (done) => {
        if (done) scheduleOnRN(settleSoon);
      });
    },
    [scale, tx, ty, settleSoon],
  );
  const toggleWhole = useCallback(() => {
    setWholeView((w) => {
      glide(w ? home() : whole());
      return !w;
    });
  }, [glide, home, whole]);

  // Keep the pan limits in step with the tree, and open at the fixed scale.
  useEffect(() => {
    if (!size.w || !size.h) return;
    const m = GROWTH.view.margin;
    const b = layout.bounds;
    bounds.value = { minX: b.minX - m, maxX: b.maxX + m, minY: b.minY - m, maxY: b.maxY + m, w: size.w, h: size.h };
    if (!placed.value) {
      const h0 = home();
      scale.value = h0.s;
      tx.value = h0.x;
      ty.value = h0.y;
      placed.value = true;
      settleRef.current();
    }
  }, [layout, size, bounds, placed, scale, tx, ty, home]);

  // Glide to a branch's end when asked (once per request).
  const handledFocus = useRef(0);
  useEffect(() => {
    if (!focus || !size.w || handledFocus.current === focus.at) return;
    const br = layout.branches.find((b) => b.id === focus.branchId);
    if (!br) return;
    const s = scale.value;
    const targetX = clampAxis(size.w * (br.side < 0 ? 0.62 : 0.38) - br.end.x * s, bounds.value.minX, bounds.value.maxX, size.w, s);
    const targetY = clampAxis(size.h * 0.45 - br.end.y * s, bounds.value.minY, bounds.value.maxY, size.h, s);
    handledFocus.current = focus.at;
    const cfg = { duration: 900, easing: Easing.inOut(Easing.cubic) };
    tx.value = withTiming(targetX, cfg);
    ty.value = withTiming(targetY, cfg, (done) => {
      if (done) scheduleOnRN(settleSoon);
    });
  }, [focus, layout, size, scale, tx, ty, bounds, settleSoon]);

  const pan = usePanGesture({
    minDistance: 6,
    onUpdate: (e) => {
      'worklet';
      const b = bounds.value;
      tx.value = clampAxis(tx.value + e.changeX, b.minX, b.maxX, b.w, scale.value);
      ty.value = clampAxis(ty.value + e.changeY, b.minY, b.maxY, b.h, scale.value);
    },
    onDeactivate: (e) => {
      'worklet';
      const b = bounds.value;
      const s = scale.value;
      tx.value = withDecay({ velocity: e.velocityX, clamp: axisRange(b.minX, b.maxX, b.w, s) });
      ty.value = withDecay({ velocity: e.velocityY, clamp: axisRange(b.minY, b.maxY, b.h, s) }, () => {
        scheduleOnRN(settleSoon);
      });
    },
  });

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      'worklet';
      const b = bounds.value;
      const old = scale.value;
      const next = Math.min(GROWTH.view.maxScale, Math.max(GROWTH.view.minScale, old * e.scaleChange));
      const k = next / old; // zoom around the fingers
      scale.value = next;
      tx.value = clampAxis(e.focalX - (e.focalX - tx.value) * k, b.minX, b.maxX, b.w, next);
      ty.value = clampAxis(e.focalY - (e.focalY - ty.value) * k, b.minY, b.maxY, b.h, next);
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(settleSoon);
    },
  });

  const handleTap = useCallback(
    (x: number, y: number) => {
      const cam = { tx: tx.value, ty: ty.value, s: scale.value };
      // A label opens its path.
      const onLabel = labelAt(labels, cam, LABEL_SIZE, x, y);
      if (onLabel) {
        onBranchPress?.(onLabel);
        return;
      }
      const id = hitTestBranch(layout, (x - cam.tx) / cam.s, (y - cam.ty) / cam.s, 18 / cam.s);
      if (!id) {
        setSelected(null);
        return;
      }
      // A branch whose name is showing opens; otherwise the first tap shows its name.
      if (labels.some((l) => l.id === id)) onBranchPress?.(id);
      else setSelected(id);
    },
    [labels, layout, onBranchPress, scale, tx, ty],
  );

  const tap = useTapGesture({
    runOnJS: true,
    maxDistance: 10,
    onActivate: (e) => handleTap(e.x, e.y),
  });

  const gesture = useCompetingGestures(useSimultaneousGestures(pan, pinch), tap);

  const transform = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }]);

  return (
    <View style={styles.fill} onLayout={onLayout}>
      <GestureDetector gesture={gesture}>
        <View style={styles.fill} collapsable={false}>
          <Canvas style={styles.fill}>
            {images.paper && (
              <Rect x={0} y={0} width={size.w} height={size.h}>
                <ImageShader image={images.paper} tx="repeat" ty="repeat" fit="fill" rect={{ x: 0, y: 0, width: 512, height: 512 }} />
              </Rect>
            )}
            <Group transform={transform}>
              <TreeDrawing layout={layout} images={images} lod={lod} vis={vis} />
              {font && labels.map((l) => <Label key={l.id} label={l} font={font} scale={scale} />)}
            </Group>
            {/* Paper fades in under the header, so nothing shows behind the title or its button. */}
            {images.paper && (
              <Mask
                mask={
                  <Rect x={0} y={0} width={size.w} height={topInset + 24}>
                    <LinearGradient start={vec(0, topInset - 30)} end={vec(0, topInset + 24)} colors={['#000000ff', '#00000000']} />
                  </Rect>
                }
              >
                <Rect x={0} y={0} width={size.w} height={topInset + 24}>
                  <ImageShader image={images.paper} tx="repeat" ty="repeat" fit="fill" rect={{ x: 0, y: 0, width: 512, height: 512 }} />
                </Rect>
              </Mask>
            )}
          </Canvas>
        </View>
      </GestureDetector>
      <Pressable
        testID="whole-tree"
        accessibilityRole="button"
        accessibilityLabel={wholeView ? 'Back to close-up' : 'See the whole tree'}
        onPress={toggleWhole}
        style={({ pressed }) => [styles.whole, { bottom: bottomInset + 18 }, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.wholeText}>{wholeView ? 'Close-up' : 'Whole tree'}</Text>
      </Pressable>
    </View>
  );
}

/** Allowed translate range for one axis. The tree can always be moved around, but never lost off screen. */
function axisRange(min: number, max: number, viewport: number, s: number): [number, number] {
  'worklet';
  const lo = viewport - max * s; // right/bottom edge of content at the viewport edge
  const hi = -min * s; // left/top edge of content at 0
  return lo <= hi ? [lo, hi] : [hi, lo];
}

function clampAxis(v: number, min: number, max: number, viewport: number, s: number): number {
  'worklet';
  const [lo, hi] = axisRange(min, max, viewport, s);
  return Math.min(hi, Math.max(lo, v));
}

// ---- Meshes ------------------------------------------------------------------------------

interface Mesh {
  vertices: SkPoint[];
  textures: SkPoint[];
  indices: number[];
  /** Bark meshes only: a dark shade per vertex laid over the bark (edge shading). Recorded once, see barkPicture. */
  shade?: string[];
  /** Bark meshes only: the soft dark rim just outside the wood's edge (plain colored triangles). */
  halo?: { vertices: SkPoint[]; colors: string[]; indices: number[] };
}

const newMesh = (): Mesh => ({ vertices: [], textures: [], indices: [] });
const newBarkMesh = (): Mesh => ({ vertices: [], textures: [], indices: [], shade: [], halo: { vertices: [], colors: [], indices: [] } });

// ---- Bark ---------------------------------------------------------------------------------
// All wood is one seamless bark tile (art.ts), laid along each piece at a constant scale: the
// tile's width runs along the wood, its height across, so the grain follows every curve and is
// never stretched. The tile covers the wood's width once on thin wood, so thin branches get the
// same bark in finer detail; on wide wood (the trunk) it repeats across, mirrored. Edge shading
// comes from vertex colors, with the light from the upper left like the leaves.

/** Across the wood, as multiples of the half width: one edge, the middle, the other edge. */
const BARK_COLS = [-1, 0, 1];
const LIGHT = { x: -0.5, y: -0.86 };
/** Bark tile height across the wood, as a multiple of the wood's width (bigger = coarser bark). */
const BARK_ACROSS = 1.05;
const BARK_TILE_MIN = 5; // world units the tile covers across the thinnest twig
const BARK_TILE_MAX = 4000; // ... and across the widest wood (so it never repeats, mirrored, across a trunk)
const TIP_TAPER = 0.94; // how much of its width a branch tip loses by its point
const BARK_BACK = 0.8; // branches start this many widths back, hidden under the wood they sprout from
const RIM = 0.12; // the soft ink rim reaches this many half widths beyond the edge
const EDGE_SHADE = { lit: 0.3, dark: 0.62 }; // darkness at the wood's edge on the lit and the shadow side
const RIM_ALPHA = { lit: 0.4, dark: 0.55 };

const shadeCache = new Map<number, string>();
/** A dark brown laid over the bark with opacity `a` (few distinct values, so cached). */
function shade(a: number): string {
  const key = Math.round(a * 50);
  let c = shadeCache.get(key);
  if (!c) {
    c = `rgba(46,26,14,${key / 50})`;
    shadeCache.set(key, c);
  }
  return c;
}

/** Where along the bark tile (px) a branch's wood starts, so neighbouring branches do not repeat each other. */
const barkPhase = (id: string, W: number) => (hashString(id) % 1024) * (W / 1024);

/**
 * Adds a piece of wood made of bark. Continues the grain from `u0` (px along the tile) and returns
 * where it ends, so consecutive pieces of one branch run on without a break. `taper` narrows the
 * wood to a point (branch tips); `back` first extends the piece backwards so its flat start is
 * hidden under the wood it grows from.
 */
function addBark(mesh: Mesh, pts: SpinePoint[], img: SkImage, u0: number, opts: { taper?: boolean; back?: boolean } = {}): number {
  if (pts.length < 2 || !mesh.shade || !mesh.halo) return u0;
  const W = img.width();
  const H = img.height();
  let P = pts;
  if (opts.back) {
    const a = pts[0];
    const k = a.t * BARK_BACK;
    P = [{ x: a.x - Math.cos(a.h) * k, y: a.y - Math.sin(a.h) * k, t: a.t, h: a.h }, ...pts];
  }
  let total = 0;
  const along = [0];
  for (let j = 1; j < P.length; j++) {
    total += Math.hypot(P[j].x - P[j - 1].x, P[j].y - P[j - 1].y);
    along.push(total);
  }
  const base = mesh.vertices.length;
  const hb = mesh.halo.vertices.length;
  let u = u0;
  let prevTile = 0;
  P.forEach((p, j) => {
    const f = total > 0 ? along[j] / total : 0;
    const w = p.t * (opts.taper ? 1 - TIP_TAPER * Math.pow(f, 1.15) : 1);
    const half = Math.max(0.2, w / 2);
    const tile = Math.min(BARK_TILE_MAX, Math.max(BARK_TILE_MIN, w * BARK_ACROSS));
    if (j > 0) u += ((along[j] - along[j - 1]) * H) / ((tile + prevTile) / 2);
    prevTile = tile;
    const nx = Math.sin(p.h);
    const ny = -Math.cos(p.h);
    // The edge facing the light (up and to the left) is lighter.
    const d = nx * LIGHT.x + ny * LIGHT.y; // > 0: the + side faces the light
    const lit = (d + 1) / 2;
    const edgePlus = EDGE_SHADE.dark + (EDGE_SHADE.lit - EDGE_SHADE.dark) * lit;
    const edgeMinus = EDGE_SHADE.dark + (EDGE_SHADE.lit - EDGE_SHADE.dark) * (1 - lit);
    const kv = H / tile; // texture px per world unit across
    for (const c of BARK_COLS) {
      mesh.vertices.push({ x: p.x + nx * half * c, y: p.y + ny * half * c });
      mesh.textures.push({ x: u, y: H / 2 + half * c * kv });
      mesh.shade!.push(shade(c === 0 ? 0 : c > 0 ? edgePlus : edgeMinus));
    }
    const rimPlus = RIM_ALPHA.dark + (RIM_ALPHA.lit - RIM_ALPHA.dark) * lit;
    const rimMinus = RIM_ALPHA.dark + (RIM_ALPHA.lit - RIM_ALPHA.dark) * (1 - lit);
    const rim = half * (1 + RIM) + 0.6;
    mesh.halo!.vertices.push(
      { x: p.x - nx * rim, y: p.y - ny * rim },
      { x: p.x - nx * half, y: p.y - ny * half },
      { x: p.x + nx * half, y: p.y + ny * half },
      { x: p.x + nx * rim, y: p.y + ny * rim },
    );
    mesh.halo!.colors.push(shade(0), shade(rimMinus), shade(rimPlus), shade(0));
  });
  const n = BARK_COLS.length;
  for (let j = 0; j < P.length - 1; j++) {
    const i = base + j * n;
    for (let c = 0; c < n - 1; c++) mesh.indices.push(i + c, i + c + 1, i + n + c, i + c + 1, i + n + c + 1, i + n + c);
    const h = hb + j * 4;
    // The two rim bands (outer-left and outer-right); the wood itself is covered by the bark.
    mesh.halo!.indices.push(h, h + 1, h + 4, h + 1, h + 5, h + 4, h + 2, h + 3, h + 6, h + 3, h + 7, h + 6);
  }
  return u;
}

/**
 * Adds a strip of wood: the image's length runs along `pts`, its height across.
 * `halfWidth(p)` is half the drawn image height at that point.
 */
function addStrip(mesh: Mesh, pts: SpinePoint[], img: SkImage, halfWidth: (p: SpinePoint, f: number) => number, flip: boolean, uAcross = false) {
  if (pts.length < 2) return;
  const W = img.width();
  const H = img.height();
  let total = 0;
  const along = [0];
  for (let j = 1; j < pts.length; j++) {
    total += Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y);
    along.push(total);
  }
  const base = mesh.vertices.length;
  pts.forEach((p, j) => {
    const w = halfWidth(p, total > 0 ? along[j] / total : 0);
    // Normal to the travel direction: "left" of travel.
    const nx = Math.sin(p.h);
    const ny = -Math.cos(p.h);
    mesh.vertices.push({ x: p.x + nx * w, y: p.y + ny * w }, { x: p.x - nx * w, y: p.y - ny * w });
    const f = total > 0 ? along[j] / total : 0;
    if (uAcross) {
      // The trunk: image x runs across, image y runs from the bottom (roots) to the top.
      const v = H * (1 - f);
      mesh.textures.push({ x: 0, y: v }, { x: W, y: v });
    } else {
      const u = W * f;
      const [a, b] = flip ? [H, 0] : [0, H];
      mesh.textures.push({ x: u, y: a }, { x: u, y: b });
    }
  });
  for (let j = 0; j < pts.length - 1; j++) {
    const i = base + j * 2;
    mesh.indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }
}

/** One draw call: a mesh textured with an image. */
function WoodMesh({ mesh, image }: { mesh: Mesh; image: SkImage }) {
  if (!mesh.indices.length) return null;
  if (mesh.shade) return <Picture picture={barkPicture(mesh, image)} />;
  return (
    <Group>
      <Vertices vertices={mesh.vertices} textures={mesh.textures} indices={mesh.indices} mode="triangles">
        <ImageShader image={image} />
      </Vertices>
    </Group>
  );
}

const barkPictures = new WeakMap<Mesh, SkPicture>();
const colorCache = new Map<string, ReturnType<typeof Skia.Color>>();
const skColor = (c: string) => {
  let v = colorCache.get(c);
  if (!v) colorCache.set(c, (v = Skia.Color(c)));
  return v;
};

/**
 * A bark mesh recorded once as a picture: the tile with edge shading laid over it, then a soft ink
 * rim just outside the edge. Playing a picture back is cheap; building the vertices and parsing
 * their colors on every frame of a pan, for a big tree, was not.
 */
function barkPicture(mesh: Mesh, image: SkImage): SkPicture {
  let pic = barkPictures.get(mesh);
  if (pic) return pic;
  const halo = mesh.halo!;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of halo.vertices) {
    if (v.x < x0) x0 = v.x;
    if (v.y < y0) y0 = v.y;
    if (v.x > x1) x1 = v.x;
    if (v.y > y1) y1 = v.y;
  }
  const rec = Skia.PictureRecorder();
  const canvas = rec.beginRecording(Skia.XYWHRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4));
  // DstOver puts the vertex colors over the shader (the shader is the source here).
  const paint = Skia.Paint();
  paint.setShader(image.makeShaderOptions(TileMode.Repeat, TileMode.Mirror, FilterMode.Linear, MipmapMode.Linear));
  canvas.drawVertices(
    Skia.MakeVertices(VertexMode.Triangles, mesh.vertices, mesh.textures, mesh.shade!.map(skColor), mesh.indices),
    BlendMode.DstOver,
    paint,
  );
  const rim = Skia.Paint();
  rim.setColor(Skia.Color('transparent'));
  canvas.drawVertices(
    Skia.MakeVertices(VertexMode.Triangles, halo.vertices, undefined, halo.colors.map(skColor), halo.indices),
    BlendMode.DstOver,
    rim,
  );
  pic = rec.finishRecordingAsPicture();
  barkPictures.set(mesh, pic);
  return pic;
}

/** One atlas draw per image for many small sprites (leaves, figs, washes). */
function sprites(items: SpriteGeom[], img: SkImage, anchor: { x: number; y: number }, angleOffset = 0) {
  const w = img.width();
  const h = img.height();
  const rect: SkRect = Skia.XYWHRect(0, 0, w, h);
  const ax = (anchor.x / 128) * w; // anchors are given for 128 px art; scale with the image
  const ay = (anchor.y / 128) * h;
  const sprites: SkRect[] = [];
  const transforms: SkRSXform[] = [];
  for (const s of items) {
    sprites.push(rect);
    transforms.push(Skia.RSXformFromRadians(s.size / w, s.angle + angleOffset, s.x, s.y, ax, ay));
  }
  return { sprites, transforms };
}

/**
 * Leaves for a far-away view: fewer, bigger leaves (level 1: half as many, level 2: a third),
 * each grown so the total leaf area, and so how green the crown looks, stays the same. Picked by
 * position in the list, so the choice is stable. Fewer sprites to draw while panning far out.
 */
function leafLod(leaves: SpriteGeom[], level: number): SpriteGeom[] {
  if (level <= 0) return leaves;
  const every = level === 1 ? 2 : 3;
  const grow = Math.sqrt(every);
  const out: SpriteGeom[] = [];
  for (let i = 0; i < leaves.length; i += every) out.push({ ...leaves[i], size: leaves[i].size * grow });
  return out;
}

/**
 * For the very farthest view (level 3): a cluster of big leaves at every branch tip, each leaf
 * using the drawing of a leaf already near that tip, so the crown keeps its own colours. Fixed by
 * the layout (hashes, no rng), so it never shifts.
 */
function tipClusters(layout: TreeLayout): SpriteGeom[] {
  const V = GROWTH.view;
  const CELL = 120;
  const grid = new Map<string, SpriteGeom[]>();
  for (const l of layout.leaves) {
    const k = `${Math.floor(l.x / CELL)},${Math.floor(l.y / CELL)}`;
    const list = grid.get(k);
    if (list) list.push(l);
    else grid.set(k, [l]);
  }
  const near = (x: number, y: number): SpriteGeom | null => {
    let best: SpriteGeom | null = null;
    let bd = Infinity;
    const gx = Math.floor(x / CELL);
    const gy = Math.floor(y / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const l of grid.get(`${gx + i},${gy + j}`) ?? []) {
          const d = (l.x - x) ** 2 + (l.y - y) ** 2;
          if (d < bd) {
            bd = d;
            best = l;
          }
        }
    return best;
  };
  const out: SpriteGeom[] = [];
  for (const b of layout.branches) {
    if (!b.tip) continue;
    const h = hashString(b.id + ':far');
    const leaf = near(b.end.x, b.end.y);
    const size = (leaf?.size ?? 40) * V.tipClusterSize;
    for (let j = 0; j < V.tipClusterLeaves; j++) {
      const a = (((h >>> (j * 5)) % 360) * Math.PI) / 180;
      const r = V.tipClusterSpread * (0.25 + (((h >>> (j * 3 + 1)) % 100) / 100) * 0.75);
      out.push({
        x: b.end.x + Math.cos(a) * r,
        y: b.end.y + Math.sin(a) * r,
        angle: a,
        size,
        variant: leaf?.variant ?? 1,
      });
    }
  }
  return out;
}

/** The tree is drawn in square chunks of this many world units; only chunks near the screen are drawn. */
const CHUNK = 800;
/** The chunk rectangle (inclusive indices) a view needs: the screen plus most of a screen of margin each side. */
export interface Visible {
  cx0: number;
  cx1: number;
  cy0: number;
  cy1: number;
}
function visibleFor(tx: number, ty: number, s: number, w: number, h: number, b: { minX: number; maxX: number; minY: number; maxY: number }): Visible {
  'worklet';
  const mx = (w / s) * 0.6;
  const my = (h / s) * 0.6;
  // Kept within the tree's own chunks, so a view that already holds the whole tree never changes.
  return {
    cx0: Math.max(Math.floor(b.minX / CHUNK), Math.floor((-tx / s - mx) / CHUNK)),
    cx1: Math.min(Math.floor(b.maxX / CHUNK), Math.floor(((w - tx) / s + mx) / CHUNK)),
    cy0: Math.max(Math.floor(b.minY / CHUNK), Math.floor((-ty / s - my) / CHUNK)),
    cy1: Math.min(Math.floor(b.maxY / CHUNK), Math.floor(((h - ty) / s + my) / CHUNK)),
  };
}
const visKey = (v: Visible) => ((v.cx0 + 512) * 1024 + (v.cx1 + 512)) * 1024 * 1024 + (v.cy0 + 512) * 1024 + (v.cy1 + 512);
const chunkOf = (x: number, y: number) => Math.floor(x / CHUNK) * 4096 + Math.floor(y / CHUNK);
const inView = (c: number, v: Visible) => {
  const cy = ((c % 4096) + 4096 + 2048) % 4096 - 2048; // undo the packing (cy may be negative)
  const cx = (c - cy) / 4096;
  return cx >= v.cx0 && cx <= v.cx1 && cy >= v.cy0 && cy <= v.cy1;
};

/**
 * Skia draws a mesh with 16-bit indices, so no mesh may reach 65,536 vertices (a big tree's wood at
 * one depth would; its triangles then tangle and drawing stalls). Start a new mesh well before that.
 */
const MESH_CAP = 30000;
function meshFor(by: Map<SkImage, Mesh[]>, img: SkImage, bark: boolean): Mesh {
  const list = by.get(img) ?? [];
  by.set(img, list);
  let m = list[list.length - 1];
  if (!m || m.vertices.length > MESH_CAP) {
    m = bark ? newBarkMesh() : newMesh();
    list.push(m);
  }
  return m;
}

function byVariant(items: SpriteGeom[], n: number): SpriteGeom[][] {
  const groups: SpriteGeom[][] = Array.from({ length: n }, () => []);
  for (const s of items) groups[(s.variant - 1) % n].push(s);
  return groups;
}

/** Static drawing of the whole tree in world coordinates. Memoized: panning doesn't re-render it. */
const TreeDrawing = memo(function TreeDrawing({
  layout,
  images,
  lod = 0,
  vis = null,
}: {
  layout: TreeLayout;
  images: TreeImages;
  /** 0 close, 1 and 2 zoomed out: bigger, fewer leaves (see leafLod). */
  lod?: number;
  /** Chunks to draw (null = everything). */
  vis?: Visible | null;
}) {
  const { trunk } = layout;
  const wood = (p: SpinePoint) => p.t / ART_METRICS.woodFraction / 2;

  // Wood meshes, batched per (depth, image). Deepest forks first so each tucks behind its parent.
  const bark = images.bark;
  // Until the bark loads there is no wood (no flash of placeholder wood); if it cannot load, the placeholders.
  const woodWait = !bark && !images.barkFailed;
  // Branch wood is split into chunks (see CHUNK) so panning only draws what is near the screen.
  const woodChunks = useMemo(() => {
    const chunks = new Map<number, { key: string; image: SkImage; mesh: Mesh }[]>();
    const depths = [...new Set(layout.branches.map((b) => b.depth))].sort((a, b) => b - a);
    for (const d of woodWait ? [] : depths) {
      const per = new Map<number, Map<SkImage, Mesh[]>>();
      // Bark: one continuous grain per branch (u), starting hidden under its parent wood.
      const add = (img: SkImage | null, s: Strip, u = 0, first = false): number => {
        if (!img) return u;
        const c = chunkOf(s.points[0].x, s.points[0].y);
        const byImg = per.get(c) ?? new Map<SkImage, Mesh[]>();
        per.set(c, byImg);
        const m = meshFor(byImg, img, !!bark);
        if (bark) return addBark(m, s.points, img, u, { taper: s.kind === 'tip', back: first });
        addStrip(m, s.points, img, wood, s.flip);
        return u;
      };
      for (const br of layout.branches) {
        if (br.depth !== d) continue;
        let u = bark ? barkPhase(br.id, bark.width()) : 0;
        br.segments.forEach((s, i) => {
          u = add(bark ?? images.segments[s.variant - 1], s, u, i === 0);
        });
        if (br.tip) add(bark ?? images.tip, br.tip, u);
      }
      for (const [c, byImg] of per) {
        const list = chunks.get(c) ?? [];
        chunks.set(c, list);
        let i = 0;
        for (const [image, meshes] of byImg) for (const mesh of meshes) list.push({ key: `c${c}d${d}-${i++}`, image, mesh });
      }
    }
    // Record every chunk's picture now, not when it first scrolls into view (which stalled a pan).
    if (bark) for (const list of chunks.values()) for (const l of list) if (l.mesh.indices.length) barkPicture(l.mesh, l.image);
    return chunks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, bark, woodWait, bark ? null : images.segments, bark ? null : images.tip]);

  const limbLayers = useMemo(() => {
    const layers: { key: string; image: SkImage; mesh: Mesh }[] = [];
    // Limbs over the branches that sprout from them: side limbs, then main limbs over those (and
    // all under the trunk). The lead main limb is drawn with the trunk.
    for (const main of [false, true]) {
      const limbImg = new Map<SkImage, Mesh[]>();
      const addLimb = (img: SkImage | null, s: Strip, u = 0, first = false): number => {
        if (!img) return u;
        const m = meshFor(limbImg, img, !!bark);
        if (bark) return addBark(m, s.points, img, u, { taper: s.kind === 'tip', back: first });
        addStrip(m, s.points, img, wood, s.flip);
        return u;
      };
      for (const l of woodWait ? [] : layout.limbs) {
        if (l.main !== main || (main && l.id === layout.trunk.lead)) continue;
        let u = bark ? barkPhase(l.id, bark.width()) : 0;
        // A limb tucks its start back into the wood it grows from; an extra trunk stands on the ground.
        const tuck = !l.id.startsWith('stem-');
        l.pieces.forEach((s, i) => {
          u = addLimb(bark ?? images.segments[s.variant - 1], s, u, tuck && i === 0);
        });
        if (l.tip) addLimb(bark ?? images.tip, l.tip, u);
      }
      let k = 0;
      for (const [image, list] of limbImg) for (const mesh of list) layers.push({ key: `limb-${main ? 'm' : 's'}${k++}`, image, mesh });
    }
    // Record every layer's picture now, not on first draw (which stalled a pan).
    if (bark) for (const l of layers) if (l.mesh.indices.length) barkPicture(l.mesh, l.image);
    return layers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, bark, woodWait, bark ? null : images.segments, bark ? null : images.tip]);

  const roots = useMemo(() => {
    const byImg = new Map<SkImage, Mesh>();
    for (const r of woodWait ? [] : trunk.roots) {
      const img = bark ?? images.segments[r.variant - 1];
      if (!img) continue;
      const m = byImg.get(img) ?? (bark ? newBarkMesh() : newMesh());
      byImg.set(img, m);
      if (bark) addBark(m, r.points, img, barkPhase(`root${r.variant}${r.points[0].x}`, bark.width()), { back: true });
      else addStrip(m, r.points, img, wood, r.flip);
    }
    return [...byImg];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trunk, bark, woodWait, bark ? null : images.segments]);

  const trunkImg = bark ?? (woodWait ? null : images.trunk[trunk.stage - 1]);
  const trunkMesh = useMemo(() => {
    if (!trunkImg) return null;
    if (bark) {
      // The trunk carries straight on into its lead limb, in one piece of bark.
      const lead = layout.limbs.find((l) => l.main && l.id === trunk.lead);
      const m = newBarkMesh();
      addBark(m, lead ? [...trunk.spine, ...lead.spine.slice(1)] : trunk.spine, bark, barkPhase('trunk', bark.width()));
      return m;
    }
    const m = newMesh();
    // The image's own trunk narrows from base to top; scale each row so the wood is exactly the
    // trunk's width there, tapering into the limbs and on to a fine tip.
    const frac = (f: number) => ART_METRICS.trunkBaseFraction + (ART_METRICS.trunkTopFraction - ART_METRICS.trunkBaseFraction) * f;
    // One piece of wood: the trunk carries straight on into its lead main limb, so the fork has
    // no seam; the other main limbs come out from behind it.
    const lead = layout.limbs.find((l) => l.main && l.id === trunk.lead);
    const path = lead ? [...trunk.spine, ...lead.spine.slice(1)] : trunk.spine;
    addStrip(m, path, trunkImg, (p, f) => p.t / frac(f) / 2, false, true);
    return m;
  }, [trunk, trunkImg, layout.limbs, bark]);

  // The lead limb's fine tip, over the trunk.
  const leadTip = useMemo(() => {
    const lead = layout.limbs.find((l) => l.main && l.id === trunk.lead);
    const tipImg = bark ?? images.tip;
    if (!lead?.tip || !tipImg || woodWait) return null;
    if (bark) {
      const m = newBarkMesh();
      addBark(m, lead.tip.points, bark, barkPhase('trunk', bark.width()), { taper: true });
      return m;
    }
    const m = newMesh();
    addStrip(m, lead.tip.points, tipImg, wood, lead.tip.flip);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.limbs, trunk, bark, woodWait, bark ? null : images.tip]);

  const grassBatches = useMemo(
    () =>
      byVariant(layout.grass, images.grass.length).map((items, i) => {
        const img = images.grass[i];
        return img && items.length ? { img, ...sprites(items, img, ART_METRICS.grassAnchor) } : null;
      }),
    [layout, images.grass],
  );

  /** Sprites grouped by chunk, then batched per drawing: [chunk, batches]. */
  const chunked = (items: SpriteGeom[], imgs: (SkImage | null)[], anchor: { x: number; y: number }) => {
    const per = new Map<number, SpriteGeom[]>();
    for (const it of items) {
      const c = chunkOf(it.x, it.y);
      const list = per.get(c);
      if (list) list.push(it);
      else per.set(c, [it]);
    }
    return [...per].map(([c, list]) => ({
      c,
      batches: byVariant(list, imgs.length).map((group, i) => {
        const img = imgs[i];
        return img && group.length ? { img, ...sprites(group, img, anchor) } : null;
      }),
    }));
  };
  // Each level's batches are built once per layout (switching level must not stall a pan).
  const leafCache = useRef<{ layout: TreeLayout; leaves: (SkImage | null)[]; byLevel: Map<number, ReturnType<typeof chunked>> } | null>(null);
  if (!leafCache.current || leafCache.current.layout !== layout || leafCache.current.leaves !== images.leaves)
    leafCache.current = { layout, leaves: images.leaves, byLevel: new Map() };
  let leafChunks = leafCache.current.byLevel.get(lod);
  if (!leafChunks) {
    const far = lod === 3 ? [...leafLod(layout.leaves, 2), ...tipClusters(layout)] : leafLod(layout.leaves, lod);
    leafChunks = chunked(far, images.leaves, ART_METRICS.leafAnchor);
    leafCache.current.byLevel.set(lod, leafChunks);
  }
  const clusterBatches = useMemo(
    () =>
      byVariant(layout.clusters, images.clusters.length).map((items, i) => {
        const img = images.clusters[i];
        return img && items.length ? { img, ...sprites(items, img, { x: 64, y: 64 }) } : null;
      }),
    [layout, images.clusters],
  );
  const figChunks = useMemo(
    () => chunked(layout.branches.flatMap((b) => b.figs), images.figs, ART_METRICS.figAnchor),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layout, images.figs],
  );

  const g = layout.ground;
  return (
    <Group>
      {/* Loose leaf clusters behind the wood. The branches stay in front, first and foremost. */}
      <Group opacity={SHOW_CLUSTERS ? GROWTH.foliage.clusterOpacity : 0}>
        {clusterBatches.map((b, i) => b && <Atlas key={`c${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} sampling={SMOOTH} />)}
      </Group>
      {images.ground && (
<Image image={images.ground} x={-g.width / 2} y={-g.height * ART_METRICS.groundHorizon} width={g.width} height={g.height} fit="fill" />
      )}
      {roots.map(([img, mesh], i) => (
        <WoodMesh key={`r${i}`} mesh={mesh} image={img} />
      ))}
      {[...woodChunks].map(([c, list]) =>
        vis && !inView(c, vis) ? null : list.map((l) => <WoodMesh key={l.key} mesh={l.mesh} image={l.image} />),
      )}
      {limbLayers.map((l) => (
        <WoodMesh key={l.key} mesh={l.mesh} image={l.image} />
      ))}
      {trunkMesh && trunkImg && <WoodMesh mesh={trunkMesh} image={trunkImg} />}
      {leadTip && (bark ?? images.tip) && <WoodMesh mesh={leadTip} image={(bark ?? images.tip)!} />}
      {grassBatches.map((b, i) => b && <Atlas key={`g${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} sampling={SMOOTH} />)}
      {leafChunks.map(({ c, batches }) =>
        vis && !inView(c, vis)
          ? null
          : batches.map((b, i) => b && <Atlas key={`l${c}-${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} sampling={SMOOTH} />),
      )}
      {figChunks.map(({ c, batches }) =>
        vis && !inView(c, vis)
          ? null
          : batches.map((b, i) => b && <Atlas key={`f${c}-${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} sampling={SMOOTH} />),
      )}
    </Group>
  );
});

/** A path's name at its branch tip, a fixed size on screen (placed by labels.ts). */
function Label({ label, font, scale }: { label: PlacedLabel; font: SkFont; scale: SharedValue<number> }) {
  const transform = useDerivedValue(() => [
    { translateX: label.ax },
    { translateY: label.ay },
    { scale: 1 / scale.value },
  ]);
  // A thin, slightly soft paper-coloured outline around the letters keeps the name readable over
  // leaves and wood, with no patch behind it.
  return (
    <Group transform={transform}>
      <SkText x={label.dx} y={label.dy} text={label.text} font={font} color={colors.paper} style="stroke" strokeWidth={5} strokeJoin="round">
        <BlurMask blur={0.8} style="solid" />
      </SkText>
      <SkText x={label.dx} y={label.dy} text={label.text} font={font} color="#3e3024" />
    </Group>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  whole: {
    position: 'absolute',
    left: 20,
    borderWidth: 1.2,
    borderColor: colors.inkSoft,
    borderRadius: 16,
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(251,248,241,0.92)',
  },
  wholeText: { fontFamily: fonts.body, fontSize: 14, color: colors.inkSoft },
});

/**
 * A still picture of a whole tree, fitted into a box: for tree posts in the feed and the share preview.
 * Same drawing as the live tree, without labels or gestures.
 */
export const TreeThumb = memo(function TreeThumb({
  limbs,
  branches,
  segments,
  width,
  height,
}: {
  limbs: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
  width: number;
  height: number;
}) {
  const images = useTreeImages();
  const layout = useMemo(() => layoutTree({ limbs, branches, segments }, ART_COUNTS), [limbs, branches, segments]);
  const tb = layout.treeBounds;
  const pad = 10;
  const s = Math.min((width - pad * 2) / (tb.maxX - tb.minX), (height - pad * 2) / (tb.maxY - tb.minY));
  const transform = [
    { translateX: width / 2 - ((tb.minX + tb.maxX) / 2) * s },
    { translateY: height - pad - tb.maxY * s },
    { scale: s },
  ];
  return (
    <Canvas style={{ width, height }} testID="tree-thumb">
      <Group transform={transform}>
        <TreeDrawing layout={layout} images={images} />
      </Group>
    </Canvas>
  );
});
