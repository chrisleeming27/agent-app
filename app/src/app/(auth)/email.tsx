import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Body, Button, Field, Heading, TextLink } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { space } from "@/theme/tokens";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailScreen() {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    const email = value.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setError("Enter your email address, like name@agency.co.nz.");
      return;
    }
    setError(null);
    setBusy(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (sendError) {
      setError(
        sendError.status === 429
          ? "Too many codes sent to this address. Wait a minute, then try again."
          : "We couldn't send an email to that address. Check it and try again."
      );
      return;
    }
    router.push({ pathname: "/code", params: { email } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[5] }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextLink label="Back" onPress={() => router.back()} />
        <View style={{ height: space[6] }} />
        <Heading>What's your email address?</Heading>
        <Body style={{ marginBottom: space[6] }}>
          We'll email you a 6-digit code to sign in. No password to remember.
        </Body>
        <Field
          label="Email address"
          value={value}
          onChangeText={(t) => {
            setValue(t);
            if (error) setError(null);
          }}
          placeholder="name@agency.co.nz"
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="send"
          onSubmitEditing={sendCode}
          error={error}
        />
        <View style={{ flex: 1 }} />
        <Button label="Email me a code" onPress={sendCode} busy={busy} disabled={!value.trim()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 28 },
});
