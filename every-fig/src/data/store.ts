import type { Branch, Entry, NewEntry, TreeData, Visibility } from '../types';

/** Everything the app reads or writes. Two implementations: Supabase and local (dev). */
export interface TreeStore {
  readonly mode: 'supabase' | 'local';
  /** Make sure there is a signed-in user (anonymous at first). Returns the user id. */
  ensureSession(): Promise<string>;
  /** The signed-in user's tree, or null if they have not finished onboarding. */
  loadTree(): Promise<TreeData | null>;
  completeOnboarding(name: string, choices: string[], trying: string): Promise<void>;
  /** A new path: a new branch off the trunk, with its first entry. */
  createBranch(title: string, first: NewEntry): Promise<{ branch: Branch; entry: Entry }>;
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
