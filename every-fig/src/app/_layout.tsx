import { EBGaramond_400Regular, EBGaramond_400Regular_Italic } from '@expo-google-fonts/eb-garamond';
import { IMFellEnglish_400Regular } from '@expo-google-fonts/im-fell-english';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TreeProvider } from '../data/TreeProvider';
import { colors } from '../theme';

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ IMFellEnglish_400Regular, EBGaramond_400Regular, EBGaramond_400Regular_Italic });
  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.paper }}>
      <SafeAreaProvider>
        <TreeProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
            <Stack.Screen name="tree" options={{ gestureEnabled: false, animation: 'fade' }} />
            <Stack.Screen name="add" options={{ presentation: 'modal' }} />
            <Stack.Screen name="branch/[id]" />
            <Stack.Screen name="share" />
            <Stack.Screen name="feed" />
            <Stack.Screen name="account" />
            <Stack.Screen name="signin" />
            <Stack.Screen name="legal/[doc]" />
            <Stack.Screen name="review" />
            <Stack.Screen name="edit" options={{ presentation: 'modal' }} />
          </Stack>
        </TreeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
