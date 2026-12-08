/**
 * Every tunable number for how the tree grows lives here.
 * Units are "tree points" (1 point = 1 screen point at zoom 1). Angles are degrees.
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
    /** Bare trunk below the first branch on a young tree. */
    groundClearance: 130,
    /** A bigger tree keeps a taller bare trunk: this fraction of the branch zone is added below it. */
    bareFraction: 0.2,
    /** The trunk grows this much taller for every branch that grows from it (room for each new one). */
    spacingPerBranch: 34,
    /** ...and this much for every entry anywhere on the tree. Height has no cap. */
    heightPerEntry: 2,
    /** Trunk above the highest branch. */
    topMargin: 60,
    /** Base width for a new tree and at maturity (more branches = thicker). */
    minWidth: 26,
    matureWidth: 130,
    /** Branch count (all branches, forks included) at which the tree looks mature. */
    matureBranches: 30,
    /** Past maturity the trunk keeps thickening, no cap: + matureWidth * this * ((n - mature) / mature) ^ 0.8 */
    widthGrowthAfterMature: 0.5,
    /** The trunk is also always at least this times the combined thickness of the limbs it carries. */
    pipeFactor: 1.1,
    /** Which trunk image to use: the stage index is the last threshold <= branch count. */
    stageThresholds: [0, 4, 10, 18, 30],
    /** Gentle S-curve of the trunk, in trunk widths. */
    sway: 0.45,
    /** Roots spreading over the ground: young tree / mature tree. */
    rootsYoung: 3,
    rootsMature: 7,
  },

  branch: {
    /** Base length of one segment (one entry), before the 85-115% random scale. */
    segmentLength: 96,
    /** Wood thickness: tip + perSqrtEntry * sqrt(entries still to come beyond this point, forks included). */
    tipThickness: 5,
    thicknessPerSqrtEntry: 8,
    /** Preferred direction above outward-horizontal: low branches / high branches, plus a random spread. */
    riseLow: 16,
    riseHigh: 72,
    riseJitter: 28,
    /** Each branch wanders in a slow wave of this many degrees (random between min and max). */
    waveMin: 18,
    waveMax: 46,
    /** How strongly a branch returns to its preferred direction each segment (0..1). */
    pull: 0.35,
    /** Never point lower than minAngle or curl back further than maxAngle (90 = straight up). */
    minAngle: -28,
    maxAngle: 132,
    /** A fork leaves its parent at about this angle. */
    forkAngle: 40,
    forkJitter: 16,
    /** Chance a branch ends in a whimsical curl (else a plain tapering tip). */
    curlChance: 0.75,
    tipLength: 70,
    /** Smoothness: points per segment along the curve. */
    subSteps: 6,
  },

  foliage: {
    /** Leaves per segment where a branch is fully leafy (outer parts); fewer near the trunk. */
    leavesPerSegment: 7,
    /** Distance along the wood from the trunk at which branches become fully leafy. */
    leafyAfter: 220,
    leafSizeMin: 20,
    leafSizeMax: 36,
    /** Leaves fanned around each branch tip. */
    tipLeaves: 7,
    /** Soft watercolor washes behind the wood: chance per leafy segment, size, opacity. */
    washChance: 0.9,
    washSizeMin: 170,
    washSizeMax: 290,
    washOpacity: 0.8,
  },

  view: {
    /** Smallest and largest zoom. */
    minScale: 0.03,
    maxScale: 1.8,
    /** A young tree is shown up to this zoom so it fills the page. */
    firstViewMaxScale: 1.25,
    /** The first view shows the whole tree, zooming out no further than this. */
    firstViewMinScale: 0.04,
    /** Empty paper kept around the tree when panning. */
    margin: 140,
    /** Path names never look smaller on screen than this fraction of their size at 100%. */
    labelMinScreenScale: 0.85,
    /** Path names fade out between these zoom levels (too many to read when zoomed far out). */
    labelFadeOutScale: 0.14,
    labelFadeInScale: 0.22,
  },
};

export type GrowthConfig = typeof GROWTH;
