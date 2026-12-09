/**
 * Tree art manifest. Every image the tree draws comes from assets/tree.
 * Real art: put the hand-made pieces in assets/tree/raw/ and run scripts/process-tree-art.js.
 * It writes them to assets/tree/art/ (at 2x and 3x) and lists them in art.generated.ts; each
 * piece without a real version keeps its PLACEHOLDER (assets/tree/*.png, see README.md there).
 *
 * Wood (trunk, segments, tips, roots) is drawn by bending these images along
 * smooth curves, so straight hand-drawn pieces become organic branches.
 * To add or remove a variant, edit the arrays below: nothing else changes.
 */
import { useState } from 'react';
import { useImage, type SkImage } from '@shopify/react-native-skia';
import { PixelRatio, Platform } from 'react-native';
import { REAL_ART } from './art.generated';

const PLACEHOLDER = {
  trunkStages: [
    require('../../assets/tree/trunk_stage_1.png'),
    require('../../assets/tree/trunk_stage_2.png'),
    require('../../assets/tree/trunk_stage_3.png'),
    require('../../assets/tree/trunk_stage_4.png'),
    require('../../assets/tree/trunk_stage_5.png'),
  ],
  segments: [
    require('../../assets/tree/branch_segment_1.png'),
    require('../../assets/tree/branch_segment_2.png'),
    require('../../assets/tree/branch_segment_3.png'),
    require('../../assets/tree/branch_segment_4.png'),
    require('../../assets/tree/branch_segment_5.png'),
    require('../../assets/tree/branch_segment_6.png'),
  ],
  tip: require('../../assets/tree/branch_tip.png'),
  leaves: [
    require('../../assets/tree/leaf_1.png'),
    require('../../assets/tree/leaf_2.png'),
    require('../../assets/tree/leaf_3.png'),
  ],
  /** Loose hand-inked leaf clusters in faded greens, drawn behind the branches. */
  clusters: [
    require('../../assets/tree/foliage_cluster_1.png'),
    require('../../assets/tree/foliage_cluster_2.png'),
    require('../../assets/tree/foliage_cluster_3.png'),
  ],
  /** Grass tufts, drawn at a fixed size along the ground. */
  grass: [
    require('../../assets/tree/grass_1.png'),
    require('../../assets/tree/grass_2.png'),
    require('../../assets/tree/grass_3.png'),
  ],
  fig: require('../../assets/tree/fig.png'),
  ground: require('../../assets/tree/ground.png'),
  paper: require('../../assets/tree/paper_texture.png'),
};

/** Real art where it exists, piece by piece; leaves and figs use all real versions, or else the placeholders. */
export const TREE_ART = {
  trunkStages: PLACEHOLDER.trunkStages.map((p, i) => REAL_ART.trunkStages[i] ?? p),
  segments: PLACEHOLDER.segments.map((p, i) => REAL_ART.segments[i] ?? p),
  tip: REAL_ART.tip ?? PLACEHOLDER.tip,
  /** Seamless bark the wood is drawn from; null = draw the placeholder wood pieces above. */
  bark: REAL_ART.bark,
  leaves: REAL_ART.leaves.length ? REAL_ART.leaves : PLACEHOLDER.leaves,
  clusters: PLACEHOLDER.clusters.map((p, i) => REAL_ART.clusters[i] ?? p),
  grass: PLACEHOLDER.grass.map((p, i) => REAL_ART.grass[i] ?? p),
  /** 1 to 5 fig drawings; each fig's drawing comes from its path's stored seed. */
  figs: REAL_ART.figs.length ? REAL_ART.figs : [PLACEHOLDER.fig],
  ground: REAL_ART.ground ?? PLACEHOLDER.ground,
  paper: REAL_ART.paper ?? PLACEHOLDER.paper,
};

/** Drawing conventions shared with the artist (README.md in assets/tree). */
export const ART_METRICS = {
  /** In segment, tip and root images, the wood is this fraction of the image height. */
  woodFraction: 0.6,
  /** In trunk images, the trunk is this fraction of the image width just above the roots, and at the top. */
  trunkBaseFraction: 0.72,
  trunkTopFraction: 0.36,
  /** Sprite anchors, in image pixels (for 128 px art): leaf stem (left middle), fig stem (top center). */
  leafAnchor: { x: 0, y: 64 },
  figAnchor: { x: 64, y: 4 },
  /** The ground image's horizon (where the trunk stands), as a fraction of its height. */
  groundHorizon: 0.32,
  /** Grass tuft images stand on their bottom center. */
  grassAnchor: { x: 64, y: 124 },
};

/**
 * How often each real leaf drawing is a path's main (or second) leaf, by version: the greens
 * (leaf-1, leaf-2, leaf-5) most, olive leaf-4 now and then, teal leaf-3 rarely. Used only with the
 * real leaves; missing entries count as 1.
 */
const REAL_LEAF_WEIGHTS = [4, 4, 0.6, 1.5, 4];

/** Placeholder leaf clusters are drawn only alongside the placeholder leaves; with real leaves they'd clash. */
export const SHOW_CLUSTERS = REAL_ART.clusters.some((c) => c != null) || !REAL_ART.leaves.length;

export const ART_COUNTS = {
  segmentVariants: TREE_ART.segments.length,
  leafVariants: TREE_ART.leaves.length,
  trunkStages: TREE_ART.trunkStages.length,
  clusterVariants: TREE_ART.clusters.length,
  grassVariants: TREE_ART.grass.length,
  figVariants: TREE_ART.figs.length,
  leafWeights: REAL_ART.leaves.length ? REAL_LEAF_WEIGHTS.slice(0, REAL_ART.leaves.length) : undefined,
};

export interface TreeImages {
  trunk: (SkImage | null)[];
  segments: (SkImage | null)[];
  tip: SkImage | null;
  /** The bark tile, or null while it loads or if it failed (see barkFailed). */
  bark: SkImage | null;
  /** True when there is no bark art, or it failed to load: the placeholder wood is drawn instead. */
  barkFailed: boolean;
  leaves: (SkImage | null)[];
  clusters: (SkImage | null)[];
  grass: (SkImage | null)[];
  figs: (SkImage | null)[];
  ground: SkImage | null;
  paper: SkImage | null;
}

/**
 * The image file for this screen's density. Phones get it from React Native (name@2x.png or
 * name@3x.png). On the web Skia always asks for the plain name (a 2x copy), so pick the @3x file
 * there on 3x screens. Images without density versions (the placeholders) are left alone.
 */
function forScreen<T>(src: T): T | string {
  if (Platform.OS !== 'web' || PixelRatio.get() <= 2) return src;
  // The web build turns each image into { uri } and ships name@2x/@3x next to it (same hash).
  const uri = (src as { uri?: unknown } | null)?.uri;
  if (typeof uri !== 'string' || !uri.includes('/tree/art/')) return src; // placeholders have no @3x
  return uri.replace(/\.png$/, '@3x.png');
}

/* eslint-disable react-hooks/rules-of-hooks -- fixed-length arrays, same order every render */
export function useTreeImages(): TreeImages {
  const [barkError, setBarkError] = useState(false);
  const bark = useImage(TREE_ART.bark, () => setBarkError(true));
  return {
    trunk: TREE_ART.trunkStages.map((src) => useImage(src)),
    segments: TREE_ART.segments.map((src) => useImage(src)),
    tip: useImage(TREE_ART.tip),
    bark,
    barkFailed: !TREE_ART.bark || barkError,
    leaves: TREE_ART.leaves.map((src) => useImage(forScreen(src))),
    clusters: TREE_ART.clusters.map((src) => useImage(src)),
    grass: TREE_ART.grass.map((src) => useImage(forScreen(src))),
    figs: TREE_ART.figs.map((src) => useImage(forScreen(src))),
    ground: useImage(TREE_ART.ground),
    paper: useImage(TREE_ART.paper),
  };
}
