// Moderators: reported and hidden posts, with what people said. Keep it, remove it, or remove
// everything the owner shared and stop them sharing.
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Confirm } from '../components/Confirm';
import { PostCard } from '../components/PostCard';
import { ErrorText, Para, Screen } from '../components/Screen';
import { REPORT_REASONS } from '../data/posts';
import { useTree } from '../data/TreeProvider';
import { colors, fonts } from '../theme';
import type { ReviewAction, ReviewItem } from '../types';

const reasonLabel = (r: string) => REPORT_REASONS.find((x) => x.reason === r)?.label ?? r;

export default function ReviewScreen() {
  const { reviewQueue, review } = useTree();
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banning, setBanning] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setItems(await reviewQueue());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setItems([]);
    }
  }, [reviewQueue]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const act = async (item: ReviewItem, action: ReviewAction) => {
    setBusy(item.postId);
    try {
      await review(item.postId, action, action === 'ban' ? item.reasons.join(', ') : null);
      setBanning(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title="Reported posts">
      <Para soft>Hidden posts come first. Aim to decide within a day: the terms promise it.</Para>
      <ErrorText>{error}</ErrorText>
      {!items ? (
        <ActivityIndicator color={colors.ink} />
      ) : items.length === 0 ? (
        <Para testID="review-empty">Nothing to review.</Para>
      ) : (
        items.map((item) => (
          <View key={item.postId} style={styles.item} testID={`review-${item.postId}`}>
            <Text style={styles.status}>
              {item.hidden ? 'Hidden · ' : ''}
              {item.openReports} {item.openReports === 1 ? 'report' : 'reports'}
              {item.reasons.length ? `: ${item.reasons.map(reasonLabel).join(', ')}` : ''}
            </Text>
            {item.notes.map((n, i) => (
              <Text key={i} style={styles.note}>
                “{n}”
              </Text>
            ))}
            <PostCard content={item.content} photoUrl={item.photoUrl} when={item.firstReportedAt} />
            {banning === item.postId ? (
              <Confirm
                message={`Remove everything ${item.ownerName} shared and stop them sharing again?`}
                confirmLabel="Remove and ban"
                busy={busy === item.postId}
                onCancel={() => setBanning(null)}
                onConfirm={() => act(item, 'ban')}
              />
            ) : (
              <View style={styles.actions}>
                <Action testID="review-keep" label="Keep" onPress={() => act(item, 'keep')} disabled={busy === item.postId} />
                <Action testID="review-remove" label="Remove post" onPress={() => act(item, 'remove')} disabled={busy === item.postId} danger />
                {!item.ownerBanned && (
                  <Action testID="review-ban" label="Ban owner" onPress={() => setBanning(item.postId)} disabled={busy === item.postId} danger />
                )}
              </View>
            )}
          </View>
        ))
      )}
    </Screen>
  );
}

function Action({ label, onPress, disabled, danger, testID }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.action, danger && styles.danger, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={[styles.actionText, danger && { color: '#9b3b2f' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  item: { gap: 8, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.paperEdge },
  status: { fontFamily: fonts.italic, fontSize: 16, color: colors.ink },
  note: { fontFamily: fonts.italic, fontSize: 15, color: colors.inkSoft },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  action: { borderWidth: 1.2, borderColor: colors.inkSoft, borderRadius: 18, paddingVertical: 7, paddingHorizontal: 14 },
  danger: { borderColor: '#9b3b2f' },
  actionText: { fontFamily: fonts.body, fontSize: 16, color: colors.ink },
});
