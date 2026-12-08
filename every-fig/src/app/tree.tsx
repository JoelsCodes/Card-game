// The tree: free to explore, + to add.
import { Redirect, router } from 'expo-router';
import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTree } from '../data/TreeProvider';
import { TreeCanvas } from '../tree/TreeCanvas';
import { colors, fonts } from '../theme';

export default function TreeScreen() {
  const { tree, status, lastGrown } = useTree();
  const insets = useSafeAreaInsets();
  const openBranch = useCallback((id: string) => router.push({ pathname: '/branch/[id]', params: { id } }), []);

  if (status !== 'ready' || !tree) return <Redirect href="/" />;
  const post = tree.posts.find((p) => p.kind === 'tree');
  const shared = !!post;
  const entries = tree.segments.length;

  return (
    <View style={styles.fill}>
      <TreeCanvas
        limbs={tree.limbs}
        branches={tree.branches}
        segments={tree.segments}
        onBranchPress={openBranch}
        focus={lastGrown}
        bottomInset={insets.bottom + 20}
        topInset={insets.top + 92}
      />

      <View pointerEvents="box-none" style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Text style={styles.name}>{tree.profile.displayName}'s tree</Text>
          <Text style={styles.meta}>
            {tree.branches.length} {tree.branches.length === 1 ? 'branch' : 'branches'} · {entries}{' '}
            {entries === 1 ? 'entry' : 'entries'}
          </Text>
          {entries <= 8 && <Text style={styles.hintText}>Drag to explore · tap a branch to open it</Text>}
        </View>
        <View style={styles.buttons}>
          <Pressable
            testID="open-account"
            accessibilityRole="button"
            accessibilityLabel="Your account"
            onPress={() => router.push('/account')}
            style={({ pressed }) => [styles.share, styles.me, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.shareText}>{tree.profile.displayName.trim().charAt(0).toUpperCase() || '?'}</Text>
          </Pressable>
          <Pressable
            testID="share-tree"
            accessibilityRole="button"
            accessibilityLabel={shared ? 'Your tree is shared' : 'Share your tree'}
            onPress={() => router.push({ pathname: '/share', params: { kind: 'tree' } })}
            style={({ pressed }) => [styles.share, shared && styles.shareOn, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.shareText, shared && styles.shareTextOn]}>
              {!shared ? 'Private' : post!.checkStatus === 'pending' ? 'Checking' : 'Shared'}
            </Text>
          </Pressable>
          <Pressable
            testID="open-feed"
            accessibilityRole="button"
            onPress={() => router.push('/feed')}
            style={({ pressed }) => [styles.share, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.shareText}>Feed</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        testID="add-button"
        accessibilityRole="button"
        accessibilityLabel="Add to your tree"
        onPress={() => router.push('/add')}
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 24 }, pressed && { transform: [{ scale: 0.95 }] }]}
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  name: { fontFamily: fonts.title, fontSize: 26, color: colors.ink },
  meta: { fontFamily: fonts.italic, fontSize: 15, color: colors.inkSoft, marginTop: 2 },
  share: {
    borderWidth: 1.2,
    borderColor: colors.inkSoft,
    borderRadius: 16,
    paddingVertical: 5,
    paddingHorizontal: 14,
    marginTop: 4,
    backgroundColor: 'rgba(251,248,241,0.85)',
  },
  buttons: { flexDirection: 'row-reverse', gap: 8, flexShrink: 0, marginLeft: 8 },
  me: { paddingHorizontal: 0, width: 34, alignItems: 'center' },
  shareOn: { backgroundColor: colors.leafDeep, borderColor: colors.leafDeep },
  shareText: { fontFamily: fonts.body, fontSize: 15, color: colors.inkSoft },
  shareTextOn: { color: colors.paper },
  fab: {
    position: 'absolute',
    right: 24,
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  fabText: { color: colors.paper, fontSize: 34, lineHeight: 38, fontFamily: fonts.body },
  hintText: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint, marginTop: 4 },
});
