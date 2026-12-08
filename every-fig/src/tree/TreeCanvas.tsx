/**
 * The storybook tree, drawn with Skia from the assets in assets/tree.
 * Drag to follow branches past the screen edge, pinch to zoom, tap a branch to open it.
 */
import {
  Canvas,
  Group,
  Image,
  ImageShader,
  Rect,
  Text as SkText,
  useFont,
  type SkFont,
  type SkImage,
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
import { useDerivedValue, useSharedValue, withDecay, withTiming, Easing } from 'react-native-reanimated';
import { GROWTH } from '../config/growth';
import type { Branch, EntrySegment } from '../types';
import { ART_COUNTS, ART_METRICS, useTreeImages, type TreeImages } from './art';
import { hitTestBranch, layoutTree, type BranchGeom, type SegmentGeom, type SpriteGeom, type TreeLayout } from './layout';

interface Props {
  branches: Branch[];
  segments: EntrySegment[];
  onBranchPress?: (branchId: string) => void;
  /** When this changes, the view glides to that branch's tip (e.g. right after adding to it). */
  focus?: { branchId: string; at: number } | null;
  /** Extra space at the bottom of the screen that UI covers (tab bar, buttons). */
  bottomInset?: number;
}

const LABEL_FONT = require('@expo-google-fonts/eb-garamond/400Regular_Italic/EBGaramond_400Regular_Italic.ttf');

export function TreeCanvas({ branches, segments, onBranchPress, focus, bottomInset = 0 }: Props) {
  const images = useTreeImages();
  const font = useFont(LABEL_FONT, 17);
  const layout = useMemo(() => layoutTree(branches, segments, ART_COUNTS), [branches, segments]);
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
      // First view: the whole tree if it fits; otherwise its crown, where the newest branches grow.
      const top = 130; // room for the header
      const tb = layout.treeBounds;
      const treeW = Math.max(-tb.minX, tb.maxX) * 2;
      const treeH = tb.maxY - tb.minY;
      const room = size.h - bottomInset - top;
      const fit = Math.min((size.w - 24) / treeW, room / treeH);
      const s = Math.min(GROWTH.view.firstViewMaxScale, Math.max(GROWTH.view.minScale, fit));
      scale.value = s;
      tx.value = size.w / 2;
      // Fits: center it in the space under the header. Too tall: show the crown, where new branches grow.
      ty.value = fit >= s ? top + (room - treeH * s) / 2 - tb.minY * s : top - tb.minY * s;
      placed.value = true;
    }
  }, [layout, size, bottomInset, bounds, placed, scale, tx, ty]);

  // Glide to a branch tip when asked (once per request).
  const handledFocus = useRef(0);
  useEffect(() => {
    if (!focus || !size.w || handledFocus.current === focus.at) return;
    const br = layout.branches.find((b) => b.id === focus.branchId);
    const end = br?.tip ?? br?.segments[br.segments.length - 1];
    if (!end) return;
    const s = scale.value;
    const targetX = clampAxis(size.w * (br!.side < 0 ? 0.62 : 0.38) - end.x1 * s, bounds.value.minX, bounds.value.maxX, size.w, s);
    const targetY = clampAxis(size.h * 0.45 - end.y1 * s, bounds.value.minY, bounds.value.maxY, size.h, s);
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
      // Zoom around the fingers.
      const k = next / old;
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

  const transform = useDerivedValue(() => [
    { translateX: tx.value },
    { translateY: ty.value },
    { scale: scale.value },
  ]);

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
              <TreeDrawing layout={layout} images={images} font={font} />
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
  const lo = viewport - max * s; // right/bottom edge of content at the viewport edge
  const hi = -min * s; // left/top edge of content at 0
  return lo <= hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
}

function clampAxis(v: number, min: number, max: number, viewport: number, s: number): number {
  'worklet';
  const [lo, hi] = axisRange(min, max, viewport, s);
  return Math.min(hi, Math.max(lo, v));
}

/** Static drawing of the whole tree in world coordinates. Memoized: panning doesn't re-render it. */
const TreeDrawing = memo(function TreeDrawing({
  layout,
  images,
  font,
}: {
  layout: TreeLayout;
  images: TreeImages;
  font: SkFont | null;
}) {
  const { trunk } = layout;
  const trunkImg = images.trunk[trunk.stage - 1];
  const trunkW = trunk.baseWidth / ART_METRICS.trunkBaseFraction;

  return (
    <Group>
      {/* Branches go behind the trunk so they appear to grow out of it. */}
      {layout.branches.map((br) => (
        <BranchWood key={br.id} br={br} images={images} />
      ))}
      {trunkImg && (
        <Image
          image={trunkImg}
          x={-trunkW / 2}
          y={-trunk.height}
          width={trunkW}
          height={trunk.height + ART_METRICS.trunkBelowGround}
          fit="fill"
        />
      )}
      {/* The leader: the trunk's own growing tip. */}
      {images.tip && (
        <Wood
          image={images.tip}
          seg={{
            entryId: '',
            x0: 0,
            y0: -trunk.height + 2,
            x1: 0,
            y1: -trunk.height - trunk.topWidth * 2.4,
            angle: -Math.PI / 2,
            length: trunk.topWidth * 2.4,
            thickness: trunk.topWidth,
            variant: 1,
            flip: false,
          }}
          overlap={1}
        />
      )}
      {layout.crownLeaves.map((l, i) => (
        <Leaf key={`c${i}`} leaf={l} images={images} />
      ))}
      {layout.branches.map((br) => (
        <BranchFoliage key={br.id} br={br} images={images} font={font} />
      ))}
    </Group>
  );
});

function Wood({ image, seg, overlap }: { image: SkImage; seg: SegmentGeom; overlap: number }) {
  const h = seg.thickness / ART_METRICS.woodFraction;
  const len = seg.length * overlap;
  return (
    <Group transform={[{ translateX: seg.x0 }, { translateY: seg.y0 }, { rotate: seg.angle }, { scaleY: seg.flip ? -1 : 1 }]}>
      <Image image={image} x={-(len - seg.length) / 2} y={-h / 2} width={len} height={h} fit="fill" />
    </Group>
  );
}

const BranchWood = memo(function BranchWood({ br, images }: { br: BranchGeom; images: TreeImages }) {
  return (
    <Group>
      {br.segments.map((s) => {
        const img = images.segments[s.variant - 1];
        return img ? <Wood key={s.entryId} image={img} seg={s} overlap={ART_METRICS.segmentOverlap} /> : null;
      })}
      {br.tip && images.tip && <Wood image={images.tip} seg={br.tip} overlap={1.02} />}
    </Group>
  );
});

function Leaf({ leaf, images }: { leaf: SpriteGeom; images: TreeImages }) {
  const img = images.leaves[leaf.variant - 1];
  if (!img) return null;
  return (
    <Group transform={[{ translateX: leaf.x }, { translateY: leaf.y }, { rotate: leaf.angle }]}>
      <Image image={img} x={0} y={-leaf.size / 2} width={leaf.size} height={leaf.size} fit="contain" />
    </Group>
  );
}

const BranchFoliage = memo(function BranchFoliage({
  br,
  images,
  font,
}: {
  br: BranchGeom;
  images: TreeImages;
  font: SkFont | null;
}) {
  const title = br.title.length > 30 ? br.title.slice(0, 29).trimEnd() + '…' : br.title;
  const labelW = font ? font.getTextWidth(title) : 0;
  return (
    <Group>
      {br.leaves.map((l, i) => (
        <Leaf key={i} leaf={l} images={images} />
      ))}
      {images.fig &&
        br.figs.map((f, i) => (
          <Group key={`f${i}`} transform={[{ translateX: f.x }, { translateY: f.y }, { rotate: f.angle }]}>
            <Image image={images.fig!} x={-f.size / 2} y={-f.size * 0.08} width={f.size} height={f.size} fit="contain" />
          </Group>
        ))}
      {font && (
        <SkText
          x={br.label.align === 'left' ? br.label.x : br.label.x - labelW}
          y={br.label.y}
          text={title}
          font={font}
          color="#4a3a2c"
        />
      )}
    </Group>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
