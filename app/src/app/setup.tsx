// First sign-in only: the details that go on the agent's fact sheets.
// Saved through the complete_agent_profile database function, so the app
// never needs direct insert rights on the agents table.

import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LogoMark } from "@/components/Logo";
import { Body, Button, Field, Heading, TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { space } from "@/theme/tokens";

export default function SetupScreen() {
  const insets = useSafeAreaInsets();
  const { refreshAgent, signOut } = useAuth();
  const [name, setName] = useState("");
  const [licence, setLicence] = useState("");
  const [agency, setAgency] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim()) {
      setError("Add your name as you'd like buyers to see it.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: saveError } = await supabase.rpc("complete_agent_profile", {
      p_display_name: name,
      p_license_number: licence,
      p_agency_name: agency,
    });
    if (saveError) {
      setBusy(false);
      setError("We couldn't save your details. Check your connection and try again.");
      return;
    }
    await refreshAgent(); // the root layout then moves on to the listings
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[5] }]}
        keyboardShouldPersistTaps="handled"
      >
        <LogoMark size={32} />
        <View style={{ height: space[6] }} />
        <Heading>A few details for your fact sheets</Heading>
        <Body style={{ marginBottom: space[6] }}>
          These appear on every fact sheet you sign off. You can change them later.
        </Body>

        <Field
          label="Your name"
          value={name}
          onChangeText={(t) => {
            setName(t);
            if (error) setError(null);
          }}
          placeholder="Aroha Ngata"
          textContentType="name"
          autoComplete="name"
          autoCapitalize="words"
          error={error}
        />
        <Field
          label="Licence number"
          value={licence}
          onChangeText={setLicence}
          placeholder="e.g. 10012345"
          hint="Your Real Estate Authority licence. Optional for now."
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <Field
          label="Agency"
          value={agency}
          onChangeText={setAgency}
          placeholder="e.g. Harcourts Ponsonby"
          textContentType="organizationName"
          autoCapitalize="words"
        />

        <View style={{ flex: 1, minHeight: space[5] }} />
        <Button label="Save and continue" onPress={save} busy={busy} />
        <View style={{ alignItems: "center", marginTop: space[5] }}>
          <TextLink label="Sign out" onPress={signOut} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 28 },
});
