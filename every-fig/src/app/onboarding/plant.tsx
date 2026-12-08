// Step 2: the seed is planted and sprouts.
import { router } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SeedPlanting } from '../../components/SeedPlanting';
import { Body, InkButton, Page, Title } from '../../components/ui';
import { useDraft } from '../../onboarding/draft';

export default function PlantStep() {
  const { name } = useDraft();
  const { width, height } = useWindowDimensions();
  const [sprouted, setSprouted] = useState(false);
  const onDone = useCallback(() => setSprouted(true), []);

  return (
    <Page style={styles.page}>
      <View style={styles.text}>
        <Title>Hello, {name.trim() || 'friend'}.</Title>
        <Body>{sprouted ? "Look, it's sprouting." : 'Here is your seed.'}</Body>
      </View>
      <SeedPlanting width={Math.min(width, 480)} height={Math.min(height * 0.5, 420)} onDone={onDone} />
      <View style={styles.footer}>
        {sprouted && (
          <Animated.View entering={FadeIn.duration(500)}>
            <Body style={styles.line}>You don't have to choose just one life.</Body>
            <InkButton testID="plant-next" label="Let it grow" onPress={() => router.replace('/onboarding/choices')} />
          </Animated.View>
        )}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { justifyContent: 'space-between', paddingVertical: 24 },
  text: { gap: 8, paddingHorizontal: 32, paddingTop: 32 },
  footer: { minHeight: 140, paddingHorizontal: 36, justifyContent: 'flex-end' },
  line: { marginBottom: 18, fontStyle: 'italic' },
});
