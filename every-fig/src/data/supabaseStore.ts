import { randomUUID } from 'expo-crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { planPlacement } from '../tree/placement';
import type {
  Account,
  BlockedUser,
  Branch,
  Entry,
  EntryEdit,
  EntrySegment,
  FeedPost,
  ForkFrom,
  Limb,
  NewEntry,
  PhotoChoice,
  Post,
  PostKind,
  Profile,
  ReportReason,
  ReviewAction,
  ReviewItem,
  TreeData,
} from '../types';
import { PHOTO_BUCKET } from './supabase';
import { cleanName, QuotaError, validateNewEntry, type TreeStore } from './store';

type Row = Record<string, any>;

const toProfile = (r: Row): Profile => ({
  id: r.id,
  displayName: r.display_name,
  treeVisibility: r.tree_visibility,
  onboardedAt: r.onboarded_at,
  termsAcceptedAt: r.terms_accepted_at ?? null,
  termsVersion: r.terms_version ?? null,
});

/** Turn Supabase auth errors into something a person can act on. */
function authMessage(e: { message?: string; status?: number; code?: string }): Error {
  const m = (e.message ?? '').toLowerCase();
  if (m.includes('expired') || m.includes('invalid') || e.code === 'otp_expired')
    return new Error('That code is wrong or has expired. Ask for a new one.');
  if (m.includes('signups not allowed') || m.includes('user not found') || e.code === 'otp_disabled')
    return new Error('No tree is saved under that email yet.');
  if (m.includes('already') && m.includes('registered')) return new Error('That email already has a tree. Sign in with it instead.');
  if (e.status === 429 || m.includes('rate limit')) return new Error('Too many tries. Wait a minute and try again.');
  return new Error(e.message || 'Something went wrong. Try again.');
}

const cleanEmail = (email: string) => {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('That does not look like an email address.');
  return e;
};
const cleanCode = (code: string) => code.replace(/\D/g, '');

const toBranch = (r: Row): Branch => ({
  id: r.id,
  userId: r.user_id,
  title: r.title,
  origin: r.origin,
  parentBranchId: r.parent_branch_id ?? null,
  forkEntryId: r.fork_entry_id ?? null,
  limbId: r.limb_id ?? null,
  attachT: r.attach_t ?? null,
  side: r.side ?? null,
  angle: r.angle ?? null,
  layoutSeed: r.layout_seed,
  visibility: r.visibility,
  entryCount: r.entry_count,
  lastGrownAt: r.last_grown_at,
  createdAt: r.created_at,
});

const toLimb = (r: Row): Limb => ({
  id: r.id,
  userId: r.user_id,
  ordinal: r.ordinal,
  side: r.side,
  angle: r.angle,
  seed: r.seed,
  createdAt: r.created_at,
});

const toSegment = (r: Row): EntrySegment => ({
  id: r.id,
  branchId: r.branch_id,
  kind: r.kind,
  segmentVariant: r.segment_variant,
  segmentScale: r.segment_scale,
  segmentAngle: r.segment_angle,
  createdAt: r.created_at,
});

const toEntry = (r: Row): Entry => ({
  ...toSegment(r),
  name: r.name,
  body: r.body,
  photoPath: r.photo_path,
});

const toPost = (r: Row): Post => ({
  id: r.id,
  kind: r.kind,
  branchId: r.branch_id ?? null,
  photoEntryId: r.photo_entry_id ?? null,
  content: r.content ?? null,
  checkStatus: r.check_status,
  createdAt: r.created_at,
});

const POST_COLS = 'id, kind, branch_id, photo_entry_id, content, check_status, created_at';
const SEGMENT_COLS = 'id, branch_id, kind, segment_variant, segment_scale, segment_angle, created_at';

export class SupabaseStore implements TreeStore {
  readonly mode = 'supabase' as const;
  constructor(private db: SupabaseClient) {}

  private async uid(): Promise<string> {
    const { data } = await this.db.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new Error('Not signed in.');
    return id;
  }

  async ensureSession(): Promise<string> {
    const { data } = await this.db.auth.getSession();
    if (data.session) return data.session.user.id;
    // Start everyone as an anonymous user; they can attach an email later.
    const { data: anon, error } = await this.db.auth.signInAnonymously();
    if (error || !anon.user) throw error ?? new Error('Could not start a session.');
    return anon.user.id;
  }

  async loadTree(): Promise<TreeData | null> {
    const uid = await this.uid();
    const { data: p, error: pe } = await this.db.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (pe) throw pe;
    if (!p || !p.onboarded_at) return null;
    const [l, b, s, po] = await Promise.all([
      this.db.from('limbs').select('*').eq('user_id', uid).order('ordinal'),
      this.db.from('branches').select('*').eq('user_id', uid).order('created_at'),
      this.db.from('entries').select(SEGMENT_COLS).eq('user_id', uid).order('created_at'),
      this.db.from('posts').select(POST_COLS).eq('user_id', uid).order('created_at'),
    ]);
    if (po.error) throw po.error;
    if (l.error) throw l.error;
    if (b.error) throw b.error;
    if (s.error) throw s.error;
    return {
      profile: toProfile(p),
      limbs: l.data.map(toLimb),
      branches: b.data.map(toBranch),
      segments: s.data.map(toSegment),
      posts: po.data.map(toPost),
    };
  }

  async completeOnboarding(name: string, choices: string[], trying: string): Promise<void> {
    await this.ensureSession();
    const { error } = await this.db.rpc('complete_onboarding', {
      p_name: cleanName(name),
      p_choices: choices.map(cleanName).filter(Boolean),
      p_trying: cleanName(trying),
    });
    if (error) throw error;
  }

  async createBranch(title: string, first: NewEntry, from?: ForkFrom | null) {
    const uid = await this.uid();
    validateNewEntry(first);
    // Decide where the path grows (and whether the trunk grows a new limb first), once, and store it.
    const [l, b] = await Promise.all([
      this.db.from('limbs').select('*').eq('user_id', uid),
      this.db.from('branches').select('id, parent_branch_id, limb_id, side, created_at').eq('user_id', uid),
    ]);
    if (l.error) throw l.error;
    if (b.error) throw b.error;
    const paths = b.data.map((r: Row) => ({
      id: r.id,
      parentBranchId: r.parent_branch_id,
      limbId: r.limb_id,
      side: r.side,
      createdAt: r.created_at,
    }));
    const parent = from ? paths.find((p) => p.id === from.branchId) : null;
    if (from && !parent) throw new Error('That path no longer exists.');
    const plan = planPlacement(uid, l.data.map(toLimb), paths, parent ?? null);
    let limbId = plan.limbId;
    let newLimbIds: string[] = [];
    if (plan.newLimbs.length) {
      const { data: rows, error: le } = await this.db
        .from('limbs')
        .insert(plan.newLimbs.map((nl) => ({ user_id: uid, ...nl })))
        .select('id, ordinal');
      if (le) throw le;
      const byOrdinal = new Map((rows as Row[]).map((r) => [r.ordinal, r.id as string]));
      newLimbIds = [...byOrdinal.values()];
      if (plan.onNewLimb >= 0) limbId = byOrdinal.get(plan.newLimbs[plan.onNewLimb].ordinal) ?? null;
    }
    const { data, error } = await this.db
      .from('branches')
      .insert({
        user_id: uid,
        title: cleanName(title),
        origin: 'path',
        parent_branch_id: from?.branchId ?? null,
        fork_entry_id: from?.entryId ?? null, // the database fills in the parent's latest
        limb_id: limbId,
        attach_t: plan.attachT,
        side: plan.side,
        angle: plan.angle,
      })
      .select('*')
      .single();
    if (error) {
      if (newLimbIds.length) await this.db.from('limbs').delete().in('id', newLimbIds);
      throw error;
    }
    try {
      const entry = await this.addEntry(data.id, first);
      return { branch: { ...toBranch(data), entryCount: 1 }, entry };
    } catch (e) {
      // Don't leave an empty branch behind.
      await this.db.from('branches').delete().eq('id', data.id);
      throw e;
    }
  }

  async addEntry(branchId: string, e: NewEntry): Promise<Entry> {
    const uid = await this.uid();
    validateNewEntry(e);
    const id = randomUUID();
    let photoPath: string | null = null;

    if (e.kind === 'photo' && e.photoUri) {
      photoPath = `${uid}/${id}.jpg`;
      const bytes = await (await fetch(e.photoUri)).arrayBuffer();
      const { error } = await this.db.storage
        .from(PHOTO_BUCKET)
        .upload(photoPath, bytes, { contentType: 'image/jpeg', upsert: false });
      if (error) {
        // The storage policy refuses uploads past the user's photo quota.
        if (/row-level security|policy|403/i.test(error.message)) throw new QuotaError();
        throw error;
      }
    }

    const { data, error } = await this.db
      .from('entries')
      .insert({
        id,
        branch_id: branchId,
        user_id: uid,
        kind: e.kind,
        name: cleanName(e.name),
        body: e.body?.trim() || null,
        photo_path: photoPath,
      })
      .select('*')
      .single();
    if (error) {
      if (photoPath) await this.db.storage.from(PHOTO_BUCKET).remove([photoPath]);
      throw error;
    }
    return toEntry(data);
  }

  async listEntries(branchId: string): Promise<Entry[]> {
    const { data, error } = await this.db.from('entries').select('*').eq('branch_id', branchId).order('created_at');
    if (error) throw error;
    const entries = data.map(toEntry);
    const paths = entries.map((x) => x.photoPath).filter((p): p is string => !!p);
    if (paths.length) {
      const { data: signed } = await this.db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
      const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
      for (const x of entries) if (x.photoPath) x.photoUrl = byPath.get(x.photoPath) ?? null;
    }
    return entries;
  }

  async updateEntry(entryId: string, edit: EntryEdit): Promise<void> {
    if (!cleanName(edit.name)) throw new Error('Every entry needs a name.');
    const { error } = await this.db
      .from('entries')
      .update({ name: cleanName(edit.name), body: edit.body?.trim() || null })
      .eq('id', entryId);
    if (error) throw error;
  }

  async deleteEntry(entryId: string): Promise<void> {
    const { data, error } = await this.db.from('entries').delete().eq('id', entryId).select('photo_path');
    if (error) throw new Error(error.message.includes('at least one entry') ? 'A path keeps at least one entry. Delete the path instead.' : error.message);
    const paths = (data ?? []).map((r) => r.photo_path).filter((p): p is string => !!p);
    if (paths.length) await this.db.storage.from(PHOTO_BUCKET).remove(paths);
  }

  async renameBranch(branchId: string, title: string): Promise<void> {
    if (!cleanName(title)) throw new Error('A path needs a name.');
    const { error } = await this.db.from('branches').update({ title: cleanName(title) }).eq('id', branchId);
    if (error) throw error;
  }

  async deleteBranch(branchId: string): Promise<void> {
    const { data, error } = await this.db.rpc('delete_branch', { p_branch: branchId });
    if (error) throw error;
    const paths = (data ?? []) as string[];
    // Photos are removed after the rows, so a failure here only leaves an orphaned file behind.
    if (paths.length) await this.db.storage.from(PHOTO_BUCKET).remove(paths);
  }

  async account(): Promise<Account> {
    const { data, error } = await this.db.auth.getUser();
    if (error || !data.user) throw error ?? new Error('Not signed in.');
    const u = data.user;
    const [mod, share] = await Promise.all([this.db.rpc('is_moderator'), this.db.rpc('can_share')]);
    return {
      email: u.is_anonymous ? null : (u.email ?? null),
      pendingEmail: u.new_email ?? null,
      isModerator: mod.data === true,
      canShare: share.data === true,
    };
  }

  async acceptTerms(version: string): Promise<void> {
    const { error } = await this.db.rpc('accept_terms', { p_version: version });
    if (error) throw error;
  }

  async startLinkEmail(email: string): Promise<void> {
    // Attaching an email to the anonymous user keeps the same account (and tree); a code confirms it.
    const { error } = await this.db.auth.updateUser({ email: cleanEmail(email) });
    if (error) throw authMessage(error);
  }

  async finishLinkEmail(email: string, code: string): Promise<void> {
    const { error } = await this.db.auth.verifyOtp({ email: cleanEmail(email), token: cleanCode(code), type: 'email_change' });
    if (error) throw authMessage(error);
  }

  async startSignIn(email: string): Promise<void> {
    const { error } = await this.db.auth.signInWithOtp({ email: cleanEmail(email), options: { shouldCreateUser: false } });
    if (error) throw authMessage(error);
  }

  async finishSignIn(email: string, code: string): Promise<void> {
    const { error } = await this.db.auth.verifyOtp({ email: cleanEmail(email), token: cleanCode(code), type: 'email' });
    if (error) throw authMessage(error);
  }

  async deleteAccount(): Promise<void> {
    const { error } = await this.db.functions.invoke('delete-account', { body: {} });
    if (error) throw new Error('Could not delete your account. Check your connection and try again.');
    await this.db.auth.signOut({ scope: 'local' });
  }

  async reviewQueue(): Promise<ReviewItem[]> {
    const { data, error } = await this.db.rpc('mod_queue');
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    const urls = await this.sign(rows.map((r) => r.content?.photoPath).filter((x): x is string => !!x));
    return rows.map((r) => ({
      postId: r.post_id,
      kind: r.kind,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      content: r.content,
      photoUrl: r.content?.photoPath ? (urls.get(r.content.photoPath) ?? null) : null,
      hidden: r.hidden,
      openReports: r.open_reports,
      reasons: r.reasons ?? [],
      notes: r.notes ?? [],
      firstReportedAt: r.first_reported_at,
      ownerBanned: r.owner_banned,
    }));
  }

  async review(postId: string, action: ReviewAction, reason?: string | null): Promise<void> {
    const { error } = await this.db.rpc('mod_resolve', { p_post: postId, p_action: action, p_reason: reason ?? null });
    if (error) throw error;
  }

  /** Signed URLs for photo paths (the storage policy only signs your own photos and shared ones). */
  private async sign(paths: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(paths)];
    if (!unique.length) return new Map();
    const { data } = await this.db.storage.from(PHOTO_BUCKET).createSignedUrls(unique, 60 * 60);
    return new Map((data ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as [string, string]] : [])));
  }

  async photoChoices(kind: PostKind, branchId: string | null): Promise<PhotoChoice[]> {
    const uid = await this.uid();
    let q = this.db
      .from('entries')
      .select('id, branch_id, name, photo_path, created_at')
      .eq('user_id', uid)
      .not('photo_path', 'is', null);
    if (kind === 'branch') q = q.eq('branch_id', branchId);
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) throw error;
    const urls = await this.sign(data.map((r) => r.photo_path));
    return data.map((r) => ({
      entryId: r.id,
      branchId: r.branch_id,
      name: r.name,
      photoPath: r.photo_path,
      photoUrl: urls.get(r.photo_path) ?? null,
      createdAt: r.created_at,
    }));
  }

  async sharePost(kind: PostKind, branchId: string | null, photoEntryId: string | null): Promise<Post> {
    const uid = await this.uid();
    let q = this.db.from('posts').select('id').eq('user_id', uid).eq('kind', kind);
    if (kind === 'branch') q = q.eq('branch_id', branchId);
    const { data: existing, error: fe } = await q.maybeSingle();
    if (fe) throw fe;
    // The database takes the snapshot (names only) and marks it pending until moderation passes it.
    const res = existing
      ? await this.db.from('posts').update({ photo_entry_id: photoEntryId }).eq('id', existing.id).select(POST_COLS).single()
      : await this.db
          .from('posts')
          .insert({ kind, branch_id: kind === 'branch' ? branchId : null, photo_entry_id: photoEntryId })
          .select(POST_COLS)
          .single();
    if (res.error) throw res.error;
    const post = toPost(res.data);
    if (post.checkStatus === 'pending') await this.requestModeration();
    return post;
  }

  async unsharePost(postId: string): Promise<void> {
    const { error } = await this.db.from('posts').delete().eq('id', postId);
    if (error) throw error;
  }

  async requestModeration(): Promise<void> {
    // Best effort: if this fails the post stays pending and the scheduled run checks it.
    try {
      await this.db.functions.invoke('moderate', { body: {} });
    } catch {
      /* stays pending */
    }
  }

  async listFeed(before?: string | null): Promise<FeedPost[]> {
    const { data, error } = await this.db.rpc('feed_posts', { p_before: before ?? null, p_limit: 20 });
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    const urls = await this.sign(rows.map((r) => r.content?.photoPath).filter((x): x is string => !!x));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      ownerId: r.owner_id,
      content: r.content,
      approvedAt: r.approved_at,
      mine: r.mine,
      photoUrl: r.content?.photoPath ? (urls.get(r.content.photoPath) ?? null) : null,
    }));
  }

  async reportPost(postId: string, reason: ReportReason, note?: string | null): Promise<void> {
    const { error } = await this.db.from('reports').insert({ post_id: postId, reason, note: note?.trim() || null });
    // Reporting the same post twice is fine.
    if (error && error.code !== '23505') throw error;
  }

  async blockUser(userId: string): Promise<void> {
    const { error } = await this.db.from('blocks').insert({ blocked_id: userId });
    if (error && error.code !== '23505') throw error;
  }

  async unblockUser(userId: string): Promise<void> {
    const uid = await this.uid();
    const { error } = await this.db.from('blocks').delete().eq('blocker_id', uid).eq('blocked_id', userId);
    if (error) throw error;
  }

  async listBlocked(): Promise<BlockedUser[]> {
    const { data, error } = await this.db.rpc('my_blocks');
    if (error) throw error;
    return ((data ?? []) as Row[]).map((r) => ({ userId: r.user_id, displayName: r.display_name ?? 'Someone' }));
  }

  async signOut(): Promise<void> {
    await this.db.auth.signOut();
  }
}
