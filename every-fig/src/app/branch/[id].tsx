// A branch's entries, newest first. Share this branch on its own from here, or add a sub-path that forks off it.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Page } from '../../components/ui';
import { useTree } from '../../data/TreeProvider';
import { figCount } from '../../tree/layout';
import { colors, fonts } from '../../theme';
import type { Entry } from '../../types';

const KIND_LABEL = { note: 'Note', photo: 'Photo', journal: 'Journal' } as const;

export default function BranchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tree, listEntries } = useTree();
  const branch = tree?.branches.find((b) => b.id === id);
  const [entries, setEntries] = useState<Entry[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      listEntries(id).then((e) => live && setEntries(e));
      return () => {
        live = false;
      };
    }, [id, listEntries, tree]),
  );

  if (!branch) {
    return (
      <Page style={styles.center}>
        <Text style={styles.meta}>This branch could not be found.</Text>
      </Page>
    );
  }

  const post = tree?.posts.find((p) => p.kind === 'branch' && p.branchId === branch.id);
  const shared = !!post;
  const figs = entries ? figCount(entries) : 0;
  const newestFirst = entries ? [...entries].reverse() : null;
  const parent = branch.parentBranchId ? tree?.branches.find((b) => b.id === branch.parentBranchId) : undefined;
  const forks = tree?.branches.filter((b) => b.parentBranchId === branch.id).length ?? 0;
  const forkHere = (entryId?: string) =>
    router.push({ pathname: '/add', params: entryId ? { forkFrom: branch.id, forkEntry: entryId } : { forkFrom: branch.id } });

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹ Tree</Text>
        </Pressable>
        <Pressable
          testID="share-branch"
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/share', params: { kind: 'branch', id: branch.id } })}
          style={[styles.share, shared && styles.shareOn]}
        >
          <Text style={[styles.shareText, shared && styles.shareTextOn]}>{shared ? 'Branch shared' : 'Share branch'}</Text>
        </Pressable>
      </View>
      <View style={styles.titleRow}>
        <Text style={styles.title}>{branch.title}</Text>
        <Pressable
          testID="edit-branch"
          accessibilityLabel="Rename or delete this path"
          onPress={() => router.push({ pathname: '/edit', params: { branch: branch.id } })}
          hitSlop={10}
        >
          <Text style={styles.edit}>Edit</Text>
        </Pressable>
      </View>
      <Text style={styles.meta}>
        {branch.entryCount} {branch.entryCount === 1 ? 'entry' : 'entries'}
        {figs > 0 ? ` · bearing ${figs} ${figs === 1 ? 'fig' : 'figs'}` : ''}
        {forks > 0 ? ` · ${forks} ${forks === 1 ? 'sub-path' : 'sub-paths'}` : ''}
      </Text>
      {parent && (
        <Pressable onPress={() => router.replace(`/branch/${parent.id}`)} hitSlop={8}>
          <Text style={styles.meta}>A sub-path of “{parent.title}”</Text>
        </Pressable>
      )}

      {!newestFirst ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.ink} />
      ) : (
        <FlatList
          data={newestFirst}
          keyExtractor={(e) => e.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <EntryCard
              entry={item}
              onBranchOff={() => forkHere(item.id)}
              onEdit={() => router.push({ pathname: '/edit', params: { branch: branch.id, entry: item.id } })}
            />
          )}
        />
      )}

      <View style={styles.footer}>
        <Pressable
          testID="add-to-branch"
          onPress={() => router.push({ pathname: '/add', params: { branchId: branch.id } })}
          style={({ pressed }) => [styles.add, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.addText}>+ Add to this path</Text>
        </Pressable>
        <Pressable testID="fork-branch" onPress={() => forkHere()} hitSlop={8} style={styles.fork}>
          <Text style={styles.forkText}>+ Add a sub-path</Text>
        </Pressable>
      </View>
    </Page>
  );
}

function EntryCard({ entry, onBranchOff, onEdit }: { entry: Entry; onBranchOff: () => void; onEdit: () => void }) {
  const date = new Date(entry.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <View style={styles.card}>
      <Text style={styles.cardKind}>
        {KIND_LABEL[entry.kind]} · {date}
      </Text>
      <Text style={styles.cardName}>{entry.name}</Text>
      {entry.photoUrl ? <Image source={{ uri: entry.photoUrl }} style={styles.photo} resizeMode="cover" /> : null}
      {entry.body ? (
        <Text style={styles.cardBody} numberOfLines={entry.kind === 'journal' ? undefined : 6}>
          {entry.body}
        </Text>
      ) : null}
      <View style={styles.cardActions}>
        <Pressable testID={`branch-off-${entry.id}`} onPress={onBranchOff} hitSlop={8}>
          <Text style={styles.branchOff}>Start a sub-path here ↗</Text>
        </Pressable>
        <Pressable testID={`edit-${entry.id}`} onPress={onEdit} hitSlop={8}>
          <Text style={styles.branchOff}>Edit</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 },
  back: { fontFamily: fonts.italic, fontSize: 18, color: colors.inkSoft },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingRight: 20 },
  title: { fontFamily: fonts.title, fontSize: 30, color: colors.ink, paddingHorizontal: 20, marginTop: 14, flexShrink: 1 },
  edit: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft, textDecorationLine: 'underline' },
  cardActions: { flexDirection: 'row', gap: 18 },
  meta: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft, paddingHorizontal: 20, marginTop: 2 },
  share: { borderWidth: 1.2, borderColor: colors.inkSoft, borderRadius: 16, paddingVertical: 5, paddingHorizontal: 14 },
  shareOn: { backgroundColor: colors.leafDeep, borderColor: colors.leafDeep },
  shareText: { fontFamily: fonts.body, fontSize: 15, color: colors.inkSoft },
  shareTextOn: { color: colors.paper },
  list: { padding: 20, gap: 14, paddingBottom: 150 },
  card: {
    borderLeftWidth: 2,
    borderLeftColor: colors.leaf,
    paddingLeft: 14,
    paddingVertical: 6,
  },
  cardKind: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint },
  cardName: { fontFamily: fonts.body, fontSize: 21, color: colors.ink, marginTop: 2 },
  cardBody: { fontFamily: fonts.body, fontSize: 17, lineHeight: 25, color: colors.inkSoft, marginTop: 6 },
  photo: { width: '100%', height: 220, borderRadius: 8, marginTop: 8 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 20, paddingBottom: 30 },
  add: { backgroundColor: colors.ink, borderRadius: 26, paddingVertical: 14, alignItems: 'center' },
  addText: { fontFamily: fonts.body, fontSize: 19, color: colors.paper },
  fork: { alignItems: 'center', paddingTop: 12 },
  forkText: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft, textDecorationLine: 'underline' },
  branchOff: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint, marginTop: 6 },
});
