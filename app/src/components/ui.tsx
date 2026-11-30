// Shared building blocks, mirroring the Know My Home design system
// (design/design-system/). Two button weights only: primary (brand fill) and
// secondary (outline). No cards, no shadows — hairlines and spacing.
// Control outlines (secondary buttons, inputs, chips) use inkMuted, not line:
// WCAG 1.4.11 needs 3:1 for a control's edge and line is 1.3:1 on surface.
// line stays for hairline dividers.

import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
} from "react-native";

import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  busy?: boolean;
};

export function Button({ label, onPress, variant = "primary", disabled, busy }: ButtonProps) {
  const primary = variant === "primary";
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: pressed ? c.brandPressed : c.brand, borderColor: c.brand }
          : { backgroundColor: pressed ? c.surfaceRaised : "transparent", borderColor: c.inkMuted },
        inactive && { opacity: 0.5 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={primary ? c.surface : c.ink} />
      ) : (
        <Text style={[styles.buttonText, { color: primary ? c.surface : c.ink }]}>{label}</Text>
      )}
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label: string; hint?: string; error?: string | null };

export function Field({ label, hint, error, style, ...input }: FieldProps) {
  return (
    <View style={{ marginBottom: space[5] }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.inkMuted}
        style={[styles.input, error ? { borderColor: c.ink } : null, style]}
        {...input}
      />
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Heading({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return (
    <Text accessibilityRole="header" style={[styles.heading, style]}>
      {children}
    </Text>
  );
}

export function Body({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return <Text style={[styles.body, style]}>{children}</Text>;
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={12}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: 14,
    paddingHorizontal: space[4],
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
  },
  buttonText: { fontFamily: font.sansSemiBold, fontSize: 16 },
  label: { fontFamily: font.sansSemiBold, fontSize: 16, color: c.ink, marginBottom: space[3] },
  input: {
    borderWidth: 1,
    borderColor: c.inkMuted,
    borderRadius: radius.sm,
    paddingVertical: 14,
    paddingHorizontal: space[4],
    fontFamily: font.sans,
    fontSize: 16,
    color: c.ink,
  },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted, marginTop: space[2] },
  // Errors stay in ink, not clay: clay (signal) is reserved for Rule 10.7 hazard flags.
  error: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.ink, marginTop: space[2] },
  heading: { fontFamily: font.serif, fontSize: 24, lineHeight: 29, color: c.ink, marginBottom: space[3] },
  body: { fontFamily: font.sans, fontSize: 16, lineHeight: 25, color: c.inkMuted },
  link: { fontFamily: font.sansSemiBold, fontSize: 15, color: c.link },
});
