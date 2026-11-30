import { Pressable, StyleSheet, Text, View } from "react-native";

import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type Props = {
  options: { value: string; label: string; unsure?: boolean }[];
  value: string | null;
  onChange: (v: string) => void;
};

// Choice chips, as on design/screens/questionnaire.html. A "not sure"
// option uses a dashed outline.
export function Chips({ options, value, onChange }: Props) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              o.unsure && { borderStyle: "dashed", borderColor: c.inkMuted },
              on && (o.unsure ? styles.onUnsure : styles.on),
            ]}
          >
            <Text style={[styles.text, o.unsure && { color: c.inkMuted }, on && { fontFamily: font.sansSemiBold, color: o.unsure ? c.ink : c.brand }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  chip: { paddingVertical: 10, paddingHorizontal: space[4], borderRadius: radius.full, borderWidth: 1, borderColor: c.inkMuted },
  on: { borderWidth: 1.5, borderColor: c.brand, backgroundColor: "rgba(47, 74, 60, 0.08)" },
  onUnsure: { borderWidth: 1.5, borderColor: c.ink, backgroundColor: "rgba(28, 36, 32, 0.06)" },
  text: { fontFamily: font.sans, fontSize: 14, color: c.ink },
});
