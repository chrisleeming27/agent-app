// Neighbourhood on the review screen. The agent looks it up from public data,
// checks the matched location, and only then does it print on the fact sheet
// (spec: Neighbourhood section). A fresh lookup needs checking again.

import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { SourceTag } from "@/components/SourceTag";
import { Button } from "@/components/ui";
import { searchLinzAddresses } from "@/lib/listings";
import { supabase } from "@/lib/supabase";
import type { LinzAddress } from "@/shared/linz";
import {
  type Group,
  type Neighbourhood,
  distance,
  findAddress,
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

type Point = { lat: number; lng: number; label: string };

export function NeighbourhoodReview({ listingId, address, linzPoint }: { listingId: string; address: string; linzPoint?: Point | null }) {
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  // An address picked from the LINZ dropdown: its exact point, no guessing.
  const [picked, setPicked] = useState<Point | null>(null);
  const [suggestions, setSuggestions] = useState<LinzAddress[]>([]);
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

  // LINZ address dropdown for the "Address to look up" box.
  useEffect(() => {
    const q = query.split(",")[0].trim();
    if (picked || q.length < 3 || q === (row?.query ?? "").split(",")[0].trim()) {
      setSuggestions([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      searchLinzAddresses(q).then((r) => live && setSuggestions(r)).catch(() => live && setSuggestions([]));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, picked, row?.query]);

  // The address is found from this device: OpenStreetMap's public address
  // services refuse requests from our server. The server then adds school
  // zones, Metlink and nearby places, and saves.
  async function lookUp() {
    setBusy("lookup");
    setErr(null);
    // A LINZ match (picked now, or from when the listing was made) is exact;
    // only fall back to OpenStreetMap for an address typed without picking.
    const point = picked ?? (!query.trim() || query.trim() === row?.query ? linzPoint ?? null : null);
    const q = point?.label ?? (query.trim() || address);
    try {
      setStep("Finding the address…");
      const loc = point
        ? { lat: point.lat, lng: point.lng, label: point.label, precise: true, source: "LINZ NZ Addresses" }
        : await findAddress(q).catch(() => undefined);
      if (loc === undefined) return setErr(ERRORS.geocode_failed);
      if (loc === null) return setErr(ERRORS.address_not_found);
      setStep("Looking up school zones, buses and what's nearby…");
      const { error } = await supabase.functions.invoke("neighbourhood", {
        body: { listing_id: listingId, query: q, location: loc },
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
              onChangeText={(t) => {
                setPicked(null);
                setQuery(t);
              }}
              style={styles.input}
              accessibilityLabel="Address to look up"
              placeholder="Start typing, then pick from the list"
              placeholderTextColor={c.inkMuted}
            />
            {suggestions.length > 0 ? (
              <View accessibilityRole="list" style={{ borderTopWidth: 1, borderColor: c.line }}>
                {suggestions.map((a) => (
                  <Pressable
                    key={a.address_id}
                    accessibilityRole="button"
                    accessibilityLabel={`Use ${a.full_address}`}
                    onPress={() => {
                      setPicked({ lat: a.lat, lng: a.lng, label: a.full_address });
                      setQuery(a.full_address);
                      setSuggestions([]);
                    }}
                    style={{ paddingVertical: space[3], borderBottomWidth: 1, borderColor: c.line }}
                  >
                    <Text style={{ fontFamily: font.sansMedium, fontSize: 16, color: c.ink }}>{a.full_address}</Text>
                  </Pressable>
                ))}
              </View>
            ) : picked ? (
              <Text style={styles.caption}>Matched to LINZ. Tap "Look up again" to refresh the neighbourhood.</Text>
            ) : null}
          </>
        ) : null}
        {err ? <Text style={styles.err}>{err}</Text> : null}
        {busy === "lookup" ? (
          <Text style={styles.caption}>{step ?? "Looking up."}</Text>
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
