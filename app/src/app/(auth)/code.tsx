import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Body, Button, Field, Heading, TextLink } from "@/components/ui";
import { formatNz } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { color, font, space } from "@/theme/tokens";

const RESEND_AFTER_SECONDS = 30;

export default function CodeScreen() {
  const insets = useSafeAreaInsets();
  const { phone, email } = useLocalSearchParams<{ phone?: string; email?: string }>();
  const byEmail = !!email;
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_AFTER_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function verify(token = code) {
    if (token.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    let { error: verifyError } = await supabase.auth.verifyOtp(
      byEmail ? { email: email!, token, type: "email" } : { phone: phone!, token, type: "sms" }
    );
    if (verifyError && byEmail) {
      // A first-time email is a sign-up, and Supabase checks its code as type "signup".
      const retry = await supabase.auth.verifyOtp({ email: email!, token, type: "signup" });
      if (!retry.error) verifyError = null;
    }
    setBusy(false);
    if (verifyError) {
      setError(
        /expired/i.test(verifyError.message)
          ? "That code has expired. Send a new one below."
          : `That code didn't match. Check the ${byEmail ? "email" : "text"} and try again.`
      );
      return;
    }
    // Signed in. The root layout's guards move the agent on to setup or
    // their listings automatically.
  }

  async function resend() {
    setError(null);
    const { error: sendError } = await supabase.auth.signInWithOtp(byEmail ? { email: email! } : { phone: phone! });
    if (sendError) {
      setError("We couldn't send another code just now. Wait a minute, then try again.");
      return;
    }
    setCode("");
    setWait(RESEND_AFTER_SECONDS);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[5] }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextLink label={byEmail ? "Change email" : "Change number"} onPress={() => router.back()} />
        <View style={{ height: space[6] }} />
        <Heading>{byEmail ? "Enter the code we emailed you" : "Enter the code we texted you"}</Heading>
        <Body style={{ marginBottom: space[6] }}>{byEmail ? `Sent to ${email}. Check your junk folder if it doesn't arrive.` : `Sent to ${phone ? formatNz(phone) : "your mobile"}.`}</Body>

        <Field
          label="Code from the email"
          value={code}
          onChangeText={(t) => {
            const digits = t.replace(/\D/g, "").slice(0, 10);
            setCode(digits);
            if (error) setError(null);
          }}
          placeholder="Enter the code"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          // "sms-otp" is Android-only; browsers and iOS use the standard "one-time-code".
          autoComplete={Platform.OS === "android" ? "sms-otp" : "one-time-code"}
          autoFocus
          maxLength={10}
          error={error}
          style={styles.codeInput}
        />

        {wait > 0 ? (
          <Text style={styles.muted}>You can ask for a new code in {wait}s.</Text>
        ) : (
          <TextLink label="Send a new code" onPress={resend} />
        )}

        <View style={{ flex: 1 }} />
        <Button label="Sign in" onPress={() => verify()} busy={busy} disabled={code.length < 6} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 28 },
  codeInput: { fontSize: 24, letterSpacing: 8, fontVariant: ["tabular-nums"] },
  muted: { fontFamily: font.sans, fontSize: 15, color: color.light.inkMuted },
});
