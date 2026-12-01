// A date picker for one calendar day (YYYY-MM-DD). iOS and Android use the
// system picker; the web build uses <input type="date"> (DateField.web.tsx).

import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { formatDay } from "@/lib/settlement";
import { color } from "@/theme/tokens";
import { type DateFieldProps, dateFieldStyles as styles } from "./dateFieldStyles";

const c = color.light;


const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function DateField({ label, value, onChange, max, hint, error }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDay(value)}. Change date`}
        onPress={() => setOpen((o) => !o)}
        style={[styles.input, error ? { borderColor: c.ink } : null]}
      >
        <Text style={styles.value}>{formatDay(value)}</Text>
      </Pressable>
      {open ? (
        <DateTimePicker
          value={toDate(value)}
          mode="date"
          display={Platform.OS === "ios" ? "inline" : "default"}
          maximumDate={max ? toDate(max) : undefined}
          onChange={(e: DateTimePickerEvent, d?: Date) => {
            if (Platform.OS !== "ios") setOpen(false);
            if (e.type === "set" && d) onChange(toDay(d));
          }}
        />
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}
