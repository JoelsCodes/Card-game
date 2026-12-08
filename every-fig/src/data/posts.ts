/**
 * What a post shows, built from your own tree: the same rules as post_snapshot() in
 * supabase/migrations/*_posts_and_moderation.sql. Used for the share preview and by the local store.
 * Names only (owner, branch, entry titles); never entry text. At most one photo, from that branch.
 */
import type { Entry, PhotoChoice, PostContent, PostKind, TreeData } from '../types';

export function snapshotOf(
  tree: TreeData,
  kind: PostKind,
  branchId: string | null,
  entries: Pick<Entry, 'name' | 'createdAt' | 'branchId'>[],
  photo: PhotoChoice | null,
): PostContent {
  const ownerName = tree.profile.displayName;
  if (kind === 'branch') {
    const b = tree.branches.find((x) => x.id === branchId);
    if (!b) throw new Error('That branch no longer exists.');
    const own = entries
      .filter((e) => e.branchId === b.id)
      .sort((p, q) => (p.createdAt < q.createdAt ? -1 : 1))
      .map((e) => ({ name: e.name, createdAt: e.createdAt }));
    return {
      kind: 'branch',
      ownerName,
      title: b.title,
      entryCount: own.length,
      entries: own,
      photoPath: photo && photo.branchId === b.id ? photo.photoPath : null,
    };
  }
  return {
    kind: 'tree',
    ownerName,
    branchCount: tree.branches.length,
    entryCount: tree.segments.length,
    photoPath: photo?.photoPath ?? null,
    tree: {
      limbs: tree.limbs,
      branches: tree.branches.map((b) => ({ ...b, visibility: 'private' as const })),
      segments: tree.segments.map((s) => ({ ...s, kind: 'note' as const })),
    },
  };
}

/** The default photo: the newest entry's photo (the newest entry that has one). */
export function defaultPhoto(choices: PhotoChoice[]): PhotoChoice | null {
  return [...choices].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0] ?? null;
}

export const REPORT_REASONS: { reason: import('../types').ReportReason; label: string }[] = [
  { reason: 'spam', label: 'Spam' },
  { reason: 'harassment', label: 'Harassment or bullying' },
  { reason: 'hate', label: 'Hate' },
  { reason: 'sexual', label: 'Sexual content' },
  { reason: 'violence', label: 'Violence or threats' },
  { reason: 'self_harm', label: 'Self-harm' },
  { reason: 'other', label: 'Something else' },
];
