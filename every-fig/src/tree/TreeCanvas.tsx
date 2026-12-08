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
import { Extrapolation, interpolate, useDerivedValue, useSharedValue, withDecay, withTiming, Easing, type SharedValue } from 'react-native-reanimated';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment, Limb } from '../types';
import { ART_COUNTS, ART_METRICS, useTreeImages, type TreeImages } from './art';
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

const LABEL_FONT = require('@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf');

export function TreeCanvas({ limbs, branches, segments, onBranchPress, focus, bottomInset = 0 }: Props) {
  const images = useTreeImages();
  const font = useFont(LABEL_FONT, 17);
  const layout = useMemo(() => layoutTree({ limbs, branches, segments }, ART_COUNTS), [limbs, branches, segments]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);
  // Pan limits in world units, read by the gesture worklets.
  const bounds = useSharedValue({ minX: 0, maxX: 0, minY: 0, maxY: 0, w: 0, h: 0 });
  const placed = useSharedValue(false);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  }, []);

  // Keep the pan limits in step with the tree, and place the camera the first time.
  useEffect(() => {
    if (!size.w || !size.h) return;
    const m = GROWTH.view.margin;
    const b = layout.bounds;
    bounds.value = { minX: b.minX - m, maxX: b.maxX + m, minY: b.minY - m, maxY: b.maxY + bottomInset / 0.6, w: size.w, h: size.h };
    if (!placed.value) {
      // First view: the whole tree if it fits; otherwise its top, where the newest branches grow.
      const top = 130; // room for the header
      const tb = layout.treeBounds;
      const treeW = Math.max(-tb.minX, tb.maxX) * 2;
      const treeH = tb.maxY - tb.minY;
      const room = size.h - bottomInset - top;
      const fit = Math.min((size.w - 24) / treeW, room / treeH);
      const s = Math.min(GROWTH.view.firstViewMaxScale, Math.max(GROWTH.view.firstViewMinScale, fit));
      scale.value = s;
      tx.value = size.w / 2;
      ty.value = fit >= s ? top + (room - treeH * s) / 2 - tb.minY * s : top - tb.minY * s;
      placed.value = true;
    }
  }, [layout, size, bottomInset, bounds, placed, scale, tx, ty]);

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
    ty.value = withTiming(targetY, cfg);
  }, [focus, layout, size, scale, tx, ty, bounds]);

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
      ty.value = withDecay({ velocity: e.velocityY, clamp: axisRange(b.minY, b.maxY, b.h, s) });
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
  });

  const handleTap = useCallback(
    (x: number, y: number) => {
      const s = scale.value;
      const id = hitTestBranch(layout, (x - tx.value) / s, (y - ty.value) / s, 18 / s);
      if (id) onBranchPress?.(id);
    },
    [layout, onBranchPress, scale, tx, ty],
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
              <TreeDrawing layout={layout} images={images} font={font} scale={scale} />
            </Group>
          </Canvas>
        </View>
      </GestureDetector>
    </View>
  );
}

/** Allowed translate range for one axis, so the tree can't be dragged out of view. */
function axisRange(min: number, max: number, viewport: number, s: number): [number, number] {
  'worklet';
  const lo = viewport - max * s;
  const hi = -min * s;
  return lo <= hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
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
function addStrip(mesh: Mesh, pts: SpinePoint[], img: SkImage, halfWidth: (p: SpinePoint) => number, flip: boolean, uAcross = false) {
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
    const w = halfWidth(p);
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
  font,
  scale,
}: {
  layout: TreeLayout;
  images: TreeImages;
  font: SkFont | null;
  scale: SharedValue<number>;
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
    const half = trunk.baseWidth / ART_METRICS.trunkBaseFraction / 2;
    addStrip(m, trunk.spine, trunkImg, () => half, false, true);
    return m;
  }, [trunk, trunkImg]);

  const leaderMesh = useMemo(() => {
    if (!images.tip || !trunk.leader) return null;
    const m = newMesh();
    addStrip(m, trunk.leader.points, images.tip, wood, false);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trunk, images.tip]);

  const leafBatches = useMemo(
    () =>
      byVariant(layout.leaves, images.leaves.length).map((items, i) => {
        const img = images.leaves[i];
        return img && items.length ? { img, ...sprites(items, img, ART_METRICS.leafAnchor) } : null;
      }),
    [layout, images.leaves],
  );
  const washBatches = useMemo(
    () =>
      byVariant(layout.washes, images.washes.length).map((items, i) => {
        const img = images.washes[i];
        return img && items.length ? { img, ...sprites(items, img, { x: 64, y: 64 }) } : null;
      }),
    [layout, images.washes],
  );
  const figBatch = useMemo(() => {
    const all = layout.branches.flatMap((b) => b.figs);
    return images.fig && all.length ? { img: images.fig, ...sprites(all, images.fig, ART_METRICS.figAnchor) } : null;
  }, [layout, images.fig]);

  const g = layout.ground;
  const V = GROWTH.view;
  const fadeOut = Math.min(V.labelFadeMax, V.labelFadeOutScale + V.labelFadePerPath * layout.branches.length);
  const fade: [number, number] = [fadeOut, fadeOut + V.labelFadeRange];
  return (
    <Group>
      {/* Soft green air behind the crown. The branches stay in front, first and foremost. */}
      <Group opacity={GROWTH.foliage.washOpacity}>
        {washBatches.map((b, i) => b && <Atlas key={`w${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} />)}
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
      {leaderMesh && images.tip && <WoodMesh mesh={leaderMesh} image={images.tip} />}
      {leafBatches.map((b, i) => b && <Atlas key={`l${i}`} image={b.img} sprites={b.sprites} transforms={b.transforms} />)}
      {figBatch && <Atlas image={figBatch.img} sprites={figBatch.sprites} transforms={figBatch.transforms} />}
      <Group>{font && layout.branches.map((br) => <Label key={br.id} title={br.title} label={br.label} font={font} scale={scale} fade={fade} />)}</Group>
    </Group>
  );
});

/**
 * A path's name. Kept readable on screen when zoomed out (it grows in world units),
 * and faded away when zoomed so far out that names would pile up.
 */
function Label({
  title,
  label,
  font,
  scale,
  fade,
}: {
  title: string;
  label: { x: number; y: number; align: 'left' | 'right' };
  font: SkFont;
  scale: SharedValue<number>;
  /** Zoom at which the name is gone, and fully shown. */
  fade: [number, number];
}) {
  const text = title.length > 30 ? title.slice(0, 29).trimEnd() + '…' : title;
  const w = font.getTextWidth(text);
  const { x, y } = label;
  const V = GROWTH.view;
  const transform = useDerivedValue(() => {
    const k = Math.max(1, V.labelMinScreenScale / scale.value);
    return [{ translateX: x }, { translateY: y }, { scale: k }, { translateX: -x }, { translateY: -y }];
  });
  const opacity = useDerivedValue(() =>
    interpolate(scale.value, fade, [0, 1], Extrapolation.CLAMP),
  );
  return (
    <Group transform={transform} opacity={opacity}>
      <SkText x={label.align === 'left' ? x : x - w} y={y} text={text} font={font} color="#4a3a2c" />
    </Group>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
