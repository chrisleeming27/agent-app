// Web build of DateField: the browser's own date input, which is keyboard and
// screen-reader friendly and opens a calendar on click.

import { useId } from "react";
import { Text, View } from "react-native";

import { color, font, radius, space } from "@/theme/tokens";
import { type DateFieldProps, dateFieldStyles as styles } from "./dateFieldStyles";

const c = color.light;

export function DateField({ label, value, onChange, max, hint, error }: DateFieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <View>
      <label htmlFor={id} style={{ fontFamily: font.sansSemiBold, fontSize: 16, color: c.ink, marginBottom: space[3], display: "block" }}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        max={max}
        required
        aria-describedby={error || hint ? noteId : undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        style={{
          boxSizing: "border-box",
          width: "100%",
          minHeight: 50,
          padding: `12px ${space[4]}px`,
          border: `1px solid ${error ? c.ink : c.inkMuted}`,
          borderRadius: radius.sm,
          background: "transparent",
          color: c.ink,
          fontFamily: font.sans,
          fontSize: 16,
        }}
      />
      {error ? (
        <Text nativeID={noteId} style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text nativeID={noteId} style={styles.hint}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
