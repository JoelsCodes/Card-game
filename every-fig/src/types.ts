// App-side data model. Mirrors supabase/migrations/*_every_fig_init.sql.

export type EntryKind = 'note' | 'photo' | 'journal';
export type Visibility = 'private' | 'shared';
export type BranchOrigin = 'choice' | 'trying' | 'path';

export interface Profile {
  id: string;
  displayName: string;
  treeVisibility: Visibility;
  onboardedAt: string | null;
}

export interface Branch {
  id: string;
  userId: string;
  title: string;
  origin: BranchOrigin;
  /** Set when this path grew out of another path (a fork); null = grows from the trunk. */
  parentBranchId: string | null;
  /** The entry on the parent where this path split off (null = the parent's latest at the time). */
  forkEntryId: string | null;
  layoutSeed: number;
  visibility: Visibility;
  entryCount: number;
  lastGrownAt: string;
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
  branches: Branch[];
  segments: EntrySegment[];
}

export interface FeedItem {
  itemKind: 'tree' | 'branch';
  ownerId: string;
  branchId: string | null;
  ownerName: string;
  branchTitle: string | null;
  sharedAt: string;
  lastGrownAt: string;
  branchCount: number;
  entryCount: number;
}
