import { StyleSheet, Text, View } from "react-native";

import { color, font, radius } from "@/theme/tokens";

// design/design-system/components/SourceTag. Brass appears only here, for
// "Confirmed by agent".
export function SourceTag({ label, record }: { label: string; record?: boolean }) {
  const dot =
    label === "Confirmed by agent"
      ? color.light.accent
      : label === "Public record" || record
        ? color.light.link
        : color.light.inkMuted;
  return (
    <View style={styles.tag} accessibilityLabel={`Source: ${label}`}>
      <View style={[styles.dot, { backgroundColor: dot }]} />
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.light.line,
    backgroundColor: color.light.surface,
    alignSelf: "flex-end",
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  text: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: color.light.ink },
});
