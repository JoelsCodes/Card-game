// Step 4: "What's something new you're trying?" Becomes the newest branch; then onto the tree.
import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Body, InkButton, InkInput, Page, Title } from '../../components/ui';
import { cleanName } from '../../data/store';
import { useTree } from '../../data/TreeProvider';
import { useDraft } from '../../onboarding/draft';

export default function TryingStep() {
  const { name, choices, trying, setTrying } = useDraft();
  const { completeOnboarding } = useTree();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    if (!cleanName(trying)) return;
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding(name, choices, trying);
      router.replace('/tree');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not plant your tree. Try again.');
      setBusy(false);
    }
  };

  return (
    <Page>
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Title>What's something new you're trying?</Title>
        <Body>It will be the newest branch on your tree.</Body>
        <InkInput
          testID="trying-input"
          value={trying}
          onChangeText={setTrying}
          placeholder="e.g. Learning the cello"
          autoFocus
          maxLength={80}
          returnKeyType="done"
          onSubmitEditing={finish}
        />
        {error && <Body style={styles.error}>{error}</Body>}
        <InkButton testID="trying-finish" label="See my tree" busy={busy} disabled={!cleanName(trying)} onPress={finish} />
        <View />
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 32, gap: 22 },
  error: { color: '#9a3b3b' },
});
