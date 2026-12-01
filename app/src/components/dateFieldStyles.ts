// Shared by DateField.tsx (iOS/Android) and DateField.web.tsx.
import { StyleSheet } from "react-native";

import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

export type DateFieldProps = {
  label: string;
  value: string;
  onChange: (day: string) => void;
  max?: string;
  hint?: string;
  error?: string | null;
};

export const dateFieldStyles = StyleSheet.create({
  label: { fontFamily: font.sansSemiBold, fontSize: 16, color: c.ink, marginBottom: space[3] },
  input: {
    borderWidth: 1,
    borderColor: c.inkMuted,
    borderRadius: radius.sm,
    paddingVertical: 14,
    paddingHorizontal: space[4],
    minHeight: 50,
    justifyContent: "center",
  },
  value: { fontFamily: font.sans, fontSize: 16, color: c.ink },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted, marginTop: space[2] },
  error: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.ink, marginTop: space[2] },
});
