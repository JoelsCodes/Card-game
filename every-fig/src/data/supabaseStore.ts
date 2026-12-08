import { randomUUID } from 'expo-crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { planPlacement } from '../tree/placement';
import type { Branch, Entry, EntrySegment, ForkFrom, Limb, NewEntry, Profile, TreeData, Visibility } from '../types';
import { PHOTO_BUCKET } from './supabase';
import { cleanName, QuotaError, validateNewEntry, type TreeStore } from './store';

type Row = Record<string, any>;

const toProfile = (r: Row): Profile => ({
  id: r.id,
  displayName: r.display_name,
  treeVisibility: r.tree_visibility,
  onboardedAt: r.onboarded_at,
});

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
    const [l, b, s] = await Promise.all([
      this.db.from('limbs').select('*').eq('user_id', uid).order('ordinal'),
      this.db.from('branches').select('*').eq('user_id', uid).order('created_at'),
      this.db.from('entries').select(SEGMENT_COLS).eq('user_id', uid).order('created_at'),
    ]);
    if (l.error) throw l.error;
    if (b.error) throw b.error;
    if (s.error) throw s.error;
    return {
      profile: toProfile(p),
      limbs: l.data.map(toLimb),
      branches: b.data.map(toBranch),
      segments: s.data.map(toSegment),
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

  async setTreeVisibility(v: Visibility): Promise<void> {
    const uid = await this.uid();
    const { error } = await this.db.from('profiles').update({ tree_visibility: v }).eq('id', uid);
    if (error) throw error;
  }

  async setBranchVisibility(branchId: string, v: Visibility): Promise<void> {
    const { error } = await this.db.from('branches').update({ visibility: v }).eq('id', branchId);
    if (error) throw error;
  }

  async signOut(): Promise<void> {
    await this.db.auth.signOut();
  }
}
