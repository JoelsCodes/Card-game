// A scrolling page with a back link and a title: the frame for the account, legal, review and edit screens.
import { router } from 'expo-router';
import React from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts } from '../theme';
import { Page } from './ui';

export function Screen({ title, back = 'Back', right, children }: { title: string; back?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Page>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12} testID="back">
            <Text style={styles.back}>‹ {back}</Text>
          </Pressable>
          {right}
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>{title}</Text>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}

export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <Text style={styles.sectionTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

export function Para({ children, soft, testID }: { children: React.ReactNode; soft?: boolean; testID?: string }) {
  return (
    <Text testID={testID} style={[styles.para, soft && styles.soft]}>
      {children}
    </Text>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return children ? <Text style={styles.error}>{children}</Text> : null;
}

/** A left-aligned field with a label, for forms. */
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.inkFaint} {...props} style={[styles.input, props.multiline && styles.multi, props.style]} />
    </View>
  );
}

export function TextLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={8} style={{ paddingVertical: 6 }}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 },
  back: { fontFamily: fonts.italic, fontSize: 18, color: colors.inkSoft },
  body: { padding: 20, paddingBottom: 80, gap: 10 },
  title: { fontFamily: fonts.title, fontSize: 30, color: colors.ink, marginBottom: 4 },
  section: { gap: 10, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.paperEdge },
  sectionTitle: { fontFamily: fonts.italic, fontSize: 18, color: colors.ink },
  para: { fontFamily: fonts.body, fontSize: 17, lineHeight: 25, color: colors.ink },
  soft: { color: colors.inkSoft },
  error: { fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: '#9b3b2f' },
  label: { fontFamily: fonts.italic, fontSize: 15, color: colors.inkSoft },
  input: {
    fontFamily: fonts.body,
    fontSize: 19,
    color: colors.ink,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.ink,
    paddingVertical: 8,
    paddingHorizontal: 2,
  },
  multi: { borderWidth: 1.2, borderColor: colors.inkFaint, borderRadius: 8, padding: 10, minHeight: 120, textAlignVertical: 'top' },
  link: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft, textDecorationLine: 'underline' },
});
