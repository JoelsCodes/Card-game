/**
 * On-device store used when no Supabase project is configured (EXPO_PUBLIC_SUPABASE_URL unset).
 * Good for trying the app, previews and tests. Not synced. "Sharing" here never leaves the device:
 * your posts show in your own feed (nobody else's), so there is nothing to moderate; the feed also
 * shows any posts from others already saved on the device (tests seed some).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { ART_COUNTS } from '../tree/art';
import { planPlacement } from '../tree/placement';
import { newSegmentLook } from '../tree/random';
import type {
  Account,
  BlockedUser,
  Branch,
  BranchOrigin,
  Entry,
  EntryEdit,
  FeedPost,
  ForkFrom,
  Limb,
  NewEntry,
  PhotoChoice,
  Post,
  PostKind,
  Profile,
  ReportReason,
  ReviewItem,
  TreeData,
} from '../types';
import { snapshotOf } from './posts';
import { cleanName, validateNewEntry, type TreeStore } from './store';

const KEY = 'everyfig:local:v1';

interface LocalDb {
  userId: string;
  profile: Profile | null;
  /** Missing in saves from before limbs existed. */
  limbs?: Limb[];
  branches: Branch[];
  entries: Entry[];
  /** Your posts (content is rebuilt whenever the tree is read). */
  posts?: Post[];
  /** Posts from others already on this device. */
  others?: FeedPost[];
  reports?: { postId: string; reason: ReportReason; note: string | null }[];
  blocks?: BlockedUser[];
}

const LOCAL_ONLY = "Saving your tree under an email needs the online version. In local mode it stays on this device.";

export class LocalStore implements TreeStore {
  readonly mode = 'local' as const;
  private db: LocalDb | null = null;
  private clock = 0;

  private async read(): Promise<LocalDb> {
    if (this.db) return this.db;
    const raw = await AsyncStorage.getItem(KEY);
    this.db = raw ? (JSON.parse(raw) as LocalDb) : { userId: randomUUID(), profile: null, limbs: [], branches: [], entries: [] };
    this.db.limbs ??= [];
    return this.db;
  }

  private async write(): Promise<void> {
    if (this.db) await AsyncStorage.setItem(KEY, JSON.stringify(this.db));
  }

  /** Strictly increasing timestamps so order is stable even within one millisecond. */
  private now(): string {
    this.clock = Math.max(Date.now(), this.clock + 1);
    return new Date(this.clock).toISOString();
  }

  async ensureSession(): Promise<string> {
    return (await this.read()).userId;
  }

  async loadTree(): Promise<TreeData | null> {
    const db = await this.read();
    if (!db.profile?.onboardedAt) return null;
    const branches = db.branches.map((b) => ({
      ...b,
      parentBranchId: b.parentBranchId ?? null,
      forkEntryId: b.forkEntryId ?? null,
      limbId: b.limbId ?? null,
      attachT: b.attachT ?? null,
      side: b.side ?? null,
      angle: b.angle ?? null,
      entryCount: db.entries.filter((e) => e.branchId === b.id).length,
    }));
    const tree: TreeData = { profile: db.profile, limbs: db.limbs ?? [], branches, segments: db.entries, posts: [] };
    tree.posts = this.freshPosts(db, tree);
    return tree;
  }

  /** Your posts with their content rebuilt from the tree as it is now (dropping posts of deleted branches). */
  private freshPosts(db: LocalDb, tree: TreeData): Post[] {
    db.posts = (db.posts ?? []).filter((p) => p.kind === 'tree' || db.branches.some((b) => b.id === p.branchId));
    return db.posts.map((p) => {
      const photo = this.choices(db, p.kind, p.branchId).find((c) => c.entryId === p.photoEntryId) ?? null;
      return { ...p, content: snapshotOf(tree, p.kind, p.branchId, db.entries, photo), checkStatus: 'approved' as const };
    });
  }

  private choices(db: LocalDb, kind: PostKind, branchId: string | null): PhotoChoice[] {
    return db.entries
      .filter((e) => e.photoPath && (kind === 'tree' || e.branchId === branchId))
      .map((e) => ({ entryId: e.id, branchId: e.branchId, name: e.name, photoPath: e.photoPath!, photoUrl: e.photoUrl ?? e.photoPath, createdAt: e.createdAt }))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  private newBranch(db: LocalDb, title: string, origin: BranchOrigin, from?: ForkFrom | null): Branch {
    const t = this.now();
    let parentBranchId: string | null = null;
    let forkEntryId: string | null = null;
    if (from) {
      if (!db.branches.some((x) => x.id === from.branchId)) throw new Error('That path no longer exists.');
      const pe = db.entries.filter((e) => e.branchId === from.branchId);
      const at = from.entryId ? pe.find((e) => e.id === from.entryId) : pe[pe.length - 1];
      if (from.entryId && !at) throw new Error('That entry is not on that path.');
      parentBranchId = from.branchId;
      forkEntryId = at?.id ?? null;
    }
    // Where it grows (and whether the trunk grows a new limb first): decided once, stored.
    const limbs = (db.limbs ??= []);
    const parent = parentBranchId ? db.branches.find((x) => x.id === parentBranchId)! : null;
    const plan = planPlacement(db.userId, limbs, db.branches, parent);
    let limbId = plan.limbId;
    plan.newLimbs.forEach((nl, i) => {
      const limb: Limb = { id: randomUUID(), userId: db.userId, ...nl, createdAt: t };
      limbs.push(limb);
      if (plan.onNewLimb === i) limbId = limb.id;
    });
    const b: Branch = {
      id: randomUUID(),
      userId: db.userId,
      title: cleanName(title),
      origin,
      parentBranchId,
      forkEntryId,
      limbId,
      attachT: plan.attachT,
      side: plan.side,
      angle: plan.angle,
      layoutSeed: Math.floor(Math.random() * 2 ** 31),
      visibility: 'private',
      entryCount: 0,
      lastGrownAt: t,
      createdAt: t,
    };
    db.branches.push(b);
    return b;
  }

  private newEntry(db: LocalDb, branchId: string, e: NewEntry): Entry {
    validateNewEntry(e);
    const entry: Entry = {
      id: randomUUID(),
      branchId,
      kind: e.kind,
      name: cleanName(e.name),
      body: e.body?.trim() || null,
      photoPath: e.photoUri ?? null,
      photoUrl: e.photoUri ?? null,
      createdAt: this.now(),
      ...newSegmentLook(ART_COUNTS.segmentVariants),
    };
    db.entries.push(entry);
    const b = db.branches.find((x) => x.id === branchId);
    if (b) b.lastGrownAt = entry.createdAt;
    return entry;
  }

  async completeOnboarding(name: string, choices: string[], trying: string): Promise<void> {
    const db = await this.read();
    db.profile = {
      id: db.userId,
      displayName: cleanName(name),
      treeVisibility: db.profile?.treeVisibility ?? 'private',
      onboardedAt: this.now(),
    };
    for (const c of choices.map(cleanName).filter(Boolean)) {
      const b = this.newBranch(db, c, 'choice');
      this.newEntry(db, b.id, { kind: 'note', name: c });
    }
    if (cleanName(trying)) {
      const b = this.newBranch(db, trying, 'trying');
      this.newEntry(db, b.id, { kind: 'note', name: trying });
    }
    await this.write();
  }

  async createBranch(title: string, first: NewEntry, from?: ForkFrom | null) {
    validateNewEntry(first);
    const db = await this.read();
    const branch = this.newBranch(db, title, 'path', from);
    const entry = this.newEntry(db, branch.id, first);
    await this.write();
    return { branch: { ...branch, entryCount: 1 }, entry };
  }

  async addEntry(branchId: string, e: NewEntry): Promise<Entry> {
    const db = await this.read();
    if (!db.branches.some((b) => b.id === branchId)) throw new Error('That branch no longer exists.');
    const entry = this.newEntry(db, branchId, e);
    await this.write();
    return entry;
  }

  async listEntries(branchId: string): Promise<Entry[]> {
    const db = await this.read();
    return db.entries.filter((e) => e.branchId === branchId);
  }

  async updateEntry(entryId: string, edit: EntryEdit): Promise<void> {
    const db = await this.read();
    const e = db.entries.find((x) => x.id === entryId);
    if (!e) throw new Error('That entry no longer exists.');
    if (!cleanName(edit.name)) throw new Error('Every entry needs a name.');
    e.name = cleanName(edit.name);
    e.body = edit.body?.trim() || null;
    await this.write();
  }

  async deleteEntry(entryId: string): Promise<void> {
    const db = await this.read();
    const e = db.entries.find((x) => x.id === entryId);
    if (!e) return;
    const others = db.entries
      .filter((x) => x.branchId === e.branchId && x.id !== e.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    if (!others.length) throw new Error('A path keeps at least one entry. Delete the path instead.');
    // Sub-paths that forked here move to the entry before it (or the next one).
    const before = others.filter((x) => x.createdAt <= e.createdAt).pop();
    const moveTo = before ?? others[0];
    for (const b of db.branches) if (b.forkEntryId === e.id) b.forkEntryId = moveTo.id;
    for (const p of db.posts ?? []) if (p.photoEntryId === e.id) p.photoEntryId = null;
    db.entries = db.entries.filter((x) => x.id !== e.id);
    await this.write();
  }

  async renameBranch(branchId: string, title: string): Promise<void> {
    const db = await this.read();
    const b = db.branches.find((x) => x.id === branchId);
    if (!b) throw new Error('That path no longer exists.');
    if (!cleanName(title)) throw new Error('A path needs a name.');
    b.title = cleanName(title);
    await this.write();
  }

  async deleteBranch(branchId: string): Promise<void> {
    const db = await this.read();
    const gone = new Set<string>([branchId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of db.branches)
        if (b.parentBranchId && gone.has(b.parentBranchId) && !gone.has(b.id)) {
          gone.add(b.id);
          grew = true;
        }
    }
    const goneEntries = new Set(db.entries.filter((e) => gone.has(e.branchId)).map((e) => e.id));
    db.branches = db.branches.filter((b) => !gone.has(b.id));
    db.entries = db.entries.filter((e) => !goneEntries.has(e.id));
    db.posts = (db.posts ?? []).filter((p) => !(p.branchId && gone.has(p.branchId)));
    for (const p of db.posts) if (p.photoEntryId && goneEntries.has(p.photoEntryId)) p.photoEntryId = null;
    this.markShared(db);
    await this.write();
  }

  async account(): Promise<Account> {
    const db = await this.read();
    return { email: null, pendingEmail: null, isModerator: false, canShare: !!db.profile?.termsAcceptedAt };
  }

  async acceptTerms(version: string): Promise<void> {
    const db = await this.read();
    if (db.profile) {
      db.profile.termsAcceptedAt = this.now();
      db.profile.termsVersion = version;
    }
    await this.write();
  }

  async startLinkEmail(_email: string): Promise<void> {
    throw new Error(LOCAL_ONLY);
  }

  async finishLinkEmail(_email: string, _code: string): Promise<void> {
    throw new Error(LOCAL_ONLY);
  }

  async startSignIn(_email: string): Promise<void> {
    throw new Error(LOCAL_ONLY);
  }

  async finishSignIn(_email: string, _code: string): Promise<void> {
    throw new Error(LOCAL_ONLY);
  }

  async deleteAccount(): Promise<void> {
    await this.signOut();
  }

  async reviewQueue(): Promise<ReviewItem[]> {
    return [];
  }

  async review(): Promise<void> {
    throw new Error('Review needs the online version.');
  }

  async photoChoices(kind: PostKind, branchId: string | null): Promise<PhotoChoice[]> {
    return this.choices(await this.read(), kind, branchId);
  }

  async sharePost(kind: PostKind, branchId: string | null, photoEntryId: string | null): Promise<Post> {
    const db = await this.read();
    if (kind === 'branch' && !db.branches.some((b) => b.id === branchId)) throw new Error('That branch no longer exists.');
    if (photoEntryId && !this.choices(db, kind, branchId).some((c) => c.entryId === photoEntryId))
      throw new Error('A post can only show a photo that is already on that branch.');
    const posts = (db.posts ??= []);
    let post = posts.find((p) => p.kind === kind && (kind === 'tree' || p.branchId === branchId));
    if (post) post.photoEntryId = photoEntryId;
    else {
      post = { id: randomUUID(), kind, branchId: kind === 'branch' ? branchId : null, photoEntryId, content: null, checkStatus: 'approved', createdAt: this.now() };
      posts.push(post);
    }
    this.markShared(db);
    await this.write();
    const tree = (await this.loadTree())!;
    return tree.posts.find((p) => p.id === post!.id)!;
  }

  async unsharePost(postId: string): Promise<void> {
    const db = await this.read();
    db.posts = (db.posts ?? []).filter((p) => p.id !== postId);
    this.markShared(db);
    await this.write();
  }

  /** Keep the old visibility flags in step with the posts. */
  private markShared(db: LocalDb) {
    const posts = db.posts ?? [];
    if (db.profile) db.profile.treeVisibility = posts.some((p) => p.kind === 'tree') ? 'shared' : 'private';
    for (const b of db.branches) b.visibility = posts.some((p) => p.branchId === b.id) ? 'shared' : 'private';
  }

  async requestModeration(): Promise<void> {
    // Nothing leaves this device, so there is nothing to check.
  }

  async listFeed(before?: string | null): Promise<FeedPost[]> {
    const db = await this.read();
    const tree = await this.loadTree();
    const blocked = new Set((db.blocks ?? []).map((b) => b.userId));
    const reported = new Set((db.reports ?? []).map((r) => r.postId));
    const mine: FeedPost[] = (tree?.posts ?? []).map((p) => ({
      id: p.id,
      kind: p.kind,
      ownerId: db.userId,
      content: p.content!,
      approvedAt: p.createdAt,
      mine: true,
      photoUrl: p.content?.photoPath ? this.choices(db, p.kind, p.branchId).find((c) => c.photoPath === p.content!.photoPath)?.photoUrl : null,
    }));
    const others = (db.others ?? []).filter((p) => !blocked.has(p.ownerId) && !reported.has(p.id));
    return [...mine, ...others]
      .filter((p) => !before || p.approvedAt < before)
      .sort((a, b) => (a.approvedAt < b.approvedAt ? 1 : -1))
      .slice(0, 20);
  }

  async reportPost(postId: string, reason: ReportReason, note?: string | null): Promise<void> {
    const db = await this.read();
    (db.reports ??= []).push({ postId, reason, note: note ?? null });
    await this.write();
  }

  async blockUser(userId: string): Promise<void> {
    const db = await this.read();
    if (userId === db.userId) return;
    const name = (db.others ?? []).find((p) => p.ownerId === userId)?.content.ownerName ?? 'Someone';
    db.blocks = [...(db.blocks ?? []).filter((b) => b.userId !== userId), { userId, displayName: name }];
    await this.write();
  }

  async unblockUser(userId: string): Promise<void> {
    const db = await this.read();
    db.blocks = (db.blocks ?? []).filter((b) => b.userId !== userId);
    await this.write();
  }

  async listBlocked(): Promise<BlockedUser[]> {
    return [...((await this.read()).blocks ?? [])];
  }

  async signOut(): Promise<void> {
    this.db = null;
    await AsyncStorage.removeItem(KEY);
  }
}
