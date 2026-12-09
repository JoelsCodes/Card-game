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
    /**
     * Where the trunk splits into its main limbs: forkRatio x the crown's height above it (at
     * least forkBase), plus forkPerPath for every path and forkPerEntry for every entry. No cap.
     */
    forkBase: 110,
    forkPerPath: 1,
    forkPerEntry: 0.3,
    /** The trunk below the fork is this times the crown's height above it (0.5: the split is a third of the way up). */
    forkRatio: 0.5,
    /** Paths made before the split (old trees) sprout no lower than this. */
    groundClearance: 70,
    /** At the split the trunk is still at least this fraction of its base width. */
    topFraction: 0.5,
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
    /** Roots spreading over the ground: young tree / mature tree (more roots, not bigger ones). */
    rootsYoung: 3,
    rootsMature: 9,
    /** Root length (random in the range) and thickest point: fixed sizes, like leaves and grass. */
    rootLengthMin: 70,
    rootLengthMax: 150,
    rootMaxThickness: 26,
  },

  limb: {
    /**
     * The trunk splits into mainMin..mainMax main limbs (per tree, from its id): two with the
     * first path, then one more every everyMin..everyMax paths. After that, a side limb grows
     * from a main limb on the same schedule.
     */
    mainMin: 3,
    mainMax: 4,
    everyMin: 8,
    everyMax: 10,
    /** Degrees above outward-horizontal: the first two main limbs, the upright third, the wide fourth. */
    pairAngleMin: 54,
    pairAngleMax: 66,
    uprightAngleMin: 72,
    uprightAngleMax: 80,
    wideAngleMin: 38,
    wideAngleMax: 48,
    /**
     * A main limb's length: base, plus this much per path or side limb that grows from it, plus a
     * little per path and per entry anywhere on the tree since it grew (so it never stops growing).
     */
    mainBaseLength: 200,
    mainLengthPerOwn: 52,
    mainLengthPerPath: 3,
    mainLengthPerEntry: 0.6,
    /** Main limbs leave the fork steeper by mainLift degrees and spread out by mainSpread degrees at their far end. */
    mainLift: 16,
    mainSpread: 8,
    mainSpreadOver: 1100,
    /** Main limb thickness: tip, plus extra toward the fork, plus what grows from it (pipe model). */
    mainTipThickness: 9,
    mainBaseExtra: 26,
    /** Paths sprout no closer to the fork than this fraction of a main limb. */
    mainAttachMin: 0.22,
    /** Side limbs: degrees above outward-horizontal (random in the range). */
    angleMin: 24,
    angleMax: 48,
    /** Length of a bare new side limb, and how much it lengthens per path that sprouts from it. */
    baseLength: 200,
    lengthPerPath: 30,
    /** Side limbs keep lengthening slowly as the whole tree grows (every later path). */
    lengthPerTreePath: 4,
    /** Where along its main limb a side limb grows (fraction of the main limb's length then). */
    sideAtMin: 0.35,
    sideAtMax: 0.8,
    /** Wood left beyond the outermost path on a limb. */
    tipRoom: 50,
    /** Side limb thickness: tip, plus extra at the base, plus what the paths on it carry (pipe model). */
    tipThickness: 7,
    baseExtra: 14,
    /**
     * Pipe model for limbs: a limb is pipeFactor x the combined thickness (root of the sum of
     * squares) of what grows from it beyond each point; the fork is forkPipeFactor x its main limbs.
     * Below 1 because limbs are wood, not every leaf's water: keeps big trees from turning stout.
     */
    pipeFactor: 0.5,
    forkPipeFactor: 0.65,
    /** Gentle bends: degrees of wander, and the length of one drawn step. */
    wave: 10,
    stepLength: 22,
    /** Paths sprout no closer to a side limb's base than this fraction of it. */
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
    angleMax: 76,
    /** A path on a main limb leaves this many degrees flatter than the limb (random in the range; below 0 = steeper)... */
    mainOffsetMin: -14,
    mainOffsetMax: 26,
    /** This share of paths off main limbs grow up and inward (steeply, inward angle in the range) to fill the crown's middle. */
    inwardChance: 0.3,
    inwardAngleMin: 58,
    inwardAngleMax: 76,
    /** ...and on a side limb, this many degrees steeper. */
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

  ground: {
    /** The ground patch is at least this wide, and widens with the trunk (widthPerTrunk x its base width). */
    minWidth: 520,
    widthPerTrunk: 5,
    /** One grass tuft per this much ground width; tufts are a fixed size (min, max). */
    tuftEvery: 40,
    tuftSizeMin: 34,
    tuftSizeMax: 56,
  },

  view: {
    /** Smallest and largest zoom. */
    minScale: 0.03,
    maxScale: 1.8,
    /**
     * "Whole tree" never zooms out further than this (leaves stay about 7 points on screen). A tree
     * too big to fit at this scale opens with its ground just above the buttons and is panned.
     */
    wholeMinScale: 0.16,
    /**
     * The tree is drawn at one fixed scale (tree points to screen points) at every size: leaves,
     * grass and roots stay the same size on screen and only the tree itself grows. The view opens
     * here; a big tree reaches past the screen and is panned (or pinched, or "whole tree").
     */
    scale: 0.45,
    /** The base of the tree (with the grass) sits this far above the bottom of the screen (+ safe area). */
    groundFromBottom: 118,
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
