import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Body, Button, Field, Heading, TextLink } from "@/components/ui";
import { toNzE164 } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { space } from "@/theme/tokens";

export default function PhoneScreen() {
  const insets = useSafeAreaInsets();
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    const phone = toNzE164(number);
    if (!phone) {
      setError("Enter a New Zealand mobile number, like 021 123 4567.");
      return;
    }
    setError(null);
    setBusy(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({ phone });
    setBusy(false);
    if (sendError) {
      setError(
        sendError.status === 429
          ? "Too many codes sent to this number. Wait a minute, then try again."
          : "We couldn't send a text to that number. Check it and try again."
      );
      return;
    }
    router.push({ pathname: "/code", params: { phone } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[5] }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextLink label="Back" onPress={() => router.back()} />
        <View style={{ height: space[6] }} />
        <Heading>What's your mobile number?</Heading>
        <Body style={{ marginBottom: space[6] }}>
          We'll text you a 6-digit code to sign in. No password to remember.
        </Body>

        <Field
          label="Mobile number"
          value={number}
          onChangeText={(t) => {
            setNumber(t);
            if (error) setError(null);
          }}
          placeholder="021 123 4567"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          autoFocus
          returnKeyType="send"
          onSubmitEditing={sendCode}
          error={error}
          hint="New Zealand mobiles only for now."
        />

        <View style={{ flex: 1 }} />
        <Button label="Text me a code" onPress={sendCode} busy={busy} disabled={!number.trim()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 28 },
});
