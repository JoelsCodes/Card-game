/**
 * What automatic moderation checks for a post, and how it decides. Pure (no imports), so the
 * edge function (Deno) and the unit tests (Node) share it.
 *
 * A post's snapshot holds only names (owner, branch, entry titles; for a tree, branch names) and
 * at most one photo path. Text and photo are checked together; a part that already passed in the
 * post's last approved snapshot is not checked again.
 */

export interface Snapshot {
  kind: 'tree' | 'branch';
  ownerName?: string;
  title?: string;
  entries?: { name: string }[];
  photoPath?: string | null;
  tree?: { branches?: { title: string }[] };
}

/** All the words a post shows, one per line. */
export function textOf(s: Snapshot | null | undefined): string {
  if (!s) return '';
  const lines = [s.ownerName ?? ''];
  if (s.kind === 'branch') lines.push(s.title ?? '', ...(s.entries ?? []).map((e) => e.name));
  else lines.push(...(s.tree?.branches ?? []).map((b) => b.title));
  return lines.map((l) => l.trim()).filter(Boolean).join('\n');
}

export interface ToCheck {
  text: string | null;
  photoPath: string | null;
}

/** Only what is new since the last approved snapshot. Both null: nothing new to check. */
export function whatToCheck(pending: Snapshot, approved: Snapshot | null): ToCheck {
  const text = textOf(pending);
  const photo = pending.photoPath ?? null;
  return {
    text: text && text !== textOf(approved) ? text : null,
    photoPath: photo && photo !== (approved?.photoPath ?? null) ? photo : null,
  };
}

/** One moderation result (OpenAI omni-moderation shape). */
export interface ModerationResult {
  flagged: boolean;
  categories: Record<string, boolean>;
  category_scores: Record<string, number>;
}

/**
 * Stricter than the service's own `flagged` for the worst categories: a post is held back if it is
 * flagged, or any of these scores reaches its limit.
 */
export const STRICT_LIMITS: Record<string, number> = {
  'sexual/minors': 0.01,
  'self-harm/intent': 0.2,
  'self-harm/instructions': 0.2,
  'hate/threatening': 0.2,
  'harassment/threatening': 0.3,
  'violence/graphic': 0.3,
  sexual: 0.4,
};

export interface Verdict {
  ok: boolean;
  /** Categories that held it back (for moderators; not shown to anyone else). */
  reasons: string[];
}

export function decide(results: ModerationResult[], limits: Record<string, number> = STRICT_LIMITS): Verdict {
  const reasons = new Set<string>();
  for (const r of results) {
    for (const [c, hit] of Object.entries(r.categories ?? {})) if (hit) reasons.add(c);
    for (const [c, limit] of Object.entries(limits)) if ((r.category_scores?.[c] ?? 0) >= limit) reasons.add(c);
    if (r.flagged && !reasons.size) reasons.add('flagged');
  }
  return { ok: reasons.size === 0, reasons: [...reasons].sort() };
}

/** The request body for the moderation API: the text and/or one image, checked together. */
export function moderationInput(check: ToCheck, imageUrl: string | null) {
  const input: ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] = [];
  if (check.text) input.push({ type: 'text', text: check.text });
  if (imageUrl) input.push({ type: 'image_url', image_url: { url: imageUrl } });
  return { model: 'omni-moderation-latest', input };
}
