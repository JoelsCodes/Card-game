import React from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TREE_ART } from '../tree/art';
import { colors, fonts } from '../theme';

/** A full-screen page of storybook paper. */
export function Page({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <ImageBackground source={TREE_ART.paper} resizeMode="repeat" imageStyle={styles.paperImage} style={styles.page}>
      <SafeAreaView style={[styles.safe, style]}>{children}</SafeAreaView>
    </ImageBackground>
  );
}

export function Title({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.title, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.body, style]}>{children}</Text>;
}

export function InkInput(props: TextInputProps) {
  return <TextInput placeholderTextColor={colors.inkFaint} {...props} style={[styles.input, props.style]} />;
}

export function InkButton({
  label,
  busy,
  variant = 'solid',
  style,
  ...rest
}: PressableProps & { label: string; busy?: boolean; variant?: 'solid' | 'quiet'; style?: StyleProp<ViewStyle> }) {
  const disabled = rest.disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      style={({ pressed }) => [
        variant === 'solid' ? styles.button : styles.quietButton,
        disabled && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'solid' ? colors.paper : colors.ink} />
      ) : (
        <Text style={variant === 'solid' ? styles.buttonText : styles.quietText}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Chip({ label, onRemove }: { label: string; onRemove?: () => void }) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipText}>{label}</Text>
      {onRemove && (
        <Pressable accessibilityLabel={`Remove ${label}`} hitSlop={10} onPress={onRemove}>
          <Text style={styles.chipX}>×</Text>
        </Pressable>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  paperImage: { width: '100%', height: '100%' },
  safe: { flex: 1 },
  title: { fontFamily: fonts.title, fontSize: 32, lineHeight: 40, color: colors.ink, textAlign: 'center' },
  body: { fontFamily: fonts.body, fontSize: 18, lineHeight: 26, color: colors.inkSoft, textAlign: 'center' },
  input: {
    fontFamily: fonts.body,
    fontSize: 22,
    color: colors.ink,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.ink,
    paddingVertical: 10,
    paddingHorizontal: 4,
    textAlign: 'center',
  },
  button: {
    backgroundColor: colors.ink,
    borderRadius: 26,
    paddingVertical: 14,
    paddingHorizontal: 32,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  quietButton: { paddingVertical: 12, paddingHorizontal: 20, alignItems: 'center' },
  buttonText: { fontFamily: fonts.body, fontSize: 19, color: colors.paper, letterSpacing: 0.3 },
  quietText: { fontFamily: fonts.italic, fontSize: 17, color: colors.inkSoft },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.2,
    borderColor: colors.inkSoft,
    backgroundColor: colors.wash,
    borderRadius: 18,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 10,
  },
  chipText: { fontFamily: fonts.body, fontSize: 17, color: colors.ink },
  chipX: { fontSize: 20, color: colors.inkSoft, lineHeight: 20 },
});
