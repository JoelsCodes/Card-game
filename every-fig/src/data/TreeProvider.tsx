import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Branch, Entry, ForkFrom, NewEntry, TreeData, Visibility } from '../types';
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
  setTreeVisibility(v: Visibility): Promise<void>;
  setBranchVisibility(branchId: string, v: Visibility): Promise<void>;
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
      async setTreeVisibility(v) {
        await store.setTreeVisibility(v);
        await reload();
      },
      async setBranchVisibility(branchId, v) {
        await store.setBranchVisibility(branchId, v);
        await reload();
      },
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
