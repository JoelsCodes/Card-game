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
  FilterMode,
  MipmapMode,
  Group,
  Image,
  ImageShader,
  LinearGradient,
  Mask,
  Rect,
  vec,
  Skia,
  Text as SkText,
  useFont,
  Vertices,
  type SkFont,
  type SkImage,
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
/** Path names stay this far inside the left and right screen edges (room for their outline too). */
const LABEL_EDGE = 14;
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
  // While a big tree is being panned or pinched it is drawn with half its leaves (see leafLod).
  const [moving, setMoving] = useState(false);
  // Which chunks of the tree are drawn: those near the screen, kept current while panning (see CHUNK).
  const [vis, setVis] = useState<Visible | null>(null);
  const updateVis = useCallback(() => {
    if (!size.w) return;
    const v = visibleFor(tx.value, ty.value, scale.value, size.w, size.h);
    setVis((o) => (o && visKey(o) === visKey(v) ? o : v));
  }, [size, tx, ty, scale]);
  const visSize = size;
  useAnimatedReaction(
    () => {
      if (!visSize.w) return -1;
      const v = visibleFor(tx.value, ty.value, scale.value, visSize.w, visSize.h);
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
    setMoving(false);
    setLod(sc < V.lodFar ? 2 : sc < V.lodNear ? 1 : 0);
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
        max: V.maxLabels,
        crowdRadius: V.labelCrowdRadius,
        crowdMax: 2,
        pad: V.labelPadding,
        edge: LABEL_EDGE,
      }),
    );
  }, [font, size, layout, dots, tx, ty, scale, selected, focus, bottomInset, topInset]);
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
    const x = clampAxis(size.w / 2 - (newest.end.x / 2) * s, b.minX - m, b.maxX + m, size.w, s);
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
    const byHeight = (bottom - top) / (tb.maxY - tb.minY);
    const byWidth = (size.w - margin * 2) / (tb.maxX - tb.minX);
    const fit = Math.min(GROWTH.view.maxScale, byHeight, byWidth);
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
    onActivate: () => {
      'worklet';
      scheduleOnRN(setMoving, true);
    },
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
              <TreeDrawing layout={layout} images={images} lod={lod === 0 && moving && layout.leaves.length > 3000 ? 3 : lod} vis={vis} />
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
}

const newMesh = (): Mesh => ({ vertices: [], textures: [], indices: [] });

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
  return (
    <Group>
      <Vertices vertices={mesh.vertices} textures={mesh.textures} indices={mesh.indices} mode="triangles">
        <ImageShader image={image} />
      </Vertices>
    </Group>
  );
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
 * Leaves for a far-away view: fewer, bigger leaves that cover the same ground (level 1: half as
 * many at 1.5x; level 2: a third as many at 2.6x), picked by position in the list so the choice is
 * stable. The crown then reads green and full instead of a scatter of specks.
 */
function leafLod(leaves: SpriteGeom[], level: number): SpriteGeom[] {
  if (level <= 0) return leaves;
  // Level 3 is only while the view is moving: half the leaves, same size (a lighter frame).
  const every = level === 1 || level === 3 ? 2 : 3;
  const grow = level === 1 ? 1.5 : level === 2 ? 2.6 : 1;
  const out: SpriteGeom[] = [];
  for (let i = 0; i < leaves.length; i += every) out.push({ ...leaves[i], size: leaves[i].size * grow });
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
function visibleFor(tx: number, ty: number, s: number, w: number, h: number): Visible {
  'worklet';
  const mx = (w / s) * 0.6;
  const my = (h / s) * 0.6;
  return {
    cx0: Math.floor((-tx / s - mx) / CHUNK),
    cx1: Math.floor(((w - tx) / s + mx) / CHUNK),
    cy0: Math.floor((-ty / s - my) / CHUNK),
    cy1: Math.floor(((h - ty) / s + my) / CHUNK),
  };
}
const visKey = (v: Visible) => ((v.cx0 + 512) * 1024 + (v.cx1 + 512)) * 1024 * 1024 + (v.cy0 + 512) * 1024 + (v.cy1 + 512);
const chunkOf = (x: number, y: number) => Math.floor(x / CHUNK) * 4096 + Math.floor(y / CHUNK);
const inView = (c: number, v: Visible) => {
  const cy = ((c % 4096) + 4096 + 2048) % 4096 - 2048; // undo the packing (cy may be negative)
  const cx = (c - cy) / 4096;
  return cx >= v.cx0 && cx <= v.cx1 && cy >= v.cy0 && cy <= v.cy1;
};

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
  /** 0 close, 1 and 2 zoomed out: bigger, fewer leaves. */
  lod?: number;
  /** Chunks to draw (null = everything, for thumbnails). */
  vis?: Visible | null;
}) {
  const { trunk } = layout;
  const wood = (p: SpinePoint) => p.t / ART_METRICS.woodFraction / 2;

  // Wood meshes, batched per (depth, image). Deepest forks first so each tucks behind its parent.
  // Branch wood is split into chunks (see CHUNK) so panning only draws what is near the screen.
  const woodChunks = useMemo(() => {
    const chunks = new Map<number, { key: string; image: SkImage; mesh: Mesh }[]>();
    const depths = [...new Set(layout.branches.map((b) => b.depth))].sort((a, b) => b - a);
    for (const d of depths) {
      const per = new Map<number, Map<SkImage, Mesh>>();
      const add = (img: SkImage | null, s: Strip) => {
        if (!img) return;
        const c = chunkOf(s.points[0].x, s.points[0].y);
        const byImg = per.get(c) ?? new Map<SkImage, Mesh>();
        per.set(c, byImg);
        const m = byImg.get(img) ?? newMesh();
        byImg.set(img, m);
        addStrip(m, s.points, img, wood, s.flip);
      };
      for (const br of layout.branches) {
        if (br.depth !== d) continue;
        for (const s of br.segments) add(images.segments[s.variant - 1], s);
        if (br.tip) add(images.tip, br.tip);
      }
      for (const [c, byImg] of per) {
        const list = chunks.get(c) ?? [];
        chunks.set(c, list);
        let i = 0;
        for (const [image, mesh] of byImg) list.push({ key: `c${c}d${d}-${i++}`, image, mesh });
      }
    }
    return chunks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, images.segments, images.tip]);

  const limbLayers = useMemo(() => {
    const layers: { key: string; image: SkImage; mesh: Mesh }[] = [];
    // Limbs over the branches that sprout from them: side limbs, then main limbs over those (and
    // all under the trunk). The lead main limb is drawn with the trunk.
    for (const main of [false, true]) {
      const limbImg = new Map<SkImage, Mesh>();
      const addLimb = (img: SkImage | null, s: Strip) => {
        if (!img) return;
        const m = limbImg.get(img) ?? newMesh();
        limbImg.set(img, m);
        addStrip(m, s.points, img, wood, s.flip);
      };
      for (const l of layout.limbs) {
        if (l.main !== main || (main && l.id === layout.trunk.lead)) continue;
        for (const s of l.pieces) addLimb(images.segments[s.variant - 1], s);
        if (l.tip) addLimb(images.tip, l.tip);
      }
      let k = 0;
      for (const [image, mesh] of limbImg) layers.push({ key: `limb-${main ? 'm' : 's'}${k++}`, image, mesh });
    }
    return layers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, images.segments, images.tip]);

  const roots = useMemo(() => {
    const byImg = new Map<SkImage, Mesh>();
    for (const r of trunk.roots) {
      const img = images.segments[r.variant - 1];
      if (!img) continue;
      const m = byImg.get(img) ?? newMesh();
      byImg.set(img, m);
      addStrip(m, r.points, img, wood, r.flip);
    }
    return [...byImg];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trunk, images.segments]);

  const trunkImg = images.trunk[trunk.stage - 1];
  const trunkMesh = useMemo(() => {
    if (!trunkImg) return null;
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
  }, [trunk, trunkImg, layout.limbs]);

  // The lead limb's fine tip, over the trunk.
  const leadTip = useMemo(() => {
    const lead = layout.limbs.find((l) => l.main && l.id === trunk.lead);
    if (!lead?.tip || !images.tip) return null;
    const m = newMesh();
    addStrip(m, lead.tip.points, images.tip, wood, lead.tip.flip);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.limbs, trunk, images.tip]);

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
  // Each level's batches are built once per layout (switching level while panning must not stall).
  const leafCache = useRef<{ layout: TreeLayout; leaves: (SkImage | null)[]; byLevel: Map<number, ReturnType<typeof chunked>> } | null>(null);
  if (!leafCache.current || leafCache.current.layout !== layout || leafCache.current.leaves !== images.leaves)
    leafCache.current = { layout, leaves: images.leaves, byLevel: new Map() };
  let leafChunks = leafCache.current.byLevel.get(lod);
  if (!leafChunks) {
    leafChunks = chunked(leafLod(layout.leaves, lod), images.leaves, ART_METRICS.leafAnchor);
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
      {leadTip && images.tip && <WoodMesh mesh={leadTip} image={images.tip} />}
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
