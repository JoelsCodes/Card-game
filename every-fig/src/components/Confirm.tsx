// An inline "are you sure?" for things that cannot be undone (dialogs are unreliable on the web build).
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

export const DANGER = '#9b3b2f';

export function Confirm({
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  disabled,
  children,
  testID,
}: {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  testID?: string;
}) {
  const off = busy || disabled;
  return (
    <View style={styles.box}>
      <Text style={styles.message}>{message}</Text>
      {children}
      <View style={styles.row}>
        <Pressable onPress={onCancel} hitSlop={8} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!off }}
          disabled={off}
          onPress={onConfirm}
          style={({ pressed }) => [styles.danger, off && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.dangerText}>{busy ? 'One moment…' : confirmLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function DangerLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={8} style={{ paddingVertical: 10 }}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1.2, borderColor: DANGER, borderRadius: 12, padding: 14, gap: 10, backgroundColor: 'rgba(155,59,47,0.05)' },
  message: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.ink },
  row: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 18 },
  cancel: { paddingVertical: 8 },
  cancelText: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft },
  danger: { backgroundColor: DANGER, borderRadius: 20, paddingVertical: 9, paddingHorizontal: 18 },
  dangerText: { fontFamily: fonts.body, fontSize: 17, color: colors.paper },
  link: { fontFamily: fonts.italic, fontSize: 17, color: DANGER, textDecorationLine: 'underline' },
});
