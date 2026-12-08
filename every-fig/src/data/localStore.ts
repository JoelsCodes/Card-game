/**
 * On-device store used when no Supabase project is configured (EXPO_PUBLIC_SUPABASE_URL unset).
 * Good for trying the app, previews and tests. Not synced, not shared.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { ART_COUNTS } from '../tree/art';
import { planPlacement } from '../tree/placement';
import { newSegmentLook } from '../tree/random';
import type { Branch, BranchOrigin, Entry, ForkFrom, Limb, NewEntry, Profile, TreeData, Visibility } from '../types';
import { cleanName, validateNewEntry, type TreeStore } from './store';

const KEY = 'everyfig:local:v1';

interface LocalDb {
  userId: string;
  profile: Profile | null;
  /** Missing in saves from before limbs existed. */
  limbs?: Limb[];
  branches: Branch[];
  entries: Entry[];
}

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
    return { profile: db.profile, limbs: db.limbs ?? [], branches, segments: db.entries };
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

  async setTreeVisibility(v: Visibility): Promise<void> {
    const db = await this.read();
    if (db.profile) db.profile.treeVisibility = v;
    await this.write();
  }

  async setBranchVisibility(branchId: string, v: Visibility): Promise<void> {
    const db = await this.read();
    const b = db.branches.find((x) => x.id === branchId);
    if (b) b.visibility = v;
    await this.write();
  }

  async signOut(): Promise<void> {
    this.db = null;
    await AsyncStorage.removeItem(KEY);
  }
}
