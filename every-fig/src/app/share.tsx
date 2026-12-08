// Share your whole tree or one branch. A post shows names only (your name, the branch, entry titles),
// never journal text or notes, and at most one photo that is already on that branch.
// It reaches the feed once automatic moderation passes it.
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PostCard } from '../components/PostCard';
import { InkButton, Page } from '../components/ui';
import { defaultPhoto, snapshotOf } from '../data/posts';
import { useTree } from '../data/TreeProvider';
import { TERMS_VERSION } from '../legal';
import { colors, fonts } from '../theme';
import type { Entry, PhotoChoice, PostKind } from '../types';

const STATUS: Record<string, string> = {
  pending: 'Being checked. It shows in the feed once it passes.',
  approved: 'In the feed.',
  rejected: 'Held back by the automatic check, so the feed keeps the last version that passed. Try another photo or rename the entries.',
};

export default function ShareScreen() {
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const kind: PostKind = params.kind === 'branch' ? 'branch' : 'tree';
  const branchId = kind === 'branch' ? (params.id ?? null) : null;
  const { tree, mode, photoChoices, listEntries, sharePost, unsharePost, acceptTerms } = useTree();
  const [agreed, setAgreed] = useState(false);
  const branch = branchId ? tree?.branches.find((b) => b.id === branchId) : undefined;
  const post = tree?.posts.find((p) => p.kind === kind && (kind === 'tree' || p.branchId === branchId)) ?? null;

  const [choices, setChoices] = useState<PhotoChoice[] | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  // undefined = not chosen yet (use the post's photo, else the newest); null = no photo.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<'share' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    photoChoices(kind, branchId).then((c) => live && setChoices(c));
    if (branchId) listEntries(branchId).then((e) => live && setEntries(e));
    return () => {
      live = false;
    };
  }, [kind, branchId, photoChoices, listEntries]);

  const photoId = picked !== undefined ? picked : post ? post.photoEntryId : (defaultPhoto(choices ?? [])?.entryId ?? null);
  const photo = choices?.find((c) => c.entryId === photoId) ?? null;
  const preview = useMemo(() => {
    if (!tree || (kind === 'branch' && !branch)) return null;
    return snapshotOf(tree, kind, branchId, entries, photo);
  }, [tree, kind, branch, branchId, entries, photo]);

  if (!tree || (kind === 'branch' && !branch)) {
    return (
      <Page style={styles.center}>
        <Text style={styles.note}>This branch could not be found.</Text>
      </Page>
    );
  }

  const run = async (what: 'share' | 'stop') => {
    setBusy(what);
    setError(null);
    try {
      if (what === 'share') {
        if (needsTerms) await acceptTerms(TERMS_VERSION);
        await sharePost(kind, branchId, photoId);
      }
      else if (post) await unsharePost(post.id);
      setPicked(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const changed = post && photoId !== post.photoEntryId;
  const needsTerms = tree.profile.termsVersion !== TERMS_VERSION;

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.status} testID="share-status">
          {post ? (post.checkStatus === 'approved' ? 'Shared' : post.checkStatus === 'pending' ? 'Checking…' : 'Held back') : 'Private'}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title}>{kind === 'tree' ? 'Share your tree' : 'Share this branch'}</Text>
        <Text style={styles.note}>
          Others see your name, {kind === 'tree' ? 'the shape of your tree and how many entries it has' : 'the branch name and entry titles'}, and
          the photo you choose. Journal text and notes stay private.
        </Text>

        <Text style={styles.section}>Photo</Text>
        {!choices ? (
          <ActivityIndicator color={colors.ink} />
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
            <Pressable testID="photo-none" onPress={() => setPicked(null)} style={[styles.pick, styles.none, photoId === null && styles.pickOn]}>
              <Text style={styles.noneText}>No photo</Text>
            </Pressable>
            {choices.map((c, i) => (
              <Pressable
                key={c.entryId}
                testID={`photo-${i}`}
                accessibilityLabel={`Photo from “${c.name}”`}
                onPress={() => setPicked(c.entryId)}
                style={[styles.pick, photoId === c.entryId && styles.pickOn]}
              >
                {c.photoUrl ? <Image source={{ uri: c.photoUrl }} style={styles.pickImg} /> : <View style={styles.pickImg} />}
              </Pressable>
            ))}
          </ScrollView>
        )}
        {choices && choices.length === 0 && (
          <Text style={styles.small}>
            {kind === 'tree' ? 'No photos on your tree yet.' : 'No photos on this branch yet.'} Add a photo entry to show one.
          </Text>
        )}
        {photo && <Text style={styles.small}>From “{photo.name}”</Text>}

        <Text style={styles.section}>How it looks</Text>
        {preview && <PostCard content={preview} photoUrl={photo?.photoUrl} testID="share-preview" />}

        {post && (
          <Text style={styles.small} testID="share-check">
            {mode === 'local' ? 'Local mode: posts stay on this device, so nothing is checked or sent.' : STATUS[post.checkStatus]}
          </Text>
        )}
        {!post && (
          <Text style={styles.small}>
            {mode === 'local'
              ? 'Local mode: posts stay on this device, so nothing is checked or sent.'
              : 'Every post and photo is checked automatically before it appears. Anyone can report a post or block you.'}
          </Text>
        )}
        {needsTerms && (!post || changed) && (
          <Pressable
            testID="agree-terms"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            onPress={() => setAgreed((v) => !v)}
            style={styles.agree}
          >
            <View style={[styles.box, agreed && styles.boxOn]}>{agreed ? <Text style={styles.tick}>✓</Text> : null}</View>
            <Text style={styles.agreeText}>
              I agree to the{' '}
              <Text style={styles.inlineLink} onPress={() => router.push('/legal/terms')}>
                Terms of use
              </Text>
              . No harassment, hate, sexual or violent content: posts that break the rules are removed and their owners banned.
            </Text>
          </Pressable>
        )}
        {error && <Text style={styles.error}>{error}</Text>}

        <View style={styles.actions}>
          {(!post || changed) && (
            <InkButton
              testID="share-submit"
              label={post ? 'Update post' : 'Share'}
              disabled={needsTerms && !agreed}
              busy={busy === 'share'}
              onPress={() => run('share')}
            />
          )}
          {post && <InkButton testID="share-stop" variant="quiet" label="Stop sharing" busy={busy === 'stop'} onPress={() => run('stop')} />}
          <InkButton variant="quiet" label="See the feed" onPress={() => router.push('/feed')} />
        </View>
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  center: { justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 },
  back: { fontFamily: fonts.italic, fontSize: 18, color: colors.inkSoft },
  status: { fontFamily: fonts.italic, fontSize: 16, color: colors.leafDeep },
  body: { padding: 20, paddingBottom: 60, gap: 8 },
  title: { fontFamily: fonts.title, fontSize: 30, color: colors.ink },
  note: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.inkSoft },
  section: { fontFamily: fonts.italic, fontSize: 17, color: colors.ink, marginTop: 14 },
  photos: { gap: 10, paddingVertical: 4 },
  pick: { width: 74, height: 74, borderRadius: 10, borderWidth: 1.2, borderColor: colors.inkFaint, overflow: 'hidden' },
  pickOn: { borderWidth: 3, borderColor: colors.leafDeep },
  pickImg: { width: '100%', height: '100%', backgroundColor: colors.paperEdge },
  none: { alignItems: 'center', justifyContent: 'center' },
  noneText: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkSoft, textAlign: 'center' },
  small: { fontFamily: fonts.italic, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  error: { fontFamily: fonts.body, fontSize: 16, color: '#9b3b2f' },
  actions: { marginTop: 16, gap: 4 },
  agree: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginTop: 10 },
  box: { width: 24, height: 24, borderWidth: 1.5, borderColor: colors.ink, borderRadius: 5, marginTop: 2, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.leafDeep, borderColor: colors.leafDeep },
  tick: { color: colors.paper, fontSize: 16, lineHeight: 18 },
  agreeText: { flex: 1, fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: colors.ink },
  inlineLink: { textDecorationLine: 'underline' },
});
