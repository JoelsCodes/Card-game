// Step 1: "What's your name?"
import { router } from 'expo-router';
import React from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Body, InkButton, InkInput, Page, Title } from '../../components/ui';
import { cleanName } from '../../data/store';
import { useDraft } from '../../onboarding/draft';

export default function NameStep() {
  const { name, setName } = useDraft();
  const ok = cleanName(name).length > 0;
  const next = () => ok && router.push('/onboarding/plant');

  return (
    <Page>
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <Body style={styles.kicker}>Every Fig</Body>
          <Title>What's your name?</Title>
        </View>
        <InkInput
          testID="name-input"
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          autoFocus
          autoCapitalize="words"
          autoComplete="given-name"
          maxLength={60}
          returnKeyType="next"
          onSubmitEditing={next}
        />
        <InkButton testID="name-next" label="Plant my seed" disabled={!ok} onPress={next} style={styles.button} />
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 36, gap: 28 },
  top: { gap: 10 },
  kicker: { fontStyle: 'italic', letterSpacing: 2, fontSize: 15 },
  button: { marginTop: 12 },
});
