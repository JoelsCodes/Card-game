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
    heightPerPathYoung: 24,
    youngPaths: 12,
    heightPerPath: 24,
    /** ...and this much for every entry anywhere on the tree. Height has no cap. */
    heightPerEntry: 1.2,
    /** Trunk above the newest limb, before it curves into the crown limb. */
    topMargin: 34,
    /** The crown limb the trunk curves into at the top: length (grows with the tree), bend in degrees. */
    crownLimbBase: 130,
    crownLimbPerGrowth: 0.08,
    crownLimbBend: 48,
    /** At its top the trunk is still this fraction of its base width (no point, no stub). */
    topFraction: 0.16,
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
    /**
     * Degrees above horizontal where a limb leaves the trunk: random in [angleMin, angleMax] for the
     * first limbs (low, spreading), rising to [angleMinHigh, angleMaxHigh] by limb uprightBy (high,
     * reaching up): together they give a rounded crown.
     */
    angleMin: 14,
    angleMax: 34,
    angleMinHigh: 38,
    angleMaxHigh: 66,
    uprightBy: 7,
    /** Length of a bare new limb, and how much it lengthens per path that sprouts from it. */
    baseLength: 240,
    lengthPerPath: 34,
    /** Limbs keep lengthening slowly as the whole tree grows (every later path), so the crown widens. */
    lengthPerTreePath: 5,
    /** Wood left beyond the outermost path on a limb. */
    tipRoom: 50,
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
    angleMin: 25,
    angleMax: 76,
    /** A path on a limb leaves at the limb's angle plus this many degrees (random in the range). */
    limbOffsetMin: 6,
    limbOffsetMax: 28,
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
    /** Leaf clumps per segment where a branch is fully leafy (outer parts); fewer near the trunk. */
    clumpsPerSegment: 1.8,
    /** Leaves in one clump (min, max). Their stems sit at the wood's edges and fan outward. */
    leavesPerClump: [3, 5] as [number, number],
    /** Distance along the wood from the trunk at which branches become fully leafy. */
    leafyAfter: 220,
    leafSizeMin: 30,
    leafSizeMax: 54,
    /** Leaf clumps around each branch tip. */
    tipClumps: 3,
    /**
     * Background leaf clusters (hand-inked, faded greens) behind the wood: chance per leafy
     * segment, size, opacity. Kept sparse so every branch can be traced from trunk to tip.
     */
    clusterChance: 0.6,
    clusterSizeMin: 100,
    clusterSizeMax: 150,
    clusterOpacity: 0.85,
    /** Size of one leaf clump: branch attach points stay at least attachGap clumps apart. */
    clumpSize: 44,
    attachGap: 1.5,
  },

  view: {
    /** Smallest and largest zoom. */
    minScale: 0.03,
    maxScale: 1.8,
    /** A young tree is shown up to this zoom so it fills the page. */
    firstViewMaxScale: 1.25,
    /** The first view zooms out no further than this. */
    firstViewMinScale: 0.02,
    /**
     * How tall the tree stands on screen in the first view, as a fraction of the screen height,
     * by number of paths (linear between points). Past the last point it keeps growing by
     * heightPerPathAfter per path, beyond the screen: the user pans up to see the top.
     */
    heightOnScreen: [
      [1, 0.3],
      [5, 0.35],
      [30, 0.6],
      [80, 0.9],
    ] as [number, number][],
    heightPerPathAfter: 0.005,
    /** Ground line this far above the bottom of the screen (plus the safe-area inset). */
    groundFromBottom: 56,
    /** Empty paper kept around the tree when panning. */
    margin: 140,
    /** Path names never look smaller on screen than this fraction of their size at 100%. */
    labelMinScreenScale: 0.85,
    /** Labels keep this much empty space around them (screen points) from other labels and wood. */
    labelPadding: 4,
    /** Screen area labels must stay inside: room for the header above and the + button below. */
    labelTopInset: 96,
    labelBottomInset: 96,
  },
};

export type GrowthConfig = typeof GROWTH;
