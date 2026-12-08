// Edit an entry (its name and text) or a path (its name); delete either.
// /edit?branch=<id>  or  /edit?branch=<id>&entry=<id>
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { Confirm, DangerLink } from '../components/Confirm';
import { ErrorText, Field, Para, Screen } from '../components/Screen';
import { InkButton } from '../components/ui';
import { useTree } from '../data/TreeProvider';
import { colors } from '../theme';
import type { Entry } from '../types';

export default function EditScreen() {
  const { branch: branchId, entry: entryId } = useLocalSearchParams<{ branch: string; entry?: string }>();
  const { tree, listEntries, updateEntry, deleteEntry, renameBranch, deleteBranch } = useTree();
  const branch = tree?.branches.find((b) => b.id === branchId);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [count, setCount] = useState(0);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!branch || loaded) return;
    if (!entryId) {
      setName(branch.title);
      setLoaded(true);
      return;
    }
    listEntries(branch.id).then((list) => {
      const e = list.find((x) => x.id === entryId) ?? null;
      setEntry(e);
      setCount(list.length);
      setName(e?.name ?? '');
      setBody(e?.body ?? '');
      setLoaded(true);
    });
  }, [branch, entryId, listEntries, loaded]);

  if (!branch || (entryId && loaded && !entry)) {
    return (
      <Screen title="Not found">
        <Para>This has been deleted.</Para>
      </Screen>
    );
  }
  if (!loaded) {
    return (
      <Screen title="">
        <ActivityIndicator color={colors.ink} />
      </Screen>
    );
  }

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const subPaths = (tree?.branches ?? []).filter((b) => b.parentBranchId === branch.id).length;
  const forksHere = entry ? (tree?.branches ?? []).filter((b) => b.forkEntryId === entry.id).length : 0;

  if (entry) {
    const only = count <= 1;
    return (
      <Screen title="Edit entry">
        <Para soft>On “{branch.title}”</Para>
        <Field testID="edit-name" label="Name" value={name} onChangeText={setName} maxLength={120} />
        {entry.photoUrl ? <Image source={{ uri: entry.photoUrl }} style={styles.photo} resizeMode="cover" /> : null}
        <Field
          testID="edit-body"
          label={entry.kind === 'journal' ? 'Journal' : entry.kind === 'photo' ? 'Caption' : 'Note'}
          value={body}
          onChangeText={setBody}
          multiline
        />
        <ErrorText>{error}</ErrorText>
        <InkButton
          testID="edit-save"
          label="Save"
          disabled={!name.trim()}
          busy={busy === 'save'}
          onPress={() => run('save', async () => {
            await updateEntry(entry.id, { name, body });
            router.back();
          })}
        />
        <View style={styles.danger}>
          {only ? (
            <Para soft>This is the only entry on this path. To remove it, delete the path.</Para>
          ) : confirming ? (
            <Confirm
              testID="delete-entry-confirm"
              message={`Delete “${entry.name}”?${forksHere ? ` The ${forksHere === 1 ? 'sub-path that grows' : `${forksHere} sub-paths that grow`} from it will grow from the entry before it.` : ''} This cannot be undone.`}
              confirmLabel="Delete entry"
              busy={busy === 'delete'}
              onCancel={() => setConfirming(false)}
              onConfirm={() => run('delete', async () => {
                await deleteEntry(entry.id);
                router.back();
              })}
            />
          ) : (
            <DangerLink testID="delete-entry" label="Delete this entry" onPress={() => setConfirming(true)} />
          )}
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Edit path">
      <Field testID="edit-name" label="Name" value={name} onChangeText={setName} maxLength={80} />
      <ErrorText>{error}</ErrorText>
      <InkButton
        testID="edit-save"
        label="Save"
        disabled={!name.trim()}
        busy={busy === 'save'}
        onPress={() => run('save', async () => {
          await renameBranch(branch.id, name);
          router.back();
        })}
      />
      <View style={styles.danger}>
        {confirming ? (
          <Confirm
            testID="delete-branch-confirm"
            message={`Delete “${branch.title}” and its ${branch.entryCount} ${branch.entryCount === 1 ? 'entry' : 'entries'}${subPaths ? `, with its ${subPaths === 1 ? 'sub-path' : `${subPaths} sub-paths`}` : ''}? Its photos go too. This cannot be undone.`}
            confirmLabel="Delete path"
            busy={busy === 'delete'}
            onCancel={() => setConfirming(false)}
            onConfirm={() => run('delete', async () => {
              await deleteBranch(branch.id);
              router.dismissTo('/tree');
            })}
          />
        ) : (
          <DangerLink testID="delete-branch" label="Delete this path" onPress={() => setConfirming(true)} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', height: 200, borderRadius: 8 },
  danger: { marginTop: 24 },
});
