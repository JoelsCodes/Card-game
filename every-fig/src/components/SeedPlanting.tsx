/**
 * Onboarding animation: a seed drops into the soil, the soil closes over it,
 * and a sprout draws itself upward and unfolds two leaves.
 */
import {
  BlurMask,
  Canvas,
  Group,
  Image,
  Path,
  Skia,
  useImage,
} from '@shopify/react-native-skia';
import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Easing,
  interpolate,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  Extrapolation,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { TREE_ART } from '../tree/art';

const DURATION = 4600;

interface Props {
  width: number;
  height: number;
  onDone?: () => void;
}

export function SeedPlanting({ width, height, onDone }: Props) {
  const t = useSharedValue(0);
  const sway = useSharedValue(0);
  const leafImg = useImage(TREE_ART.leaves[0]);
  const leafImg2 = useImage(TREE_ART.leaves[2]);

  const cx = width / 2;
  const ground = height * 0.72;
  const stemTop = { x: cx + 6, y: ground - height * 0.3 };

  useEffect(() => {
    t.value = withTiming(1, { duration: DURATION, easing: Easing.linear }, (finished) => {
      if (finished && onDone) scheduleOnRN(onDone);
    });
    sway.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        withTiming(-1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
  }, [t, sway, onDone]);

  const paths = useMemo(() => {
    const soil = Skia.PathBuilder.Make();
    soil.moveTo(cx - width * 0.42, ground + 16);
    soil.cubicTo(cx - width * 0.25, ground - 10, cx + width * 0.25, ground - 10, cx + width * 0.42, ground + 16);
    soil.close();
    const groundLine = Skia.PathBuilder.Make();
    groundLine.moveTo(cx - width * 0.4, ground + 14);
    groundLine.cubicTo(cx - width * 0.22, ground - 6, cx + width * 0.2, ground - 7, cx + width * 0.4, ground + 13);
    const seed = Skia.PathBuilder.Make();
    seed.moveTo(0, -11);
    seed.cubicTo(8, -8, 9, 6, 0, 11);
    seed.cubicTo(-9, 6, -8, -8, 0, -11);
    seed.close();
    const stem = Skia.PathBuilder.Make();
    stem.moveTo(cx, ground - 2);
    stem.cubicTo(cx - 10, ground - height * 0.1, cx + 16, ground - height * 0.2, stemTop.x, stemTop.y);
    const mound = Skia.PathBuilder.Make();
    mound.moveTo(cx - 26, ground);
    mound.cubicTo(cx - 12, ground - 14, cx + 12, ground - 14, cx + 26, ground);
    mound.close();
    return { soil: soil.build(), groundLine: groundLine.build(), seed: seed.build(), stem: stem.build(), mound: mound.build() };
  }, [cx, ground, width, height, stemTop.x, stemTop.y]);

  // Phases (fractions of DURATION)
  const seedTransform = useDerivedValue(() => {
    const fall = interpolate(t.value, [0, 0.2], [0, 1], Extrapolation.CLAMP);
    const sink = interpolate(t.value, [0.2, 0.3], [0, 1], Extrapolation.CLAMP);
    const eased = fall * fall;
    const y = interpolate(eased, [0, 1], [-30, ground - 12]) + sink * 14;
    return [{ translateX: cx }, { translateY: y }, { rotate: (1 - fall) * 1.2 + 0.3 }];
  });
  const seedOpacity = useDerivedValue(() => interpolate(t.value, [0.27, 0.33], [1, 0], Extrapolation.CLAMP));
  const moundOpacity = useDerivedValue(() => interpolate(t.value, [0.24, 0.34], [0, 0.9], Extrapolation.CLAMP));
  const stemEnd = useDerivedValue(() => interpolate(t.value, [0.38, 0.78], [0, 1], Extrapolation.CLAMP));
  const leafScale = useDerivedValue(() => interpolate(t.value, [0.66, 0.92], [0, 1], Extrapolation.CLAMP));
  const swayTransform = useDerivedValue(() => [
    { translateX: cx },
    { translateY: ground },
    { rotate: sway.value * 0.025 * leafScale.value },
    { translateX: -cx },
    { translateY: -ground },
  ]);
  const leftLeaf = useDerivedValue(() => [
    { translateX: stemTop.x },
    { translateY: stemTop.y },
    { rotate: -2.5 + sway.value * 0.06 },
    { scale: leafScale.value },
  ]);
  const rightLeaf = useDerivedValue(() => [
    { translateX: stemTop.x },
    { translateY: stemTop.y },
    { rotate: -0.65 - sway.value * 0.06 },
    { scale: leafScale.value },
  ]);

  const leafSize = Math.min(78, width * 0.2);

  return (
    <View style={[styles.wrap, { width, height }]}>
      <Canvas style={{ width, height }}>
        {/* Soil: watercolor wash with an ink ground line */}
        <Path path={paths.soil} color="rgba(150,115,80,0.28)">
          <BlurMask blur={6} style="normal" />
        </Path>
        <Path path={paths.groundLine} style="stroke" strokeWidth={2} color="rgba(52,40,30,0.85)" strokeCap="round" />
        <Group opacity={moundOpacity}>
          <Path path={paths.mound} color="rgba(120,88,60,0.45)">
            <BlurMask blur={2} style="normal" />
          </Path>
        </Group>

        <Group transform={swayTransform}>
          <Path
            path={paths.stem}
            style="stroke"
            strokeWidth={4}
            strokeCap="round"
            color="#4f7a3f"
            start={0}
            end={stemEnd}
          />
          {leafImg && (
            <Group transform={leftLeaf}>
              <Image image={leafImg} x={0} y={-leafSize / 2} width={leafSize} height={leafSize} fit="contain" />
            </Group>
          )}
          {leafImg2 && (
            <Group transform={rightLeaf}>
              <Image image={leafImg2} x={0} y={-leafSize / 2} width={leafSize} height={leafSize} fit="contain" />
            </Group>
          )}
        </Group>

        <Group transform={seedTransform} opacity={seedOpacity}>
          <Path path={paths.seed} color="rgba(140,100,60,0.75)" />
          <Path path={paths.seed} style="stroke" strokeWidth={1.6} color="rgba(52,40,30,0.9)" />
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'center' },
});
