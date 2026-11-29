// Neighbourhood on the review screen. The agent looks it up from public data,
// checks the matched location, and only then does it print on the fact sheet
// (spec: Neighbourhood section). A fresh lookup needs checking again.

import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { SourceTag } from "@/components/SourceTag";
import { Button } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import {
  type Group,
  type Neighbourhood,
  distance,
  findAddress,
  findPlaces,
  isStale,
  nzDate,
  routeLine,
  schoolType,
  shortSource,
} from "@/shared/neighbourhood";
import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type Row = Neighbourhood & { matched_address: string | null; query: string | null };

const ERRORS: Record<string, string> = {
  address_not_found: "Couldn't find that address. Try adding the suburb and city, or a nearby street number.",
  geocode_failed: "The address lookup didn't answer. Try again in a minute.",
  not_your_listing: "This listing isn't on your account.",
};

export function NeighbourhoodReview({ listingId, address }: { listingId: string; address: string }) {
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"lookup" | "check" | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("listing_neighbourhood")
      .select("data, fetched_at, checked_at, matched_address, query")
      .eq("listing_id", listingId)
      .maybeSingle();
    setRow((data as Row | null) ?? null);
    if (data?.query) setQuery(data.query);
  }, [listingId]);

  useEffect(() => {
    load();
  }, [load]);

  // The address and nearby places are looked up from this device: OpenStreetMap's
  // public services refuse requests from our server. The server adds school
  // zones and Metlink, then saves.
  async function lookUp() {
    setBusy("lookup");
    setErr(null);
    const q = query.trim() || address;
    try {
      setStep("Finding the address…");
      const loc = await findAddress(q).catch(() => undefined);
      if (loc === undefined) return setErr(ERRORS.geocode_failed);
      if (loc === null) return setErr(ERRORS.address_not_found);
      setStep("Looking up shops, parks and services nearby…");
      const places = await findPlaces(loc.lat, loc.lng);
      setStep("Adding school zones and buses…");
      const { error } = await supabase.functions.invoke("neighbourhood", {
        body: { listing_id: listingId, query: q, location: loc, places },
      });
      if (error) {
        let code = "";
        try {
          code = (await (error as { context?: Response }).context?.json())?.error ?? "";
        } catch {
          /* not JSON */
        }
        return setErr(ERRORS[code] ?? "The lookup didn't finish. Check your connection and try again.");
      }
      if (!query.trim()) setQuery(q);
      load();
    } finally {
      setBusy(null);
      setStep(null);
    }
  }

  async function check() {
    setBusy("check");
    setErr(null);
    const { error } = await supabase.rpc("agent_check_neighbourhood", { p_listing_id: listingId });
    setBusy(null);
    if (error) return setErr("That didn't save. Try again.");
    load();
  }

  if (row === undefined) return null;
  const d = row?.data;

  return (
    <View>
      <Text style={styles.intro}>
        School zones, bus stops and what's nearby, from public data. Check the matched location before it goes on the
        fact sheet.
      </Text>

      {d?.location ? (
        <View style={styles.matched}>
          <Text style={styles.label}>Matched location</Text>
          <Text style={styles.value}>{d.location.matched}</Text>
          {!d.location.precise ? (
            <Text style={styles.caption}>
              This is an approximate match, not the exact house. Look up a more specific address, or check the results
              still fit.
            </Text>
          ) : null}
        </View>
      ) : null}

      {d ? (
        <>
          <GroupRows title="School zones (in zone for)" group={d.schools} empty="No school zones cover this address">
            {d.schools?.items.map((s) => (
              <Item key={s.school_id} label={schoolType(s.type)} value={s.name} tag={shortSource("schools")} record />
            ))}
          </GroupRows>
          <GroupRows title="Public transport" group={d.transport} empty={d.transport?.note ?? "No stops nearby"}>
            {d.transport?.items.map((s) => (
              <Item
                key={s.code}
                label={s.name}
                value={`${distance(s.distance_m)} away`}
                detail={routeLine(s) || undefined}
                tag={shortSource("transport")}
                record
              />
            ))}
          </GroupRows>
          <GroupRows title="Nearby" group={d.places} empty="Nothing found nearby">
            {d.places?.items.map((p, i) => (
              <Item key={`${p.kind}-${p.name}-${i}`} label={p.kind} value={p.name} detail={`${distance(p.distance_m)} away`} tag={shortSource("places")} />
            ))}
          </GroupRows>
        </>
      ) : null}

      <View style={{ marginTop: space[5], gap: space[3] }}>
        {row ? (
          <>
            <Text style={styles.editLabel}>Address to look up</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              style={styles.input}
              accessibilityLabel="Address to look up"
              placeholderTextColor={c.inkMuted}
            />
          </>
        ) : null}
        {err ? <Text style={styles.err}>{err}</Text> : null}
        {busy === "lookup" ? (
          <Text style={styles.caption}>{step ?? "Looking up."} This can take up to a minute.</Text>
        ) : null}
        <Button
          label={row ? "Look up again" : "Look up the neighbourhood"}
          variant="secondary"
          onPress={lookUp}
          busy={busy === "lookup"}
          disabled={busy === "check"}
        />
        {row && !row.checked_at ? (
          <Button label="Location's right, add to fact sheet" onPress={check} busy={busy === "check"} disabled={busy === "lookup"} />
        ) : null}
        {row?.checked_at ? (
          <Text style={styles.caption}>
            You checked this on {nzDate(row.checked_at)}. It's on the fact sheet.
            {isStale(row.fetched_at) ? " The data is over six months old: look it up again so school zones stay current." : ""}
          </Text>
        ) : row ? (
          <Text style={styles.caption}>Not on the fact sheet until you check it.</Text>
        ) : null}
      </View>
    </View>
  );
}

function GroupRows<T>(props: { title: string; group: Group<T> | undefined; empty: string; children: React.ReactNode }) {
  const g = props.group;
  if (!g) return null;
  return (
    <View style={{ marginTop: space[5] }}>
      <Text style={styles.groupTitle}>{props.title}</Text>
      {g.status === "error" ? (
        <View style={styles.row}>
          <Text style={styles.label}>{props.title}</Text>
          <Text style={styles.unknown}>Not known. {g.note ?? "The source didn't answer."}</Text>
        </View>
      ) : g.items.length === 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>{props.title}</Text>
          <Text style={styles.value}>{props.empty}</Text>
        </View>
      ) : (
        props.children
      )}
      <Text style={[styles.caption, { marginTop: space[2] }]}>
        Source: {g.source}, checked {nzDate(g.checked_at)}.
      </Text>
    </View>
  );
}

function Item(props: { label: string; value: string; detail?: string; tag: string; record?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{props.label}</Text>
      <View style={styles.valueCol}>
        <Text style={styles.value}>{props.value}</Text>
        {props.detail ? <Text style={styles.detail}>{props.detail}</Text> : null}
        <SourceTag label={props.tag} record={props.record} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, marginTop: space[2] },
  matched: { marginTop: space[4], paddingVertical: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, gap: 4 },
  groupTitle: { fontFamily: font.serif, fontSize: 17, lineHeight: 24, color: c.ink, paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space[4], paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  label: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, flexBasis: "38%" },
  valueCol: { flex: 1, alignItems: "flex-end", gap: 6 },
  value: { fontFamily: font.sansSemiBold, fontSize: 15, lineHeight: 22, color: c.ink, textAlign: "right", flexShrink: 1 },
  detail: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted, textAlign: "right" },
  unknown: { fontFamily: font.sans, fontStyle: "italic", fontSize: 14, color: c.inkMuted, flex: 1, textAlign: "right" },
  caption: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted },
  editLabel: { fontFamily: font.sansSemiBold, fontSize: 14, color: c.ink },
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
});
