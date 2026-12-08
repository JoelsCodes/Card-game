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
import { useImage, type SkImage } from '@shopify/react-native-skia';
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

export const ART_COUNTS = {
  segmentVariants: TREE_ART.segments.length,
  leafVariants: TREE_ART.leaves.length,
  trunkStages: TREE_ART.trunkStages.length,
  clusterVariants: TREE_ART.clusters.length,
  grassVariants: TREE_ART.grass.length,
  figVariants: TREE_ART.figs.length,
};

export interface TreeImages {
  trunk: (SkImage | null)[];
  segments: (SkImage | null)[];
  tip: SkImage | null;
  leaves: (SkImage | null)[];
  clusters: (SkImage | null)[];
  grass: (SkImage | null)[];
  figs: (SkImage | null)[];
  ground: SkImage | null;
  paper: SkImage | null;
}

/* eslint-disable react-hooks/rules-of-hooks -- fixed-length arrays, same order every render */
export function useTreeImages(): TreeImages {
  return {
    trunk: TREE_ART.trunkStages.map((src) => useImage(src)),
    segments: TREE_ART.segments.map((src) => useImage(src)),
    tip: useImage(TREE_ART.tip),
    leaves: TREE_ART.leaves.map((src) => useImage(src)),
    clusters: TREE_ART.clusters.map((src) => useImage(src)),
    grass: TREE_ART.grass.map((src) => useImage(src)),
    figs: TREE_ART.figs.map((src) => useImage(src)),
    ground: useImage(TREE_ART.ground),
    paper: useImage(TREE_ART.paper),
  };
}
