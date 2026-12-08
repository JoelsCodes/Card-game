// Step 3: "Name a few choices that make you." Each becomes a starting branch.
import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Body, Chip, InkButton, InkInput, Page, Title } from '../../components/ui';
import { cleanName } from '../../data/store';
import { useDraft } from '../../onboarding/draft';

const MAX_CHOICES = 8;

export default function ChoicesStep() {
  const { choices, setChoices } = useDraft();
  const [text, setText] = useState('');

  const add = () => {
    const c = cleanName(text);
    if (!c || choices.length >= MAX_CHOICES) return;
    if (!choices.some((x) => x.toLowerCase() === c.toLowerCase())) setChoices([...choices, c]);
    setText('');
  };

  // Whatever is still in the box counts too, so "Next" never drops an answer.
  const pending = cleanName(text);
  const all = pending && !choices.includes(pending) ? [...choices, pending] : choices;
  const next = () => {
    if (!all.length) return;
    setChoices(all);
    router.push('/onboarding/trying');
  };

  return (
    <Page>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
          <Title>Name a few choices that make you.</Title>
          <Body>A city you moved to, a craft, a person you became. Each one grows into a branch.</Body>
          <InkInput
            testID="choice-input"
            value={text}
            onChangeText={setText}
            placeholder={choices.length ? 'And another…' : 'e.g. Becoming a teacher'}
            maxLength={80}
            returnKeyType="done"
            blurOnSubmit={false}
            onSubmitEditing={add}
          />
          <InkButton testID="choice-add" label="+ Add" variant="quiet" disabled={!pending || choices.length >= MAX_CHOICES} onPress={add} />
          <View style={styles.chips}>
            {choices.map((c) => (
              <Chip key={c} label={c} onRemove={() => setChoices(choices.filter((x) => x !== c))} />
            ))}
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <InkButton testID="choices-next" label="Next" disabled={!all.length} onPress={next} />
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { paddingHorizontal: 32, paddingTop: 56, gap: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  footer: { paddingHorizontal: 36, paddingBottom: 20 },
});
