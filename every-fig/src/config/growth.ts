/**
 * Every tunable number for how the tree grows lives here.
 * Units are "tree points" (1 point = 1 screen point at zoom 1).
 */
export const GROWTH = {
  figs: {
    /** A branch bears its first fig once it has this many entries. */
    minEntries: 5,
    /**
     * "Over time": the entries must span at least this many days (first to last).
     * 0 = no time requirement. Raise it to reward coming back on different days.
     */
    minDaysSpan: 0,
    /** One more fig for every N entries beyond minEntries. */
    entriesPerExtraFig: 3,
    maxFigsPerBranch: 9,
  },

  trunk: {
    /** Height of a brand-new tree (just a few branches). */
    baseHeight: 300,
    /** Extra height for every entry anywhere on the tree. */
    heightPerEntry: 2.5,
    /** Vertical room reserved per branch so branches never crowd. */
    heightPerBranch: 40,
    /** Trunk width at the base for a new tree and a mature one. */
    minWidth: 24,
    matureWidth: 128,
    /** Branch count at which the trunk looks fully mature. */
    matureBranches: 30,
    /** Which trunk image to use: the stage index is the last threshold <= branch count. */
    stageThresholds: [0, 4, 10, 18, 30],
    /** Lowest / highest branch attachment, as a fraction of trunk height. */
    lowestBranch: 0.24,
    highestBranch: 0.9,
  },

  branch: {
    /** Base length of one segment (one entry), before the 85-115% random scale. */
    segmentLength: 104,
    /** Thickness of a branch where it leaves the trunk, and at its tip. */
    baseThickness: 20,
    tipThickness: 7,
    /** Thickness loses this fraction per segment until it reaches tipThickness. */
    taperPerSegment: 0.06,
    /** Starting upward tilt of a branch (degrees above horizontal): low branches / high branches. */
    startRise: 16,
    startRiseTop: 46,
    /** Branches level out toward this tilt as they grow, so long ones run sideways (low / high). */
    settleRise: 2,
    settleRiseTop: 20,
    /** Long branches arc gently upward toward the tip: degrees per segment, and the cap. */
    upturnPerSegment: 1.2,
    maxUpturn: 14,
    /** How fast they level out (0..1 per segment). */
    settleRate: 0.22,
    /** Never bend further than this from horizontal (degrees, up or down). */
    maxTilt: 40,
    /** Leaves: chance that a segment carries a leaf cluster. */
    leafChance: 0.75,
    tipLength: 46,
  },

  view: {
    /** Smallest and largest zoom. */
    minScale: 0.45,
    maxScale: 1.6,
    /** A young tree is shown up to this zoom so it fills the page. */
    firstViewMaxScale: 1.25,
    /** Empty paper kept around the tree when panning. */
    margin: 140,
  },
};

export type GrowthConfig = typeof GROWTH;
