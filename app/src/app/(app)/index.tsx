// Placeholder home for signed-in agents. The real listings screen
// (design/screens/listings.html) is the next piece of work.

import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LogoMark } from "@/components/Logo";
import { Body, Heading, TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { color, font, space } from "@/theme/tokens";

export default function Home() {
  const insets = useSafeAreaInsets();
  const { agent, signOut } = useAuth();
  const firstName = agent?.display_name.split(" ")[0];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[5] }]}>
      <View style={styles.header}>
        <LogoMark size={28} />
        <Text style={styles.agency}>{agent?.agency_name ?? ""}</Text>
      </View>
      <View style={styles.rule} />

      <Heading style={{ marginTop: space[6] }}>Kia ora, {firstName}</Heading>
      <Body>No listings yet. Add your first one and send the vendor their questionnaire.</Body>

      <View style={{ flex: 1 }} />
      <View style={{ alignItems: "center" }}>
        <TextLink label="Sign out" onPress={signOut} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 28, backgroundColor: color.light.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  agency: { fontFamily: font.sansMedium, fontSize: 13, color: color.light.inkMuted },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.light.line, marginTop: space[4] },
});
