/**
 * The storybook tree, drawn with Skia from the assets in assets/tree.
 * Drag to follow branches past the screen edge, pinch to zoom, tap a branch to open it.
 *
 * Wood is drawn by bending the straight hand-drawn images along each branch's curve
 * (triangle meshes textured with the image), so every branch can wander and curl.
 * Leaves and figs are batched into one atlas draw per image.
 */
import {
  Atlas,
  Canvas,
  Group,
  Image,
  ImageShader,
  Rect,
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
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useCompetingGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import { useDerivedValue, useSharedValue, withDecay, withTiming, Easing, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { ART_COUNTS, ART_METRICS, useTreeImages, type TreeImages } from './art';
import { labelAt, placeLabels, woodDots, type PlacedLabel } from './labels';
import { hitTestBranch, layoutTree, type SpinePoint, type SpriteGeom, type Strip, type TreeLayout } from './layout';

interface Props {
  limbs: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
  onBranchPress?: (branchId: string) => void;
  /** When this changes, the view glides to that branch's end (e.g. right after adding to it). */
  focus?: { branchId: string; at: number } | null;
  /** Extra space at the bottom of the screen that UI covers (tab bar, buttons). */
  bottomInset?: number;
}

const LABEL_SIZE = 16;
const LABEL_FONT = require('@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf');

export function TreeCanvas({ limbs, branches, segments, onBranchPress, focus, bottomInset = 0 }: Props) {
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
  const settle = useCallback(() => {
    if (!font || !size.w) return;
    const V = GROWTH.view;
    setLabels(
      placeLabels({
        layout,
        dots,
        cam: { tx: tx.value, ty: ty.value, s: scale.value },
        view: { w: size.w, h: size.h, top: V.labelTopInset, bottom: Math.max(V.labelBottomInset, bottomInset + 70) },
        measure: (t) => font.getTextWidth(t),
        fontSize: LABEL_SIZE,
        selected,
        prefer: focus ? [focus.branchId] : [],
        pad: V.labelPadding,
      }),
    );
  }, [font, size, layout, dots, tx, ty, scale, selected, focus, bottomInset]);
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const settleSoon = useCallback(() => settleRef.current(), []);
  useEffect(() => settle(), [settle]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  }, []);

  // Keep the pan limits in step with the tree, and open zoomed to fit the whole tree.
  useEffect(() => {
    if (!size.w || !size.h) return;
    const m = GROWTH.view.margin;
    const b = layout.bounds;
    bounds.value = { minX: b.minX - m, maxX: b.maxX + m, minY: b.minY - m, maxY: b.maxY + m, w: size.w, h: size.h };
    if (!placed.value) {
      // The tree stands on the ground near the bottom and grows taller on screen as paths are
      // added (heightOnScreen); a big tree reaches past the top and is panned up to.
      const V = GROWTH.view;
      const tb = layout.treeBounds;
      const treeH = -tb.minY + 20;
      const s = Math.min(V.firstViewMaxScale, Math.max(V.firstViewMinScale, (screenHeightFor(branches.length) * size.h) / treeH));
      const treeW = (tb.maxX - tb.minX) * s;
      scale.value = s;
      // Centered on the crown when it fits across the screen, else on the trunk.
      tx.value = size.w / 2 - (treeW <= size.w - 24 ? ((tb.minX + tb.maxX) / 2) * s : 0);
      ty.value = size.h - bottomInset - V.groundFromBottom;
      placed.value = true;
      settleRef.current();
    }
  }, [layout, size, bottomInset, bounds, placed, scale, tx, ty, branches.length]);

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
                <ImageShader image={images.paper} tx="repeat" ty="repeat" fit="none" rect={{ x: 0, y: 0, width: 512, height: 512 }} />
              </Rect>
            )}
            <Group transform={transform}>
              <TreeDrawing layout={layout} images={images} />
              {font && labels.map((l) => <Label key={l.id} label={l} font={font} scale={scale} />)}
            </Group>
          </Canvas>
        </View>
      </GestureDetector>
    </View>
  );
}

/** How tall the tree should stand on screen in the first view (fraction of the screen height). */
export function screenHeightFor(paths: number): number {
  const pts = GROWTH.view.heightOnScreen;
  if (paths <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [n1, f1] = pts[i];
    const [n0, f0] = pts[i - 1];
    if (paths <= n1) return f0 + ((f1 - f0) * (paths - n0)) / (n1 - n0);
  }
  const [nl, fl] = pts[pts.length - 1];
  return fl + (paths - nl) * GROWTH.view.heightPerPathAfter;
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

function byVariant(items: SpriteGeom[], n: number): SpriteGeom[][] {
  const groups: SpriteGeom[][] = Array.from({ length: n }, () => []);
  for (const s of items) groups[(s.variant - 1) % n].push(s);
  return groups;
}

/** Static drawing of the whole tree in world coordinates. Memoized: panning doesn't re-render it. */
const TreeDrawing = memo(function TreeDrawing({
  layout,
  images,
}: {
  layout: TreeLayout;
  images: TreeImages;
}) {
  const { trunk } = layout;
  const wood = (p: SpinePoint) => p.t / ART_METRICS.woodFraction / 2;

  // Wood meshes, batched per (depth, image). Deepest forks first so each tucks behind its parent.
  const woodLayers = useMemo(() => {
    const layers: { key: string; image: SkImage; mesh: Mesh }[] = [];
    const depths = [...new Set(layout.branches.map((b) => b.depth))].sort((a, b) => b - a);
    for (const d of depths) {
      const byImg = new Map<SkImage, Mesh>();
      const add = (img: SkImage | null, s: Strip) => {
        if (!img) return;
        const m = byImg.get(img) ?? newMesh();
        byImg.set(img, m);
        addStrip(m, s.points, img, wood, s.flip);
      };
      for (const br of layout.branches) {
        if (br.depth !== d) continue;
        for (const s of br.segments) add(images.segments[s.variant - 1], s);
        if (br.tip) add(images.tip, br.tip);
      }
      let i = 0;
      for (const [image, mesh] of byImg) layers.push({ key: `d${d}-${i++}`, image, mesh });
    }
    // Main limbs over the branches that sprout from them (and under the trunk).
    const limbImg = new Map<SkImage, Mesh>();
    const addLimb = (img: SkImage | null, s: Strip) => {
      if (!img) return;
      const m = limbImg.get(img) ?? newMesh();
      limbImg.set(img, m);
      addStrip(m, s.points, img, wood, s.flip);
    };
    for (const l of layout.limbs) {
      for (const s of l.pieces) addLimb(images.segments[s.variant - 1], s);
      if (l.tip) addLimb(images.tip, l.tip);
    }
    let k = 0;
    for (const [image, mesh] of limbImg) layers.push({ key: `limb-${k++}`, image, mesh });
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
    // One piece of wood: the trunk carries straight on into the crown limb's curve, so there is
    // no joint at the top; only the fine tip is a separate image.
    const lead = trunk.leader.filter((st) => st.kind !== 'tip').flatMap((st, i) => (i ? st.points.slice(1) : st.points));
    const startY = lead.length ? lead[0].y : -Infinity;
    const path = [...trunk.spine.filter((p) => p.y > startY), ...lead];
    addStrip(m, path, trunkImg, (p, f) => p.t / frac(f) / 2, false, true);
    return m;
  }, [trunk, trunkImg]);

  // The crown limb the trunk curves into, drawn over the trunk's top.
  const leaderLayers = useMemo(() => {
    const byImg = new Map<SkImage, Mesh>();
    for (const st of trunk.leader) {
      if (st.kind !== 'tip') continue; // the rest is drawn as part of the trunk
      const img = images.tip;
      if (!img) continue;
      const m = byImg.get(img) ?? newMesh();
      byImg.set(img, m);
      addStrip(m, st.points, img, wood, st.flip);
    }
    return [...byImg];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trunk, images.tip, images.segments]);

  const leafBatches = useMemo(
    () =>
      byVariant(layout.leaves, images.leaves.length).map((items, i) => {
        const img = images.leaves[i];
        return img && items.length ? { img, ...sprites(items, img, ART_METRICS.leafAnchor) } : null;
      }),
    [layout, images.leaves],
  );
  const clusterBatches = useMemo(
    () =>
      byVariant(layout.clusters, images.clusters.length).map((items, i) => {
        const img = images.clusters[i];
        return img && items.length ? { img, ...sprites(items, img, { x: 64, y: 64 }) } : null;
      }),
    [layout, images.clusters],
  );
  const figBatch = useMemo(() => {
    const all = layout.branches.flatMap((b) => b.figs);
    return images.fig && all.length ? { img: images.fig, ...sprites(all, images.fig, ART_METRICS.figAnchor) } : null;
  }, [layout, images.fig]);

  const g = layout.ground;
  return (
    <Group>
      {/* Loose leaf clusters behind the wood. The branches stay in front, first and foremost. */}
      <Group opacity={GROWTH.foliage.clusterOpacity}>
        {clusterBatches.map((b, i) => b && <Atlas key={`c${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} />)}
      </Group>
      {images.ground && (
        <Image image={images.ground} x={-g.width / 2} y={-g.height * ART_METRICS.groundHorizon} width={g.width} height={g.height} fit="fill" />
      )}
      {roots.map(([img, mesh], i) => (
        <WoodMesh key={`r${i}`} mesh={mesh} image={img} />
      ))}
      {woodLayers.map((l) => (
        <WoodMesh key={l.key} mesh={l.mesh} image={l.image} />
      ))}
      {trunkMesh && trunkImg && <WoodMesh mesh={trunkMesh} image={trunkImg} />}
      {leaderLayers.map(([img, mesh], i) => (
        <WoodMesh key={`lead${i}`} mesh={mesh} image={img} />
      ))}
      {leafBatches.map((b, i) => b && <Atlas key={`l${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} />)}
      {figBatch && <Atlas image={figBatch.img} sprites={figBatch.sprites} transforms={figBatch.transforms} />}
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
  return (
    <Group transform={transform}>
      <SkText x={label.dx} y={label.dy} text={label.text} font={font} color="#3e3024" />
    </Group>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
