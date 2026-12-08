// Add an entry: to a new path (new branch) or an existing one (that branch grows).
// A new path is a branch of its own (sprouting from a limb), or a sub-path that forks off its parent path.
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Body, InkButton, InkInput, Page, Title } from '../components/ui';
import { cleanName, QuotaError } from '../data/store';
import { useTree } from '../data/TreeProvider';
import { colors, fonts } from '../theme';
import type { EntryKind } from '../types';

const NEW = '__new__';
const KINDS: { kind: EntryKind; label: string }[] = [
  { kind: 'note', label: 'Note' },
  { kind: 'photo', label: 'Photo' },
  { kind: 'journal', label: 'Journal' },
];

export default function AddScreen() {
  const params = useLocalSearchParams<{ branchId?: string; forkFrom?: string; forkEntry?: string }>();
  const { tree, addEntry, createBranch } = useTree();
  const branches = [...(tree?.branches ?? [])].sort((a, b) => (a.lastGrownAt < b.lastGrownAt ? 1 : -1));

  const [target, setTarget] = useState<string>(params.branchId ?? NEW);
  const [pathTitle, setPathTitle] = useState('');
  /** '' = the trunk; otherwise the path this one grows out of. */
  const [growFrom, setGrowFrom] = useState<string>(params.forkFrom ?? '');
  const [kind, setKind] = useState<EntryKind>('note');
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNew = target === NEW;
  const ready = !!cleanName(name) && (!isNew || !!cleanName(pathTitle)) && (kind !== 'photo' || !!photoUri);

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: false });
    if (!res.canceled && res.assets[0]) setPhotoUri(res.assets[0].uri);
  };

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const entry = { kind, name, body: kind === 'photo' ? body || null : body, photoUri };
    try {
      if (isNew) {
        const from = growFrom
          ? { branchId: growFrom, entryId: growFrom === params.forkFrom ? (params.forkEntry ?? null) : null }
          : null;
        await createBranch(pathTitle, entry, from);
      }
      else await addEntry(target, entry);
      router.back();
    } catch (e) {
      setError(
        e instanceof QuotaError
          ? 'Your photo space is full for now.'
          : e instanceof Error
            ? e.message
            : 'Could not save. Try again.',
      );
      setBusy(false);
    }
  };

  return (
    <Page>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
          <View style={styles.headerRow}>
            <Pressable onPress={() => router.back()} hitSlop={12}>
              <Text style={styles.cancel}>Cancel</Text>
            </Pressable>
          </View>
          <Title style={styles.left}>Add to your tree</Title>

          <Text style={styles.label}>Which path?</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
            <Pill testID="path-new" label="+ A new path" on={isNew} onPress={() => setTarget(NEW)} />
            {branches.map((b) => (
              <Pill key={b.id} label={b.title} on={target === b.id} onPress={() => setTarget(b.id)} />
            ))}
          </ScrollView>
          {isNew && (
            <InkInput
              testID="path-title"
              value={pathTitle}
              onChangeText={setPathTitle}
              placeholder="Name the new path"
              maxLength={80}
              style={styles.leftInput}
            />
          )}
          {isNew && branches.length > 0 && (
            <>
              <Text style={styles.label}>Is it part of a bigger path?</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
                <Pill testID="from-trunk" label="No, its own path" on={growFrom === ''} onPress={() => setGrowFrom('')} />
                {branches.map((b) => (
                  <Pill key={b.id} testID={`from-${b.id}`} label={b.title} on={growFrom === b.id} onPress={() => setGrowFrom(b.id)} />
                ))}
              </ScrollView>
              <Text style={styles.hint}>
                {growFrom
                  ? params.forkEntry && growFrom === params.forkFrom
                    ? 'A sub-path: it forks off that path where you chose.'
                    : 'A sub-path: it forks off that path where it is now.'
                  : 'A new branch of its own, sprouting from one of the tree’s limbs.'}
              </Text>
            </>
          )}

          <Text style={styles.label}>What is it?</Text>
          <View style={styles.kinds}>
            {KINDS.map((k) => (
              <Pill key={k.kind} testID={`kind-${k.kind}`} label={k.label} on={kind === k.kind} onPress={() => setKind(k.kind)} />
            ))}
          </View>

          <InkInput
            testID="entry-name"
            value={name}
            onChangeText={setName}
            placeholder="Give it a name"
            maxLength={120}
            style={styles.leftInput}
          />

          {kind === 'photo' && (
            <Pressable onPress={pickPhoto} style={styles.photo}>
              {photoUri ? (
                <Image source={{ uri: photoUri }} style={styles.photoImg} resizeMode="cover" />
              ) : (
                <Text style={styles.photoText}>Choose a photo</Text>
              )}
            </Pressable>
          )}

          <InkInput
            testID="entry-body"
            value={body}
            onChangeText={setBody}
            placeholder={kind === 'journal' ? 'Write as much as you like…' : kind === 'photo' ? 'A caption (optional)' : 'A few words (optional)'}
            multiline
            style={[styles.leftInput, styles.bodyInput, kind === 'journal' && styles.journal]}
          />

          {error && <Body style={styles.error}>{error}</Body>}
        </ScrollView>
        <View style={styles.footer}>
          <InkButton
            testID="entry-save"
            label={isNew ? 'Grow a new branch' : 'Add to this branch'}
            busy={busy}
            disabled={!ready}
            onPress={save}
          />
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

function Pill({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.pill, on && styles.pillOn]}
    >
      <Text numberOfLines={1} style={[styles.pillText, on && styles.pillTextOn]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { paddingHorizontal: 24, paddingBottom: 24, gap: 14 },
  headerRow: { flexDirection: 'row', justifyContent: 'flex-start', paddingTop: 8 },
  cancel: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft },
  left: { textAlign: 'left' },
  label: { fontFamily: fonts.italic, fontSize: 16, color: colors.inkSoft, marginTop: 8 },
  hint: { fontFamily: fonts.italic, fontSize: 14, color: colors.inkFaint, marginTop: -6 },
  pills: { gap: 8, paddingRight: 24 },
  kinds: { flexDirection: 'row', gap: 8 },
  pill: {
    borderWidth: 1.2,
    borderColor: colors.inkFaint,
    borderRadius: 18,
    paddingVertical: 7,
    paddingHorizontal: 14,
    maxWidth: 220,
  },
  pillOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  pillText: { fontFamily: fonts.body, fontSize: 16, color: colors.ink },
  pillTextOn: { color: colors.paper },
  leftInput: { textAlign: 'left', fontSize: 20 },
  bodyInput: { minHeight: 70, textAlignVertical: 'top', fontSize: 18 },
  journal: { minHeight: 200 },
  photo: {
    height: 200,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: colors.inkFaint,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoImg: { width: '100%', height: '100%' },
  photoText: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft },
  error: { color: '#9a3b3b' },
  footer: { paddingHorizontal: 24, paddingBottom: 16 },
});
