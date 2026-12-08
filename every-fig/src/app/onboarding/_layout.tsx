import { Stack } from 'expo-router';
import React from 'react';
import { OnboardingDraftProvider } from '../../onboarding/draft';
import { colors } from '../../theme';

export default function OnboardingLayout() {
  return (
    <OnboardingDraftProvider>
      <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.paper } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="plant" options={{ gestureEnabled: false }} />
        <Stack.Screen name="choices" options={{ gestureEnabled: false }} />
        <Stack.Screen name="trying" />
      </Stack>
    </OnboardingDraftProvider>
  );
}
