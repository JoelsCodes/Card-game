// App-side data model. Mirrors supabase/migrations/*_every_fig_init.sql.

export type EntryKind = 'note' | 'photo' | 'journal';
export type Visibility = 'private' | 'shared';
export type BranchOrigin = 'choice' | 'trying' | 'path';

export interface Profile {
  id: string;
  displayName: string;
  treeVisibility: Visibility;
  onboardedAt: string | null;
  /** When the terms of use were accepted (needed before sharing). */
  termsAcceptedAt?: string | null;
  termsVersion?: string | null;
}

export interface Branch {
  id: string;
  userId: string;
  title: string;
  origin: BranchOrigin;
  /** Set for a sub-path: it grows as a fork off this parent path. Null = a path of its own. */
  parentBranchId: string | null;
  /** The entry on the parent where the sub-path forks off (null = the parent's latest at the time). */
  forkEntryId: string | null;
  /*
   * Placement, chosen once when the path is created and stored, so the tree is drawn the same
   * way every time and a time lapse can replay it exactly. Null on old rows: the layout then
   * derives stand-ins from layoutSeed.
   */
  /** The limb this path sprouts from; null = the trunk (only while the tree had no limbs) or a sub-path. */
  limbId: string | null;
  /** Where along the limb (or trunk) it sprouts, 0..1 (of the limb's length when the path was made). */
  attachT: number | null;
  /** Which side it grows toward: -1 left, 1 right. */
  side: -1 | 1 | null;
  /**
   * Starting angle in degrees. Own paths: above outward-horizontal (up and outward).
   * Sub-paths: offset from the parent's direction where they fork (positive = upward).
   */
  angle: number | null;
  layoutSeed: number;
  visibility: Visibility;
  entryCount: number;
  lastGrownAt: string;
  createdAt: string;
}

/**
 * A main limb: structure only. The trunk grows one on its own about every 8-10 paths.
 * Never a path: no entries, no label. Paths sprout from it.
 */
export interface Limb {
  id: string;
  userId: string;
  /** 0, 1, 2... in the order the tree grew them. */
  ordinal: number;
  side: -1 | 1;
  /** Degrees above outward-horizontal where it leaves the trunk. */
  angle: number;
  /** Seed for its gentle bends. */
  seed: number;
  createdAt: string;
}

/** The fields the tree needs to draw a segment (cheap to load for the whole tree). */
export interface EntrySegment {
  id: string;
  branchId: string;
  kind: EntryKind;
  segmentVariant: number; // 1..N, picks a branch segment image
  segmentScale: number; // 0.85..1.15 of the base length
  segmentAngle: number; // degrees, small bend
  createdAt: string;
}

export interface Entry extends EntrySegment {
  name: string;
  body: string | null;
  photoPath: string | null;
  photoUrl?: string | null; // signed URL, filled in when read
}

export interface NewEntry {
  kind: EntryKind;
  name: string;
  body?: string | null;
  /** Local file URI from the image picker, for photo entries. */
  photoUri?: string | null;
}

/** Where a new path grows from: the trunk (null) or another path, optionally at a given entry. */
export interface ForkFrom {
  branchId: string;
  entryId?: string | null;
}

export interface TreeData {
  profile: Profile;
  limbs: Limb[];
  branches: Branch[];
  segments: EntrySegment[];
  /** Your posts (what you share). */
  posts: Post[];
}

// ---- Sharing --------------------------------------------------------------------------------
// A post is a user's whole tree or one branch. It shows names only (owner, branch, entry titles)
// and at most one photo from that branch. Mirrors *_posts_and_moderation.sql (post_snapshot).

export interface BranchPostContent {
  kind: 'branch';
  ownerName: string;
  title: string;
  entryCount: number;
  /** Entry titles only: never journal text, notes or captions. */
  entries: { name: string; createdAt: string }[];
  photoPath: string | null;
}

export interface TreePostContent {
  kind: 'tree';
  ownerName: string;
  branchCount: number;
  entryCount: number;
  photoPath: string | null;
  /** Enough to draw the tree and its branch names. */
  tree: { limbs: Limb[]; branches: Branch[]; segments: EntrySegment[] };
}

export type PostContent = BranchPostContent | TreePostContent;
export type PostKind = PostContent['kind'];
/** pending: waiting for automatic moderation; rejected: held back (the feed keeps the last version that passed). */
export type PostCheck = 'pending' | 'approved' | 'rejected';

/** One of your own posts. */
export interface Post {
  id: string;
  kind: PostKind;
  branchId: string | null;
  photoEntryId: string | null;
  /** What the feed shows now (null until the first check passes). */
  content: PostContent | null;
  checkStatus: PostCheck;
  createdAt: string;
}

/** A post in the feed. */
export interface FeedPost {
  id: string;
  kind: PostKind;
  ownerId: string;
  content: PostContent;
  approvedAt: string;
  mine: boolean;
  photoUrl?: string | null;
}

/** A photo that can go with a post: one already on an entry of that branch (or tree). */
export interface PhotoChoice {
  entryId: string;
  branchId: string;
  name: string;
  photoPath: string;
  photoUrl: string | null;
  createdAt: string;
}

export type ReportReason = 'spam' | 'harassment' | 'hate' | 'sexual' | 'violence' | 'self_harm' | 'other';

/** Who is signed in, and what they may do. */
export interface Account {
  /** The email the tree is saved under; null while it lives only on this device's anonymous account. */
  email: string | null;
  /** An email change waiting for its code. */
  pendingEmail: string | null;
  isModerator: boolean;
  /** Terms accepted and not banned from sharing. */
  canShare: boolean;
}

export interface EntryEdit {
  name: string;
  body?: string | null;
}

export type ReviewAction = 'keep' | 'remove' | 'ban';

/** A post in the moderators' review queue. */
export interface ReviewItem {
  postId: string;
  kind: PostKind;
  ownerId: string;
  ownerName: string;
  content: PostContent;
  photoUrl?: string | null;
  hidden: boolean;
  openReports: number;
  reasons: ReportReason[];
  notes: string[];
  firstReportedAt: string | null;
  ownerBanned: boolean;
}

export interface BlockedUser {
  userId: string;
  displayName: string;
}
