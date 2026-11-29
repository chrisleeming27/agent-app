// Review & sign off. Layout follows design/screens/review-signoff.html.
// Compliance rules applied here (spec: Compliance and liability):
// - every fact shows its source tag
// - "not sure" answers are flagged for follow-up and print as "Not known"
// - Rule 10.7 risk patterns raise a clay banner; signing off needs a
//   disclosure note that prints on the fact sheet
// - an agent edit needs a reason; the vendor's original stays in the audit trail
// - there is no way to hide an answer

import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Chips } from "@/components/Chips";
import { NeighbourhoodReview } from "@/components/NeighbourhoodReview";
import { Screen, TopBar } from "@/components/Screen";
import { SourceTag } from "@/components/SourceTag";
import { Body, Button, Field, Heading } from "@/components/ui";
import { LISTING_COLUMNS, type Listing } from "@/lib/listings";
import { supabase } from "@/lib/supabase";
import {
  type Answer,
  type Question,
  isVisible,
  riskPrompts,
  sectionsFor,
  sourceLabel,
} from "@/shared/questions";
import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;
type Answers = Record<string, Answer | undefined>;

export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [listing, setListing] = useState<Listing | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [hazardNote, setHazardNote] = useState("");
  const [confirmSignOff, setConfirmSignOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: l }, { data: facts }] = await Promise.all([
      supabase.from("listings").select(LISTING_COLUMNS).eq("id", id).single(),
      supabase.from("facts").select("field_key, value, not_sure, not_sure_confirmed, source, confirmed_by_agent").eq("listing_id", id),
    ]);
    const lst = l as Listing;
    setListing(lst);
    setHazardNote((prev) => prev || lst?.hazard_note || "");
    setAnswers(Object.fromEntries(((facts ?? []) as Answer[]).map((f) => [f.field_key, f])));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const sections = useMemo(() => sectionsFor(listing?.property_type), [listing?.property_type]);
  const prompts = useMemo(() => riskPrompts(answers), [answers]);
  const followUps = sections
    .flatMap((s) => s.questions)
    .filter((q) => {
      if (!isVisible(q, answers)) return false;
      const a = answers[q.key];
      const missing = !a || a.not_sure || (a.value ?? "").trim() === "";
      // A "Yes" to a defect, claim, dispute or leak question with no detail is
      // flagged too, so it can't reach buyers as a bare "Yes".
      return missing && (q.significant || !!q.showIf);
    });
  const published = listing?.status === "published";

  function startSignOff() {
    if (prompts.length > 0 && !hazardNote.trim()) {
      setError("Before you sign off, add the disclosure for buyers in the box under the clay warning near the top. It prints on the fact sheet.");
      return;
    }
    setError(null);
    setConfirmSignOff(true);
  }

  async function signOff() {
    if (prompts.length > 0 && !hazardNote.trim()) {
      setError("Before you sign off, add the disclosure for buyers in the box under the clay warning near the top. It prints on the fact sheet.");
      setConfirmSignOff(false);
      return;
    }
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("agent_sign_off", {
      p_listing_id: id,
      p_hazard_note: prompts.length > 0 ? hazardNote : null,
    });
    setBusy(false);
    if (e) {
      setError(`Sign-off didn't go through (${e.message}). Check your connection and try again.`);
      setConfirmSignOff(false);
      return;
    }
    router.replace({ pathname: "/listing/[id]", params: { id } });
  }

  if (!listing) return <TopBar title="Review & sign off" onBack={() => router.back()} />;

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Review & sign off" onBack={() => router.back()} />
      <Screen
        bottom={
          published ? null : (
            <View style={{ flex: 1 }}>
              {error ? (
                <Text style={{ fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: c.signal, marginBottom: space[3] }} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
              <View style={{ flexDirection: "row", gap: space[3] }}>
          {confirmSignOff ? (
            <>
              <View style={{ flex: 1 }}>
                <Button label="Not yet" variant="secondary" onPress={() => setConfirmSignOff(false)} />
              </View>
              <View style={{ flex: 2 }}>
                <Button label="Yes, sign off" onPress={signOff} busy={busy} />
              </View>
            </>
          ) : (
            <View style={{ flex: 1 }}>
              <Button label="Sign off & publish" onPress={startSignOff} />
            </View>
          )}
              </View>
            </View>
          )
        }
      >
        <Heading style={{ marginBottom: space[1] }}>{listing.address_line}</Heading>
        <Body style={{ fontSize: 14 }}>{[listing.suburb, listing.city].filter(Boolean).join(", ")}</Body>
        {!listing.vendor_confirmed_at && !published ? (
          <Body style={{ fontSize: 14, marginTop: space[3] }}>
            The vendor hasn't sent their answers yet. You can review what's saved so far.
          </Body>
        ) : null}

        {prompts.map((p) => (
          <View key={p} style={styles.hazard} accessibilityRole="alert">
            <Text style={styles.hazardText}>{p}</Text>
            <Text style={styles.hazardCaption}>Rule 10.7 prompt</Text>
          </View>
        ))}
        {prompts.length > 0 && !published ? (
          <View style={{ marginTop: space[4] }}>
            <Field
              label="Disclosure for buyers"
              value={hazardNote}
              onChangeText={setHazardNote}
              multiline
              placeholder="e.g. Monolithic cladding, built 1998. The vendor reports no leaks. We recommend a weathertightness inspection."
              hint="Prints at the top of the fact sheet. Required to sign off."
              style={{ minHeight: 96, textAlignVertical: "top" }}
            />
          </View>
        ) : null}

        {followUps.length > 0 && !published ? (
          <View style={styles.followUp}>
            <Text style={styles.followUpText}>
              {followUps.length} important {followUps.length === 1 ? "answer is" : "answers are"} unknown:{" "}
              {followUps.map((q) => q.label.replace(/\?$/, "").toLowerCase()).slice(0, 3).join("; ")}
              {followUps.length > 3 ? "…" : ""}. Follow up with the vendor, or they'll print as "Not known".
            </Text>
          </View>
        ) : null}

        {sections.map((s) => {
          const qs = s.questions.filter((q) => isVisible(q, answers));
          return (
            <View key={s.id}>
              <Text style={styles.sectionTitle} accessibilityRole="header">
                {s.title}
              </Text>
              {qs.map((q, i) => (
                <FactRow
                  // re-mount after a reload so the editor starts from the saved answer
                  key={`${q.key}:${answers[q.key]?.source}:${answers[q.key]?.value}:${answers[q.key]?.not_sure}`}
                  q={q}
                  answer={answers[q.key]}
                  last={i === qs.length - 1}
                  open={editing === q.key}
                  readOnly={published}
                  onToggle={() => setEditing((k) => (k === q.key ? null : q.key))}
                  listingId={listing.id}
                  onSaved={() => {
                    setEditing(null);
                    load();
                  }}
                />
              ))}
              {s.id === "neighbourhood" ? <NeighbourhoodReview
                  listingId={listing.id}
                  address={[listing.address_line, listing.suburb, listing.city, "New Zealand"].filter(Boolean).join(", ")}
                /> : null}
            </View>
          );
        })}

        {confirmSignOff && !published ? (
          <Body style={{ marginTop: space[5], color: c.ink }}>
            Signing off publishes this fact sheet under your name. Buyers will see every answer above, labelled with its
            source.
          </Body>
        ) : null}
      </Screen>
    </View>
  );
}

function FactRow(props: {
  q: Question;
  answer: Answer | undefined;
  last: boolean;
  open: boolean;
  readOnly: boolean;
  onToggle: () => void;
  listingId: string;
  onSaved: () => void;
}) {
  const { q, answer, open, readOnly } = props;
  const known = !!answer && !answer.not_sure && (answer.value ?? "").trim() !== "";
  const unsure = !!answer?.not_sure;
  const [value, setValue] = useState<string | null>(answer?.value ?? null);
  const [notSure, setNotSure] = useState(unsure);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function confirmAsStated() {
    setBusy(true);
    const { error } = await supabase.rpc("agent_confirm_fact", { p_listing_id: props.listingId, p_field_key: q.key });
    setBusy(false);
    if (error) return setErr("That didn't save. Try again.");
    props.onSaved();
  }

  async function saveEdit() {
    if (!reason.trim()) return setErr('Add a short reason, like "checked against the LIM".');
    if (!notSure && !(value ?? "").trim()) return setErr("Add the answer, or mark it as not sure.");
    setBusy(true);
    const { error } = await supabase.rpc("agent_update_fact", {
      p_listing_id: props.listingId,
      p_field_key: q.key,
      p_value: notSure ? null : value,
      p_not_sure: notSure,
      p_reason: reason,
    });
    setBusy(false);
    if (error) return setErr("That didn't save. Try again.");
    props.onSaved();
  }

  const options =
    q.kind === "yesno" ? ["No", "Yes"] : q.kind === "choice" ? (q.options ?? []) : null;

  return (
    <View style={[styles.row, props.last && !open && { borderBottomWidth: 0 }]}>
      <Pressable
        disabled={readOnly}
        onPress={props.onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${q.factLabel}: ${known ? answer!.value : "not known"}. Tap to check or edit.`}
        style={styles.rowMain}
      >
        <Text style={styles.label}>{q.factLabel}</Text>
        <View style={styles.valueCol}>
          {known ? (
            <Text style={styles.value}>{answer!.value}</Text>
          ) : (
            <Text style={styles.unknown}>{unsure ? "Vendor not sure" : "Not answered"}</Text>
          )}
          {known ? <SourceTag label={sourceLabel(answer!)} /> : null}
        </View>
      </Pressable>

      {open && !readOnly ? (
        <View style={styles.editor}>
          {known && !answer!.confirmed_by_agent && answer!.source === "vendor" ? (
            <Button label="Confirm as stated" variant="secondary" onPress={confirmAsStated} busy={busy} />
          ) : null}
          <Text style={styles.editLabel}>Change the answer</Text>
          {options ? (
            <Chips
              options={[...options.map((o) => ({ value: o, label: o })), { value: "__unsure", label: "Not sure", unsure: true }]}
              value={notSure ? "__unsure" : value}
              onChange={(v) => {
                if (v === "__unsure") setNotSure(true);
                else {
                  setNotSure(false);
                  setValue(v);
                }
              }}
            />
          ) : (
            <TextInput
              value={notSure ? "" : (value ?? "")}
              onChangeText={(t) => {
                setNotSure(false);
                setValue(t);
              }}
              multiline={q.kind === "longtext"}
              style={styles.input}
              placeholder={q.hint}
              placeholderTextColor={c.inkMuted}
            />
          )}
          <TextInput
            value={reason}
            onChangeText={setReason}
            style={[styles.input, { marginTop: space[3] }]}
            placeholder='Reason, e.g. "checked against the LIM"'
            placeholderTextColor={c.inkMuted}
            accessibilityLabel="Reason for the change"
          />
          <Text style={styles.editHint}>The vendor's original answer stays in the audit trail.</Text>
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <Button label="Save change" onPress={saveEdit} busy={busy} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontFamily: font.serif, fontSize: 22, lineHeight: 28, color: c.ink, marginTop: space[6], marginBottom: space[1] },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  rowMain: { flexDirection: "row", justifyContent: "space-between", gap: space[4], paddingVertical: space[4] },
  label: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, flexBasis: "38%" },
  valueCol: { flex: 1, alignItems: "flex-end", gap: 6 },
  value: { fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 24, color: c.ink, textAlign: "right" },
  unknown: { fontFamily: font.sans, fontStyle: "italic", fontSize: 15, color: c.inkMuted },
  editor: { paddingBottom: space[5], gap: space[3] },
  editLabel: { fontFamily: font.sansSemiBold, fontSize: 14, color: c.ink, marginTop: space[2] },
  editHint: { fontFamily: font.sans, fontSize: 13, color: c.inkMuted },
  err: { fontFamily: font.sansMedium, fontSize: 13, color: c.ink },
  input: {
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: radius.sm,
    paddingVertical: 12,
    paddingHorizontal: space[4],
    fontFamily: font.sans,
    fontSize: 16,
    color: c.ink,
  },
  hazard: {
    marginTop: space[5],
    padding: space[3],
    borderRadius: radius.xs,
    backgroundColor: "rgba(181, 87, 46, 0.08)",
    borderLeftWidth: 3,
    borderLeftColor: c.signal,
  },
  hazardText: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.ink },
  hazardCaption: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.inkMuted, marginTop: 4 },
  followUp: { marginTop: space[4], padding: space[3], borderLeftWidth: 3, borderLeftColor: c.inkMuted, backgroundColor: c.surfaceRaised },
  followUpText: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.ink },
});
