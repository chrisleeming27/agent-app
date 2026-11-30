// One signed-off version of the fact sheet, read-only (CHR-31).
// Shows the frozen snapshot taken at that sign-off, not today's answers, so
// the agent can see exactly what buyers were shown on a given day.

import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Screen, TopBar } from "@/components/Screen";
import { SourceTag } from "@/components/SourceTag";
import { Body, Heading } from "@/components/ui";
import { type FactSheetSnapshot, formatDate } from "@/lib/listings";
import { supabase } from "@/lib/supabase";
import { listingTitleKind } from "@/shared/linz";
import { type Answer, isVisible, sectionsFor, sourceLabel } from "@/shared/questions";
import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type Row = { version: number; signed_off_at: string; backfilled: boolean; snapshot: FactSheetSnapshot };

export default function VersionView() {
  const { id, version } = useLocalSearchParams<{ id: string; version: string }>();
  const n = Number(version);
  const [row, setRow] = useState<Row | null>(null);
  const [next, setNext] = useState<{ version: number; signed_off_at: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const [{ data, error }, { data: after }] = await Promise.all([
      supabase
        .from("fact_sheet_versions")
        .select("version, signed_off_at, backfilled, snapshot")
        .eq("listing_id", id)
        .eq("version", n)
        .maybeSingle(),
      supabase
        .from("fact_sheet_versions")
        .select("version, signed_off_at")
        .eq("listing_id", id)
        .gt("version", n)
        .order("version", { ascending: true })
        .limit(1),
    ]);
    setFailed(!!error || !data);
    setRow((data as Row | null) ?? null);
    setNext(after?.[0] ?? null);
  }, [id, n]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const title = Number.isFinite(n) ? `Version ${n}` : "Version";

  if (!row) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title={title} />
        {failed ? (
          <Screen>
            <Body>We couldn&apos;t open this version. It may not exist, or check your connection and try again.</Body>
          </Screen>
        ) : null}
      </View>
    );
  }

  const s = row.snapshot;
  const answers: Record<string, Answer> = Object.fromEntries(
    (s.facts ?? []).map((f) => [
      f.field_key,
      { ...f, value: f.value == null ? null : String(f.value) } as Answer,
    ])
  );
  const sections = sectionsFor(s.property_type, listingTitleKind(s.linz?.data));
  const confirmed = formatDate(row.signed_off_at);

  return (
    <View style={{ flex: 1 }}>
      <TopBar title={title} />
      <Screen>
        <View style={styles.banner} accessibilityRole="summary">
          <Text style={styles.bannerTitle}>
            Version {row.version} · confirmed {confirmed}
          </Text>
          <Text style={styles.bannerText}>
            {next
              ? `Read-only. Buyers saw this until version ${next.version} replaced it on ${formatDate(next.signed_off_at)}.`
              : "Read-only. This is the version buyers see now."}
            {row.backfilled ? " Recorded when version history was turned on, from the fact sheet as it stood then." : ""}
          </Text>
        </View>

        <Heading style={{ marginTop: space[5], marginBottom: space[1] }}>{s.address_line}</Heading>
        <Body style={{ fontSize: 14 }}>{[s.suburb, s.city].filter(Boolean).join(", ")}</Body>
        <Body style={{ fontSize: 13, lineHeight: 19, marginTop: space[2] }}>
          Checked and signed off by {s.agent_name}
          {s.agency_name ? `, ${s.agency_name}` : ""}
          {s.agent_licence ? ` (licence ${s.agent_licence})` : ""}.
        </Body>

        {s.hazard_note ? (
          <View style={styles.hazard} accessibilityRole="alert">
            <Text style={styles.hazardTitle}>Disclosed by the agent</Text>
            <Text style={styles.hazardText}>{s.hazard_note}</Text>
          </View>
        ) : null}

        {s.linz_title_ref ? (
          <View>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              Title
            </Text>
            <View style={[styles.row, { borderBottomWidth: 0 }]}>
              <Text style={styles.label}>Title reference</Text>
              <View style={styles.valueCol}>
                <Text style={styles.value}>{s.linz_title_ref}</Text>
                <SourceTag label="Public record" />
              </View>
            </View>
          </View>
        ) : null}

        {sections.map((sec) => {
          const qs = sec.questions.filter((q) => isVisible(q, answers));
          if (qs.length === 0) return null;
          return (
            <View key={sec.id}>
              <Text style={styles.sectionTitle} accessibilityRole="header">
                {sec.title}
              </Text>
              {qs.map((q, i) => {
                const a = answers[q.key];
                const known = !!a && !a.not_sure && (a.value ?? "").trim() !== "";
                return (
                  <View key={q.key} style={[styles.row, i === qs.length - 1 && { borderBottomWidth: 0 }]}>
                    <Text style={styles.label}>{q.factLabel}</Text>
                    <View style={styles.valueCol}>
                      {known ? <Text style={styles.value}>{a!.value}</Text> : <Text style={styles.unknown}>Not known</Text>}
                      {known ? <SourceTag label={sourceLabel(a!)} /> : null}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { padding: space[3], borderLeftWidth: 3, borderLeftColor: c.accent, backgroundColor: c.surfaceRaised, gap: 4 },
  bannerTitle: { fontFamily: font.sansSemiBold, fontSize: 15, color: c.ink },
  bannerText: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.ink },
  sectionTitle: { fontFamily: font.serif, fontSize: 22, lineHeight: 28, color: c.ink, marginTop: space[6], marginBottom: space[1] },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: space[4],
    paddingVertical: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  label: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, flexBasis: "38%" },
  valueCol: { flex: 1, alignItems: "flex-end", gap: 6 },
  value: { fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 24, color: c.ink, textAlign: "right" },
  unknown: { fontFamily: font.sans, fontStyle: "italic", fontSize: 15, color: c.inkMuted },
  hazard: {
    marginTop: space[5],
    padding: space[3],
    borderRadius: radius.xs,
    backgroundColor: "rgba(181, 87, 46, 0.08)",
    borderLeftWidth: 3,
    borderLeftColor: c.signal,
    gap: 4,
  },
  hazardTitle: { fontFamily: font.sansSemiBold, fontSize: 14, color: c.ink },
  hazardText: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.ink },
});
