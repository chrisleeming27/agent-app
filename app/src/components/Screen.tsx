import { router } from "expo-router";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LogoMark } from "@/components/Logo";
import { color, font, space } from "@/theme/tokens";

/** Back to the listings list from anywhere, clearing the screens in between. */
export function goHome() {
  if (router.canDismiss()) router.dismissAll();
  else router.replace("/");
}

/** Back one screen, or home if there's nothing to go back to (e.g. a refreshed web page). */
export function goBack() {
  if (router.canGoBack()) router.back();
  else goHome();
}

const c = color.light;

/** Top bar with a back arrow, centred title and a home mark, as in design/screens/review-signoff.html. */
export function TopBar({ title, onBack = goBack }: { title: string; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + space[3] }]}>
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back} hitSlop={8}>
          <Text style={styles.backText}>←</Text>
        </Pressable>
      ) : (
        <View style={styles.back} />
      )}
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Home: your listings" onPress={goHome} style={styles.back} hitSlop={8}>
        <LogoMark size={24} />
      </Pressable>
    </View>
  );
}

/** Scrolling body with an optional fixed bottom bar for the screen's actions. */
export function Screen({ children, bottom }: { children: ReactNode; bottom?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {bottom ? <View style={[styles.bottom, { paddingBottom: insets.bottom + space[4] }]}>{bottom}</View> : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space[4],
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
    backgroundColor: c.surface,
  },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  backText: { fontSize: 22, color: c.ink },
  title: { flex: 1, textAlign: "center", fontFamily: font.sansSemiBold, fontSize: 18, color: c.ink },
  body: { padding: space[5], paddingBottom: space[7] },
  bottom: {
    flexDirection: "row",
    gap: space[3],
    paddingHorizontal: space[5],
    paddingTop: space[4],
    backgroundColor: c.surfaceRaised,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.line,
  },
});
