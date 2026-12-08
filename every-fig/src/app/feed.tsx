// The feed: trees and branches others have shared (after automatic moderation), newest growth first.
// Every post can be reported or its owner blocked; blocked people are listed here to unblock.
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { PostCard } from '../components/PostCard';
import { Page } from '../components/ui';
import { REPORT_REASONS } from '../data/posts';
import { useTree } from '../data/TreeProvider';
import { colors, fonts } from '../theme';
import type { BlockedUser, FeedPost } from '../types';

type Sheet = { step: 'menu' | 'report' | 'done'; post: FeedPost; message?: string } | null;

export default function FeedScreen() {
  const { listFeed, reportPost, blockUser, unblockUser, listBlocked } = useTree();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [showBlocked, setShowBlocked] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [p, b] = await Promise.all([listFeed(), listBlocked()]);
      setPosts(p);
      setBlocked(b);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPosts([]);
    }
  }, [listFeed, listBlocked]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const act = async (fn: () => Promise<void>, message: string) => {
    if (!sheet) return;
    try {
      await fn();
      setSheet({ ...sheet, step: 'done', message });
      await refresh();
    } catch (e) {
      setSheet({ ...sheet, step: 'done', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹ Tree</Text>
        </Pressable>
        <Pressable testID="blocked-toggle" onPress={() => setShowBlocked((v) => !v)} hitSlop={8}>
          <Text style={styles.link}>{showBlocked ? 'Back to feed' : `Blocked${blocked.length ? ` (${blocked.length})` : ''}`}</Text>
        </Pressable>
      </View>
      <Text style={styles.title}>{showBlocked ? 'Blocked people' : 'Shared trees'}</Text>

      {showBlocked ? (
        <View style={styles.list}>
          {blocked.length === 0 && <Text style={styles.empty}>You haven't blocked anyone.</Text>}
          {blocked.map((b) => (
            <View key={b.userId} style={styles.blockRow}>
              <Text style={styles.blockName}>{b.displayName}</Text>
              <Pressable
                testID={`unblock-${b.userId}`}
                onPress={async () => {
                  await unblockUser(b.userId);
                  await refresh();
                }}
                hitSlop={8}
              >
                <Text style={styles.link}>Unblock</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : !posts ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.ink} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text style={styles.empty}>{error ?? 'Nothing shared yet. Share your tree or a branch and it shows here.'}</Text>
          }
          renderItem={({ item }) => (
            <PostCard
              testID={`post-${item.id}`}
              content={item.content}
              photoUrl={item.photoUrl}
              when={item.approvedAt}
              onMenu={item.mine ? undefined : () => setSheet({ step: 'menu', post: item })}
            />
          )}
        />
      )}

      <Modal transparent visible={!!sheet} animationType="fade" onRequestClose={() => setSheet(null)}>
        <Pressable style={styles.scrim} onPress={() => setSheet(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            {sheet?.step === 'menu' && (
              <>
                <Text style={styles.sheetTitle}>{sheet.post.content.ownerName}</Text>
                <SheetButton testID="report-post" label="Report this post" onPress={() => setSheet({ ...sheet, step: 'report' })} />
                <SheetButton
                  testID="block-user"
                  label={`Block ${sheet.post.content.ownerName}`}
                  note="You won't see each other's posts."
                  onPress={() => act(() => blockUser(sheet.post.ownerId), `Blocked. You can unblock from “Blocked”.`)}
                />
                <SheetButton label="Cancel" quiet onPress={() => setSheet(null)} />
              </>
            )}
            {sheet?.step === 'report' && (
              <>
                <Text style={styles.sheetTitle}>What's wrong with it?</Text>
                {REPORT_REASONS.map((r) => (
                  <SheetButton
                    key={r.reason}
                    testID={`reason-${r.reason}`}
                    label={r.label}
                    onPress={() => act(() => reportPost(sheet.post.id, r.reason), 'Thanks. The post is hidden from you and will be reviewed.')}
                  />
                ))}
                <SheetButton label="Cancel" quiet onPress={() => setSheet(null)} />
              </>
            )}
            {sheet?.step === 'done' && (
              <>
                <Text style={styles.sheetText} testID="sheet-message">
                  {sheet.message}
                </Text>
                <SheetButton testID="sheet-ok" label="OK" onPress={() => setSheet(null)} />
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </Page>
  );
}

function SheetButton({ label, note, quiet, onPress, testID }: { label: string; note?: string; quiet?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.sheetBtn, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.sheetBtnText, quiet && { color: colors.inkSoft, fontFamily: fonts.italic }]}>{label}</Text>
      {note && <Text style={styles.sheetNote}>{note}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 },
  back: { fontFamily: fonts.italic, fontSize: 18, color: colors.inkSoft },
  link: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft, textDecorationLine: 'underline' },
  title: { fontFamily: fonts.title, fontSize: 30, color: colors.ink, paddingHorizontal: 20, marginTop: 14 },
  list: { padding: 20, gap: 16, paddingBottom: 60 },
  empty: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft, textAlign: 'center', marginTop: 30 },
  blockRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.paperEdge },
  blockName: { fontFamily: fonts.body, fontSize: 19, color: colors.ink },
  scrim: { flex: 1, backgroundColor: 'rgba(59,47,37,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, paddingBottom: 34, gap: 2 },
  sheetTitle: { fontFamily: fonts.title, fontSize: 22, color: colors.ink, marginBottom: 6 },
  sheetText: { fontFamily: fonts.body, fontSize: 18, lineHeight: 25, color: colors.ink, marginBottom: 8 },
  sheetBtn: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.paperEdge },
  sheetBtnText: { fontFamily: fonts.body, fontSize: 19, color: colors.ink },
  sheetNote: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint },
});
