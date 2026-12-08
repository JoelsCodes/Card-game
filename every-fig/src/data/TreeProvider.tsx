import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
import { LocalStore } from './localStore';
import type { TreeStore } from './store';
import { supabase } from './supabase';
import { SupabaseStore } from './supabaseStore';

export const store: TreeStore = supabase ? new SupabaseStore(supabase) : new LocalStore();

type Status = 'loading' | 'needsOnboarding' | 'ready' | 'error';

interface TreeContextValue {
  status: Status;
  error: string | null;
  tree: TreeData | null;
  mode: TreeStore['mode'];
  /** The branch that grew most recently in this session (the tree glides to it). */
  lastGrown: { branchId: string; at: number } | null;
  reload(): Promise<void>;
  completeOnboarding(name: string, choices: string[], trying: string): Promise<void>;
  createBranch(title: string, first: NewEntry, from?: ForkFrom | null): Promise<{ branch: Branch; entry: Entry }>;
  addEntry(branchId: string, entry: NewEntry): Promise<Entry>;
  listEntries(branchId: string): Promise<Entry[]>;
  updateEntry(entryId: string, edit: EntryEdit): Promise<void>;
  deleteEntry(entryId: string): Promise<void>;
  renameBranch(branchId: string, title: string): Promise<void>;
  deleteBranch(branchId: string): Promise<void>;
  account(): Promise<Account>;
  acceptTerms(version: string): Promise<void>;
  startLinkEmail(email: string): Promise<void>;
  finishLinkEmail(email: string, code: string): Promise<void>;
  startSignIn(email: string): Promise<void>;
  finishSignIn(email: string, code: string): Promise<void>;
  deleteAccount(): Promise<void>;
  reviewQueue(): Promise<ReviewItem[]>;
  review(postId: string, action: ReviewAction, reason?: string | null): Promise<void>;
  photoChoices(kind: PostKind, branchId: string | null): Promise<PhotoChoice[]>;
  sharePost(kind: PostKind, branchId: string | null, photoEntryId: string | null): Promise<Post>;
  unsharePost(postId: string): Promise<void>;
  listFeed(before?: string | null): Promise<FeedPost[]>;
  reportPost(postId: string, reason: ReportReason, note?: string | null): Promise<void>;
  blockUser(userId: string): Promise<void>;
  unblockUser(userId: string): Promise<void>;
  listBlocked(): Promise<BlockedUser[]>;
  signOut(): Promise<void>;
}

const TreeContext = createContext<TreeContextValue | null>(null);

export function TreeProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeData | null>(null);
  const [lastGrown, setLastGrownState] = useState<{ branchId: string; at: number } | null>(null);
  const setLastGrown = (branchId: string) => setLastGrownState({ branchId, at: Date.now() });

  const reload = useCallback(async () => {
    try {
      await store.ensureSession();
      const t = await store.loadTree();
      setTree(t);
      setStatus(t ? 'ready' : 'needsOnboarding');
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo<TreeContextValue>(
    () => ({
      status,
      error,
      tree,
      mode: store.mode,
      lastGrown,
      reload,
      async completeOnboarding(name, choices, trying) {
        await store.completeOnboarding(name, choices, trying);
        await reload();
      },
      async createBranch(title, first, from) {
        const res = await store.createBranch(title, first, from);
        await reload();
        setLastGrown(res.branch.id);
        return res;
      },
      async addEntry(branchId, entry) {
        const res = await store.addEntry(branchId, entry);
        await reload();
        setLastGrown(branchId);
        return res;
      },
      listEntries: (branchId) => store.listEntries(branchId),
      async updateEntry(entryId, edit) {
        await store.updateEntry(entryId, edit);
        await reload();
      },
      async deleteEntry(entryId) {
        await store.deleteEntry(entryId);
        await reload();
      },
      async renameBranch(branchId, title) {
        await store.renameBranch(branchId, title);
        await reload();
      },
      async deleteBranch(branchId) {
        await store.deleteBranch(branchId);
        await reload();
      },
      account: () => store.account(),
      async acceptTerms(version) {
        await store.acceptTerms(version);
        await reload();
      },
      startLinkEmail: (email) => store.startLinkEmail(email),
      finishLinkEmail: (email, code) => store.finishLinkEmail(email, code),
      startSignIn: (email) => store.startSignIn(email),
      async finishSignIn(email, code) {
        await store.finishSignIn(email, code);
        setTree(null);
        await reload();
      },
      async deleteAccount() {
        await store.deleteAccount();
        setTree(null);
        await reload();
      },
      reviewQueue: () => store.reviewQueue(),
      review: (postId, action, reason) => store.review(postId, action, reason),
      photoChoices: (kind, branchId) => store.photoChoices(kind, branchId),
      async sharePost(kind, branchId, photoEntryId) {
        const post = await store.sharePost(kind, branchId, photoEntryId);
        await reload();
        return post;
      },
      async unsharePost(postId) {
        await store.unsharePost(postId);
        await reload();
      },
      listFeed: (before) => store.listFeed(before),
      reportPost: (postId, reason, note) => store.reportPost(postId, reason, note),
      blockUser: (userId) => store.blockUser(userId),
      unblockUser: (userId) => store.unblockUser(userId),
      listBlocked: () => store.listBlocked(),
      async signOut() {
        await store.signOut();
        setTree(null);
        await reload();
      },
    }),
    [status, error, tree, reload, lastGrown],
  );

  return <TreeContext.Provider value={value}>{children}</TreeContext.Provider>;
}

export function useTree(): TreeContextValue {
  const ctx = useContext(TreeContext);
  if (!ctx) throw new Error('useTree must be used inside <TreeProvider>');
  return ctx;
}
