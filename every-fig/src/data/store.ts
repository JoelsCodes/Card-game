import type {
  Account,
  BlockedUser,
  Branch,
  Entry,
  EntryEdit,
  FeedPost,
  ForkFrom,
  NewEntry,
  PhotoChoice,
  Post,
  PostKind,
  ReportReason,
  ReviewAction,
  ReviewItem,
  TreeData,
} from '../types';

/** Everything the app reads or writes. Two implementations: Supabase and local (dev). */
export interface TreeStore {
  readonly mode: 'supabase' | 'local';
  /** Make sure there is a signed-in user (anonymous at first). Returns the user id. */
  ensureSession(): Promise<string>;
  /** The signed-in user's tree, or null if they have not finished onboarding. */
  loadTree(): Promise<TreeData | null>;
  completeOnboarding(name: string, choices: string[], trying: string): Promise<void>;
  /**
   * A new path with its first entry: a new branch off the trunk, or (with `from`) a fork
   * growing out of another path, at a given entry or at that path's latest.
   */
  createBranch(title: string, first: NewEntry, from?: ForkFrom | null): Promise<{ branch: Branch; entry: Entry }>;
  /** Adding to an existing path makes it one segment longer. */
  addEntry(branchId: string, entry: NewEntry): Promise<Entry>;
  listEntries(branchId: string): Promise<Entry[]>;
  // ---- Editing ----
  updateEntry(entryId: string, edit: EntryEdit): Promise<void>;
  /** A path keeps at least one entry; sub-paths forking at it move to the entry before it. */
  deleteEntry(entryId: string): Promise<void>;
  renameBranch(branchId: string, title: string): Promise<void>;
  /** Deletes the path and every sub-path growing from it, with their photos. */
  deleteBranch(branchId: string): Promise<void>;
  // ---- Account ----
  account(): Promise<Account>;
  acceptTerms(version: string): Promise<void>;
  /** Save this tree under an email: sends a 6-digit code to it. */
  startLinkEmail(email: string): Promise<void>;
  finishLinkEmail(email: string, code: string): Promise<void>;
  /** Open the tree saved under an email on this device: sends a 6-digit code. */
  startSignIn(email: string): Promise<void>;
  finishSignIn(email: string, code: string): Promise<void>;
  /** Deletes the account, its tree, photos and posts, for good. */
  deleteAccount(): Promise<void>;
  // ---- Review (moderators) ----
  reviewQueue(): Promise<ReviewItem[]>;
  review(postId: string, action: ReviewAction, reason?: string | null): Promise<void>;
  // ---- Sharing: posts of your tree or a branch, checked before they reach the feed ----
  /** Photos that can go with a post: those already on that branch's entries (any of yours for the tree). Newest first. */
  photoChoices(kind: PostKind, branchId: string | null): Promise<PhotoChoice[]>;
  /** Share (or update the photo of) your tree or a branch. It reaches the feed once it passes moderation. */
  sharePost(kind: PostKind, branchId: string | null, photoEntryId: string | null): Promise<Post>;
  unsharePost(postId: string): Promise<void>;
  /** Ask for pending posts to be checked now (they are also checked on a schedule). */
  requestModeration(): Promise<void>;
  /** The feed, newest growth first; `before` pages back. */
  listFeed(before?: string | null): Promise<FeedPost[]>;
  reportPost(postId: string, reason: ReportReason, note?: string | null): Promise<void>;
  blockUser(userId: string): Promise<void>;
  unblockUser(userId: string): Promise<void>;
  listBlocked(): Promise<BlockedUser[]>;
  signOut(): Promise<void>;
}

export class QuotaError extends Error {
  constructor() {
    super('Photo storage is full.');
  }
}

export function cleanName(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export function validateNewEntry(e: NewEntry): void {
  if (!cleanName(e.name)) throw new Error('Every entry needs a name.');
  if (e.kind === 'photo' && !e.photoUri) throw new Error('Choose a photo first.');
}
