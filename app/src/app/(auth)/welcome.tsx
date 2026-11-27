// Welcome screen. Layout follows design/screens/onboarding.html.
// Sign-in and sign-up are the same step with an emailed code, so the design's
// two buttons collapse to one.

import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Body, Button, Heading } from "@/components/ui";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

export default function Welcome() {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <View style={[styles.hero, { paddingTop: insets.top }]}>
        <View style={[styles.block, styles.brass]} />
        <View style={[styles.block, styles.harbour]} />
        <Text style={styles.wordmark} accessibilityRole="header">
          {"Know My\nHome"}
        </Text>
      </View>

      <View style={[styles.body, { paddingBottom: insets.bottom + space[5] }]}>
        <Heading>Every fact, on the record.</Heading>
        <Body>
          Send your vendor a short questionnaire, review the answers against public records, and
          hand buyers a fact sheet you'd stand behind.
        </Body>

        <View style={{ flex: 1 }} />

        <Button label="Continue with your email" onPress={() => router.push("/email")} />
        <Text style={styles.footnote}>For licensed New Zealand real estate professionals.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.surface },
  hero: {
    height: 340,
    backgroundColor: c.brand,
    overflow: "hidden",
    justifyContent: "flex-end",
    paddingHorizontal: 28,
    paddingBottom: space[6],
  },
  block: { position: "absolute" },
  brass: { width: 120, height: 120, top: -24, right: -24, backgroundColor: c.accent },
  harbour: { width: 64, height: 64, top: 70, right: 56, backgroundColor: c.link },
  wordmark: { fontFamily: font.serif, fontSize: 34, lineHeight: 36, color: c.surface },
  body: { flex: 1, paddingHorizontal: 28, paddingTop: space[6] },
  footnote: {
    fontFamily: font.sans,
    fontSize: 12,
    lineHeight: 16,
    color: c.inkMuted,
    textAlign: "center",
    marginTop: space[5],
  },
});
