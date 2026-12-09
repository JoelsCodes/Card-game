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
     * Trunk first: own path number k (oldest first) sprouts from the trunk at height
     * firstSlot + k * slotStep, sides alternating, so branches on the same side are 2 * slotStep
     * apart. The trunk reaches `leader` above the newest path and grows taller with each new one.
     */
    firstSlot: 120,
    slotStep: 40,
    leader: 110,
    /**
     * Soft cap: base width = maxWidth - (maxWidth - minWidth) * e^(-paths / widthTau): quick while
     * young, slower later, levelling off at maxWidth (about half the screen width in the close-up).
     */
    maxWidth: 420,
    widthTau: 98,
    /** Branches start this fraction of the way to the trunk's outer edge (just under 1: a hair inside the bark, no gap). */
    barkInset: 0.97,
    /** At its top the trunk is still this fraction of its base width (where it splits into the crown). */
    crownFraction: 0.24,
    /** Shape of the narrowing (1 = straight taper). */
    taperCurve: 1,
    /**
     * Branch size by height (0 = bottom, 1 = top): length x from 1 + lengthBoost (bottom of a fully
     * grown tree) to topScale (top), thickness x from 1 + thickBoost to topThick. The boosts scale
     * with the trunk's width, so a young tree's branches stay modest.
     */
    topScale: 0.8,
    lengthBoost: 4,
    topThick: 0.85,
    thickBoost: 1.3,
    scaleCurve: 0.8,
    /** First direction, degrees above outward-horizontal: low branches flatter, high ones steeper, each varying by +-angleSpread. */
    lowAngle: 14,
    highAngle: 52,
    angleSpread: 14,
    /** How fast that variation cycles up the trunk (radians per path: about one cycle every 70 paths). */
    angleWave: 0.13,
    /** Degrees a low branch droops per entry (less higher up): a slight arch. */
    droop: 2,
    /** The crown: main limbs where the trunk splits (length, how much it grows with the tree, angles, tip width). */
    crownLength: 220,
    crownLengthBoost: 260,
    crownLeadAngle: 80,
    crownSideAngle: 46,
    crownTipWidth: 8,
    /** Width of the trunk's fine top. */
    leaderTipWidth: 7,
    /** Branches off the trunk wander this fraction of a free branch's wave, so neighbours never cross. */
    branchWave: 0.55,
    /** Leafiness counts distance along the wood from here at a branch's base (leaves thin near the trunk). */
    branchStartDist: 40,
    /** Base width of a brand-new tree. */
    minWidth: 26,
    /** Branch count (all branches, forks included) at which the tree looks mature. */
    matureBranches: 30,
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

  /**
   * The dome: after `splitAfter` own paths on the trunk, the trunk stops growing taller and splits
   * into limbsMin..limbsMax main limbs (per tree, from its id) that spread up and outward. Every later
   * own path grows from a limb, at the free slot nearest the fork (wider counts less than taller, by
   * `squash`), so the crown fills from the inside out into a dome wider than it is tall. Each limb
   * steers toward the middle of its own share (sector) of the dome; when that share grows wider than
   * 2 x `spacing` where the limb has reached, the limb grows a side limb that takes half of it.
   */
  dome: {
    splitAfter: 30,
    /**
     * After the split the trunk thickens more slowly (toward the same cap, by e^(-paths since / widthTau)),
     * so a young dome stands on a slim trunk and fills out as its crown does.
     */
    widthTau: 200,
    /**
     * Very large trees: past bigFrom paths the trunk keeps thickening, up to bigExtra beyond
     * trunk.maxWidth (by e^(-paths past bigFrom / bigTau)), so it holds up a crown that keeps widening.
     */
    bigFrom: 600,
    bigExtra: 260,
    bigTau: 900,
    /** After the split the trunk's top is this fraction of its base width (it carries the crown). */
    topFraction: 0.55,
    limbsMin: 3,
    limbsMax: 5,
    /** The dome's sector, degrees above horizontal (seen from the fork). */
    spanLow: 8,
    spanHigh: 172,
    /** Main limbs leave the fork this many degrees steeper than the middle of their share. */
    lift: 16,
    /** A side limb leaves its parent at this many degrees. */
    sideAngle: 34,
    /** Most a limb turns per step (degrees), and how far ahead it aims. */
    steer: 0.8,
    lookAhead: 900,
    /** Gentle wander: degrees, and the distance of one wave. */
    wave: 4,
    waveLength: 1300,
    spacing: 700,
    /** A limb splits again only this far beyond its last split. */
    splitGap: 500,
    squash: 1,
    /** Wood step along a limb; slots for paths every slotStep (sides alternating), the first one firstSlot out. */
    step: 20,
    slotStep: 40,
    firstSlot: 120,
    /** Bare wood beyond a limb's outermost path. */
    tipRoom: 60,
    /** Paths leave a limb this many degrees off its direction (random in the range). */
    pathAngleMin: 28,
    pathAngleMax: 52,
    /** Size of paths on limbs (like the top of the trunk), and their droop per entry. */
    pathLength: 1,
    pathThick: 0.9,
    pathDroop: 0.6,
    /** Limb thickness: tip + perSqrtPath * sqrt(paths beyond), at most maxFraction of the trunk top (side limbs: of their parent there). */
    tipThickness: 12,
    perSqrtPath: 9,
    maxFraction: 0.8,
    sideFraction: 0.8,
  },

  /**
   * Growth forms: each tree gets one, from its user's id, for good (so it never changes shape).
   * spreading: short trunk, wide low dome. upright: taller trunk, narrower rising crown.
   * leaning: the trunk bends to one side and the crown sweeps the other way. multi: two or three
   * trunks from the base. Every form also gets a slight lean, uneven main limbs (one or two
   * dominant) and a bumpy crown edge.
   */
  forms: {
    /** Slight lean of trunk and crown, degrees (either way). */
    tiltMin: 1.5,
    tiltMax: 5,
    /** Crown edge bumps: how far the edge reaches in and out (share of its distance). */
    outline: 0.24,
    /** Main limbs: one or two dominant (reach and share of the crown), the rest weaker. */
    vigorTop: [1.3, 1.55],
    vigorRest: [0.72, 1.0],
    shareTop: [1.25, 1.7],
    shareRest: [0.55, 1.05],
    /** Main limbs' lift varies by this factor (low..high). */
    liftLow: 0.35,
    liftHigh: 1.7,
    spreading: { splitAfter: 30, spanLow: 8, spanHigh: 172, wx: 1, wy: 1 },
    upright: { splitAfter: 40, spanLow: 24, spanHigh: 156, wx: 1.3, wy: 0.86 },
    /** bend: the trunk's top sits bend x its height to one side; the crown turns sweep degrees back. */
    leaning: { splitAfter: 32, spanLow: 8, spanHigh: 172, wx: 1, wy: 1, bend: 0.28, sweep: 18, sweepVigor: 0.35 },
    /**
     * Extra trunks: each spreads `spread` out from the main one (most of it within spreadLength of
     * the base), is `scale` as thick, and stops at heightMin..heightMax of the main trunk.
     * The main trunk is mainScale as thick, and with two trunks leans mainShift the other way.
     */
    multi: {
      splitAfter: 30, spanLow: 8, spanHigh: 172, wx: 1, wy: 1,
      offset: 60, spread: 480, spreadLength: 700, scale: 0.62, mainScale: 0.75, mainShift: 150,
      heightMin: 0.72, heightMax: 0.88,
    },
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
    /**
     * Fewer leaves as the tree grows: from densityFrom paths on, each doubling of the path count
     * drops this share of the leaf clumps (never below densityMin). The first tip clump always stays.
     */
    densityFrom: 20,
    densityPerDoubling: 0.18,
    densityMin: 0.4,
    /**
     * On large trees, every leaf is also kept or dropped on its own (by its path's seed and its place
     * on the path) so that this share of them goes, spread evenly, letting a little wood show through
     * the crown. It phases in from densityFrom paths and is complete at thinFullAt paths.
     */
    thinShare: 0.25,
    thinFullAt: 160,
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
    minScale: 0.012,
    maxScale: 1.8,
    /**
     * "Whole tree" never zooms out further than this (leaves stay about 7 points on screen). A tree
     * too big to fit at this scale opens with its ground just above the buttons and is panned.
     */
    wholeMinScale: 0.012,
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
    /** Below these zooms leaves are drawn bigger and fewer (levels 1 and 2), so the crown reads green from afar. */
    lodNear: 0.24,
    lodFar: 0.12,
    /**
     * Farther out than this (only the very largest trees' whole view), each branch tip also gets a
     * cluster of big leaves (tipClusterLeaves of them, tipClusterSize x a leaf, spread over
     * tipClusterSpread), so a crown that wide still reads green.
     */
    lodTips: 0.04,
    tipClusterLeaves: 2,
    tipClusterSize: 1.5,
    tipClusterSpread: 90,
    /** At most this many path names show at once (newest growth first); tap a branch to see its name. */
    maxLabels: 10,
    /** The view opens with the newest growth this far down the screen (fraction of its height). */
    newestFromTop: 0.4,
    /** Labels keep this much empty space around them (screen points) from other labels and wood. */
    labelPadding: 4,
    /** Screen area labels must stay inside: room for the header above and the + button below. */
    labelTopInset: 96,
    labelBottomInset: 96,
  },
};

export type GrowthConfig = typeof GROWTH;
