import { Redirect } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Body, InkButton, Page, Title } from '../components/ui';
import { useTree } from '../data/TreeProvider';
import { colors } from '../theme';

export default function Index() {
  const { status, error, reload } = useTree();

  if (status === 'loading') {
    return (
      <Page style={styles.center}>
        <ActivityIndicator color={colors.ink} />
      </Page>
    );
  }
  if (status === 'error') {
    return (
      <Page style={styles.center}>
        <Title>Something went quiet</Title>
        <Body style={styles.gap}>{error}</Body>
        <View style={styles.gap}>
          <InkButton label="Try again" onPress={reload} />
        </View>
      </Page>
    );
  }
  return <Redirect href={status === 'ready' ? '/tree' : '/onboarding'} />;
}

const styles = StyleSheet.create({
  center: { justifyContent: 'center', alignItems: 'center', padding: 32 },
  gap: { marginTop: 16 },
});
