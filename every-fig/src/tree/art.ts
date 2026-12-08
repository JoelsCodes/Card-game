/**
 * Tree art manifest. Every image the tree draws comes from assets/tree.
 * The files there now are PLACEHOLDERS (see assets/tree/README.md and
 * placeholders.json); drop in the hand-drawn art with the same names.
 *
 * To add or remove a variant, edit the arrays below: the layout picks
 * variants by count, so nothing else needs to change.
 */
import { useImage, type SkImage } from '@shopify/react-native-skia';

export const TREE_ART = {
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
  fig: require('../../assets/tree/fig.png'),
  paper: require('../../assets/tree/paper_texture.png'),
};

/** Drawing conventions shared with the artist (README.md in assets/tree). */
export const ART_METRICS = {
  /** In segment and tip images, the wood is this fraction of the image height. */
  woodFraction: 0.6,
  /** Segments are drawn this much longer than their step so joins overlap. */
  segmentOverlap: 1.06,
  /** In trunk images, the trunk is this fraction of the image width just above the roots. */
  trunkBaseFraction: 0.72,
  /** And extends this far below the ground line, in points. */
  trunkBelowGround: 18,
};

export const ART_COUNTS = {
  segmentVariants: TREE_ART.segments.length,
  leafVariants: TREE_ART.leaves.length,
  trunkStages: TREE_ART.trunkStages.length,
};

export interface TreeImages {
  trunk: (SkImage | null)[];
  segments: (SkImage | null)[];
  tip: SkImage | null;
  leaves: (SkImage | null)[];
  fig: SkImage | null;
  paper: SkImage | null;
}

/* eslint-disable react-hooks/rules-of-hooks -- fixed-length arrays, same order every render */
export function useTreeImages(): TreeImages {
  return {
    trunk: TREE_ART.trunkStages.map((src) => useImage(src)),
    segments: TREE_ART.segments.map((src) => useImage(src)),
    tip: useImage(TREE_ART.tip),
    leaves: TREE_ART.leaves.map((src) => useImage(src)),
    fig: useImage(TREE_ART.fig),
    paper: useImage(TREE_ART.paper),
  };
}
