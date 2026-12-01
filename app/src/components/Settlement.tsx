// CHR-40: settlement and the retention rule, on the listing screen.
// The agent records the settlement date; 12 months later a daily job deletes
// the vendor's name, mobile number and uploads (run_settlement_retention).
// Signed-off versions and the audit trail are kept, without contact details.

import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { DateField } from "@/components/DateField";
import { Body, Button, TextLink } from "@/components/ui";
import { deletionDay, formatDay, formatNzDate, isValidDay, type Settlement, settlementError, todayNz } from "@/lib/settlement";
import { supabase } from "@/lib/supabase";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

export function SettlementSection({
  listingId,
  settlement,
  onChanged,
}: {
  listingId: string;
  settlement: Settlement;
  onChanged: (s: Settlement) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [day, setDay] = useState(todayNz());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const { settled_on, personal_data_deleted_at } = settlement;
  const today = todayNz();

  function startEditing() {
    setDay(settled_on ?? today);
    setError(null);
    setNote(null);
    setEditing(true);
  }

  async function save(next: string | null) {
    if (next !== null) {
      if (!next || !isValidDay(next)) return setError("Choose the settlement date.");
      if (next > today) return setError("The settlement date can't be in the future.");
    }
    setSaving(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("agent_mark_settled", { p_listing_id: listingId, p_settled_on: next });
    setSaving(false);
    if (e || !data) return setError(settlementError(e?.message));
    const row = data as Settlement;
    onChanged({ settled_on: row.settled_on ?? null, personal_data_deleted_at: row.personal_data_deleted_at ?? null });
    setEditing(false);
    setNote(next ? `Marked as settled on ${formatDay(next)}.` : "Settlement date removed.");
  }

  let body: string;
  if (personal_data_deleted_at) {
    body = `${settled_on ? `Settled on ${formatDay(settled_on)}. ` : ""}The vendor's name, mobile number and uploads were deleted under the 12-month retention rule. Signed-off versions and the change history are kept, without contact details.`;
  } else if (settled_on) {
    body = `Settled on ${formatDay(settled_on)}. The vendor's name, mobile number and uploads will be deleted on ${formatDay(deletionDay(settled_on))}. Signed-off versions and the change history are kept.`;
  } else {
    body = "When the sale settles, record the date. Twelve months later the vendor's name, mobile number and uploads are deleted. Signed-off versions and the change history are kept.";
  }

  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        Settlement
      </Text>
      {personal_data_deleted_at ? (
        <Text style={styles.deleted}>Personal data deleted on {formatNzDate(personal_data_deleted_at)}</Text>
      ) : null}
      <Body style={styles.body}>{body}</Body>

      {!personal_data_deleted_at && !editing ? (
        <Button label={settled_on ? "Change settlement date" : "Mark as settled"} variant="secondary" onPress={startEditing} />
      ) : null}

      {editing ? (
        <View style={styles.form}>
          <DateField
            label="Settlement date"
            value={day}
            max={today}
            onChange={(d) => {
              setDay(d);
              setError(null);
            }}
            hint="The day the sale settled. It can't be in the future."
            error={error}
          />
          <Button label="Save settlement date" onPress={() => save(day)} busy={saving} />
          <Button label="Cancel" variant="secondary" disabled={saving} onPress={() => setEditing(false)} />
          {settled_on ? (
            <View style={{ alignItems: "center" }}>
              <TextLink label="Not settled after all? Remove the date" onPress={() => save(null)} />
            </View>
          ) : null}
        </View>
      ) : null}

      {note ? (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingVertical: space[5], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, gap: space[3] },
  title: { fontFamily: font.serif, fontSize: 20, lineHeight: 25, color: c.ink },
  body: { fontSize: 15, lineHeight: 22 },
  deleted: { fontFamily: font.sansSemiBold, fontSize: 15, lineHeight: 22, color: c.ink },
  form: { gap: space[3], paddingTop: space[2] },
  note: { fontFamily: font.sansMedium, fontSize: 15, lineHeight: 22, color: c.ink },
});
