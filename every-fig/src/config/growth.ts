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
    /** Bare trunk below the first path or limb. */
    groundClearance: 130,
    /**
     * The trunk grows taller with every path: heightPerPathYoung for each of the first youngPaths
     * (when paths still come straight off the trunk), then heightPerPath each (room for new limbs),
     */
    heightPerPathYoung: 34,
    youngPaths: 12,
    heightPerPath: 13,
    /** ...and this much for every entry anywhere on the tree. Height has no cap. */
    heightPerEntry: 1.2,
    /** Trunk above the newest limb. */
    topMargin: 70,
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
    /** Gentle S-curve of the trunk: amplitude and wavelength in tree points (fixed, so nothing shifts as it grows). */
    swayAmplitude: 30,
    swayWavelength: 1700,
    /** Roots spreading over the ground: young tree / mature tree. */
    rootsYoung: 3,
    rootsMature: 7,
  },

  limb: {
    /** The trunk grows a new main limb on its own every this many paths (random in the range). */
    everyMin: 8,
    everyMax: 10,
    /** Degrees above horizontal where a limb leaves the trunk (random in the range). */
    angleMin: 22,
    angleMax: 62,
    /** Length of a bare new limb, and how much it lengthens per path that sprouts from it. */
    baseLength: 240,
    lengthPerPath: 34,
    /** Thickness: tip, plus extra at the base, plus what the paths on it carry (pipe model). */
    tipThickness: 7,
    baseExtra: 14,
    /** Gentle bends: degrees of wander, and the length of one drawn step. */
    wave: 12,
    stepLength: 22,
    /** Paths sprout no closer to the trunk than this fraction of the limb. */
    attachMin: 0.3,
  },

  branch: {
    /** Base length of one segment (one entry), before the 85-115% random scale. */
    segmentLength: 96,
    /** Wood thickness: tip + perSqrtEntry * sqrt(entries still to come beyond this point, forks included). */
    tipThickness: 5,
    thicknessPerSqrtEntry: 8,
    /** A new path's starting direction, degrees above outward-horizontal (random in the range). */
    angleMin: 18,
    angleMax: 70,
    /** Each branch wanders in a slow wave of this many degrees (random between min and max). */
    waveMin: 18,
    waveMax: 46,
    /** How strongly a branch returns to its preferred direction each segment (0..1). */
    pull: 0.35,
    /** Never point lower than minAngle or curl back further than maxAngle (90 = straight up). */
    minAngle: -28,
    maxAngle: 132,
    /** A sub-path forks off its parent at this many degrees (random in the range), sometimes downward. */
    forkAngleMin: 26,
    forkAngleMax: 52,
    forkDownChance: 0.25,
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
    /**
     * Path names fade in from labelFadeOutScale to that + labelFadeRange zoom. The more paths,
     * the further you zoom in before names show (they would pile up): + labelFadePerPath each, capped.
     */
    labelFadeOutScale: 0.12,
    labelFadeRange: 0.1,
    labelFadePerPath: 0.006,
    labelFadeMax: 0.6,
  },
};

export type GrowthConfig = typeof GROWTH;
