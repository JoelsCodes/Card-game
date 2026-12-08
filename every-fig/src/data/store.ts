import type { Branch, Entry, ForkFrom, NewEntry, TreeData, Visibility } from '../types';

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
  setTreeVisibility(v: Visibility): Promise<void>;
  setBranchVisibility(branchId: string, v: Visibility): Promise<void>;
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
