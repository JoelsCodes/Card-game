// One post in the feed (or the share preview): a branch or a whole tree, names only, at most one photo.
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { TreeThumb } from '../tree/TreeCanvas';
import { colors, fonts } from '../theme';
import type { PostContent } from '../types';

const MAX_ENTRIES = 6;

export function PostCard({
  content,
  photoUrl,
  when,
  onMenu,
  testID,
}: {
  content: PostContent;
  photoUrl?: string | null;
  /** When it last grew / was approved. */
  when?: string | null;
  /** The ⋯ button (report, block). Left out on your own posts and in the preview. */
  onMenu?: () => void;
  testID?: string;
}) {
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 520) - 40 - 28;
  const date = when ? new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : null;

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.owner}>
            {content.ownerName}
            <Text style={styles.ownerSoft}>{content.kind === 'tree' ? "'s tree" : ' · a branch'}</Text>
          </Text>
          {date && <Text style={styles.when}>{date}</Text>}
        </View>
        {onMenu && (
          <Pressable accessibilityRole="button" accessibilityLabel="Report or block" onPress={onMenu} hitSlop={12} testID="post-menu">
            <Text style={styles.menu}>⋯</Text>
          </Pressable>
        )}
      </View>

      {content.kind === 'branch' ? (
        <>
          <Text style={styles.title}>{content.title}</Text>
          <Text style={styles.meta}>
            {content.entryCount} {content.entryCount === 1 ? 'entry' : 'entries'}
          </Text>
          {photoUrl ? <Image source={{ uri: photoUrl }} style={[styles.photo, { height: inner * 0.66 }]} resizeMode="cover" /> : null}
          <View style={styles.path}>
            {[...content.entries]
              .reverse()
              .slice(0, MAX_ENTRIES)
              .map((e, i) => (
                <View key={`${e.createdAt}-${i}`} style={styles.step}>
                  <View style={styles.leafDot} />
                  <Text style={styles.entry} numberOfLines={1}>
                    {e.name}
                  </Text>
                </View>
              ))}
            {content.entries.length > MAX_ENTRIES && (
              <Text style={styles.more}>and {content.entries.length - MAX_ENTRIES} earlier</Text>
            )}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.meta}>
            {content.branchCount} {content.branchCount === 1 ? 'branch' : 'branches'} · {content.entryCount}{' '}
            {content.entryCount === 1 ? 'entry' : 'entries'}
          </Text>
          <View style={styles.thumbRow}>
            <TreeThumb limbs={content.tree.limbs} branches={content.tree.branches} segments={content.tree.segments} width={inner} height={inner * 0.8} />
            {photoUrl ? (
              // Pinned in the corner like a snapshot tucked into a sketchbook.
              <Image source={{ uri: photoUrl }} style={[styles.pinned, { width: inner * 0.3, height: inner * 0.3 }]} resizeMode="cover" />
            ) : null}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.2,
    borderColor: colors.inkFaint,
    borderRadius: 14,
    padding: 14,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  owner: { fontFamily: fonts.title, fontSize: 20, color: colors.ink },
  ownerSoft: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft },
  when: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint },
  menu: { fontFamily: fonts.body, fontSize: 26, lineHeight: 26, color: colors.inkSoft, paddingHorizontal: 4 },
  title: { fontFamily: fonts.body, fontSize: 22, color: colors.ink, marginTop: 8 },
  meta: { fontFamily: fonts.italic, fontSize: 15, color: colors.inkSoft, marginTop: 2 },
  photo: { width: '100%', borderRadius: 8, marginTop: 10, borderWidth: 1, borderColor: colors.inkFaint },
  path: { marginTop: 10, borderLeftWidth: 2, borderLeftColor: colors.leaf, paddingLeft: 12, gap: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  leafDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.leafDeep, marginLeft: -16.5 },
  entry: { fontFamily: fonts.body, fontSize: 17, color: colors.ink, flex: 1 },
  more: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint },
  thumbRow: { marginTop: 6 },
  pinned: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    borderWidth: 5,
    borderColor: '#ffffff',
    borderRadius: 3,
    transform: [{ rotate: '4deg' }],
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
