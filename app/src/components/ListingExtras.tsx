// Photos, plans and LINZ public-record facts on the review screen
// (CHR-29, CHR-37, CHR-46, CHR-47). What the agent switches on here reaches
// buyers only when they sign off.

import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { SourceTag } from "@/components/SourceTag";
import { Body, Button } from "@/components/ui";
import { fetchAndSaveLinz } from "@/lib/listings";
import { supabase } from "@/lib/supabase";
import { AERIAL_CREDIT, type LinzData, aerialUrl, linzFlags, linzRows } from "@/shared/linz";
import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type Doc = {
  id: string;
  doc_type: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  thumb_path: string | null;
  show_publicly: boolean;
  public_order: number | null;
  published: boolean;
  removal_requested_at: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  photo: "Photo", plans: "Plans", consent: "Consent", builders_report: "Builder's report", lim: "LIM", warranty: "Warranty", other: "Other",
};

export function ListingExtras({ listingId, addressId, propertyType, yearBuilt, onChanged }: {
  listingId: string; addressId: number | null; propertyType: string | null; yearBuilt: string | null; onChanged?: () => void;
}) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [linz, setLinz] = useState<LinzData | null>(null);
  const [linzBusy, setLinzBusy] = useState(false);
  const [linzError, setLinzError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: d }, { data: z }] = await Promise.all([
      supabase.from("listing_documents")
        .select("id, doc_type, original_name, mime_type, size_bytes, storage_path, thumb_path, show_publicly, public_order, published, removal_requested_at")
        .eq("listing_id", listingId).eq("status", "uploaded").is("removed_at", null).order("created_at"),
      supabase.from("listing_linz").select("data").eq("listing_id", listingId).maybeSingle(),
    ]);
    const list = (d ?? []) as Doc[];
    setDocs(list);
    setLinz((z?.data as LinzData | undefined) ?? null);
    const images = list.filter((x) => x.mime_type.startsWith("image/") && x.mime_type !== "image/heic" && x.mime_type !== "image/heif");
    const entries = await Promise.all(images.map(async (x) => {
      const { data: s } = await supabase.storage.from("listing-documents").createSignedUrl(x.thumb_path ?? x.storage_path, 3600);
      return [x.id, s?.signedUrl ?? ""] as const;
    }));
    setThumbs(Object.fromEntries(entries.filter(([, u]) => u)));
  }, [listingId]);

  useEffect(() => { load(); }, [load]);

  async function toggle(doc: Doc) {
    setError(null);
    const { error: e } = await supabase.rpc("agent_set_document_public", { p_id: doc.id, p_show: !doc.show_publicly });
    if (e) setError(e.message.includes("format_not_viewable") ? "That file type can't be shown on the fact sheet. Ask the vendor for a JPG, PNG or PDF." : "That didn't save. Try again.");
    await load();
    onChanged?.();
  }

  async function move(doc: Doc, dir: -1 | 1) {
    const shown = docs.filter((x) => x.show_publicly).sort((a, b) => (a.public_order ?? 0) - (b.public_order ?? 0));
    const i = shown.findIndex((x) => x.id === doc.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= shown.length) return;
    [shown[i], shown[j]] = [shown[j], shown[i]];
    await supabase.rpc("agent_order_documents", { p_listing_id: listingId, p_ids: shown.map((x) => x.id) });
    await load();
  }

  async function getLinz() {
    if (!addressId) return;
    setLinzBusy(true);
    setLinzError(false);
    try {
      setLinz(await fetchAndSaveLinz(listingId, addressId));
    } catch {
      setLinzError(true);
    }
    setLinzBusy(false);
  }

  const shownCount = docs.filter((x) => x.show_publicly).length;
  const rows = linz ? linzRows(linz) : [];
  const flags = linz ? linzFlags(linz, propertyType, yearBuilt) : [];

  return (
    <View>
      <Text style={styles.sectionTitle} accessibilityRole="header">Photos and documents</Text>
      <Body>
        {docs.length === 0
          ? "The vendor hasn't uploaded anything yet."
          : `You choose what buyers see. ${shownCount} of ${docs.length} will show on the fact sheet. Only photos and plans can be shown, and your choices go live when you sign off.`}
      </Body>
      {error ? <Body style={{ color: c.ink, fontFamily: font.sansMedium }}>{error}</Body> : null}
      {docs.map((d) => {
        const canShow = d.doc_type === "photo" || d.doc_type === "plans";
        return (
          <View key={d.id} style={styles.docRow}>
            {thumbs[d.id] ? (
              <Image source={{ uri: thumbs[d.id] }} style={styles.thumb} accessibilityLabel={d.original_name} />
            ) : (
              <View style={[styles.thumb, styles.thumbEmpty]}><Text style={styles.meta}>{d.mime_type === "application/pdf" ? "PDF" : "File"}</Text></View>
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.docName} numberOfLines={1}>{d.original_name}</Text>
              <Text style={styles.meta}>
                {TYPE_LABEL[d.doc_type] ?? d.doc_type} · {(d.size_bytes / 1048576).toFixed(1)} MB
                {d.removal_requested_at ? " · Vendor asked to remove" : ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <SourceTag label="From a document" />
                {canShow ? (
                  <Pressable accessibilityRole="switch" accessibilityState={{ checked: d.show_publicly }} accessibilityLabel={`Show ${d.original_name} on the fact sheet`}
                    onPress={() => toggle(d)} style={[styles.pill, d.show_publicly && styles.pillOn]}>
                    <Text style={[styles.pillText, d.show_publicly && { color: c.surface }]}>{d.show_publicly ? "On fact sheet" : "Show on fact sheet"}</Text>
                  </Pressable>
                ) : <Text style={styles.meta}>Agent only</Text>}
                {d.show_publicly ? (
                  <>
                    <Pressable accessibilityRole="button" accessibilityLabel="Move earlier" onPress={() => move(d, -1)} style={styles.pill}><Text style={styles.pillText}>↑</Text></Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Move later" onPress={() => move(d, 1)} style={styles.pill}><Text style={styles.pillText}>↓</Text></Pressable>
                  </>
                ) : null}
              </View>
            </View>
          </View>
        );
      })}

      <Text style={styles.sectionTitle} accessibilityRole="header">Public records (LINZ)</Text>
      {!addressId ? (
        <Body>This address wasn't matched to LINZ when the listing was created, so there are no title records here.</Body>
      ) : !linz ? (
        <View style={{ gap: space[3] }}>
          <Body>{linzError ? "LINZ didn't respond. Your listing is fine; try again in a moment." : "Title and land details haven't been fetched yet."}</Body>
          <View style={{ flexDirection: "row" }}><Button label={linzError ? "Retry" : "Fetch from LINZ"} variant="secondary" onPress={getLinz} busy={linzBusy} /></View>
        </View>
      ) : (
        <View>
          <View style={styles.aerial}>
            <Image source={{ uri: aerialUrl(linz.location.lat, linz.location.lng) }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityLabel="Aerial photo of the property" />
            <View style={styles.pin} />
          </View>
          <Text style={[styles.meta, { marginBottom: space[2] }]}>{AERIAL_CREDIT}</Text>
          {flags.map((f) => (
            <View key={f} style={styles.flag}><Text style={styles.flagText}>{f}</Text></View>
          ))}
          {rows.map((r) => (
            <View key={r.key} style={styles.factRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.meta}>{r.label}</Text>
                <Text style={styles.value}>{r.value}</Text>
                {r.note ? <Text style={styles.meta}>{r.note}</Text> : null}
              </View>
              {r.agentOnly ? <Text style={styles.meta}>Agent only</Text> : <SourceTag label="Public record" />}
            </View>
          ))}
          {linz.elevation?.status === "no_coverage" ? (
            <Body style={{ marginTop: space[2] }}>No LINZ elevation data for this area, so slope and height aren't shown.</Body>
          ) : linz.elevation?.status === "failed" ? (
            <Body style={{ marginTop: space[2] }}>LINZ elevation data didn't load, so slope and height are missing. Refresh from LINZ to try again.</Body>
          ) : !linz.elevation ? (
            <Body style={{ marginTop: space[2] }}>Refresh from LINZ to add the section's slope and height.</Body>
          ) : null}
          {linz.valuation === null ? (
            <Body style={{ marginTop: space[2] }}>No council valuation held by LINZ for this address.</Body>
          ) : null}
          <Text style={[styles.meta, { marginTop: space[2] }]}>
            Fetched {new Date(linz.retrieved_at).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" })}. Owner names are not collected.
          </Text>
          <View style={{ flexDirection: "row", marginTop: space[3] }}><Button label="Refresh from LINZ" variant="secondary" onPress={getLinz} busy={linzBusy} /></View>
          {linzError ? <Body>LINZ didn't respond. What's shown is the last copy we saved.</Body> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontFamily: font.serif, fontSize: 22, lineHeight: 28, color: c.ink, marginTop: space[6], marginBottom: space[1] },
  docRow: { flexDirection: "row", gap: space[3], paddingVertical: space[3], borderBottomWidth: 1, borderColor: c.line },
  thumb: { width: 72, height: 72, borderRadius: radius.xs, backgroundColor: c.surfaceRaised },
  thumbEmpty: { alignItems: "center", justifyContent: "center" },
  docName: { fontFamily: font.sansMedium, fontSize: 16, color: c.ink },
  meta: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: c.inkMuted },
  value: { fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 22, color: c.ink },
  factRow: { flexDirection: "row", gap: space[3], paddingVertical: space[3], borderBottomWidth: 1, borderColor: c.line, alignItems: "flex-start" },
  pill: { paddingVertical: 8, paddingHorizontal: 12, minHeight: 44, justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: c.inkMuted },
  pillOn: { backgroundColor: c.brand, borderColor: c.brand },
  pillText: { fontFamily: font.sansMedium, fontSize: 14, color: c.ink },
  aerial: { width: "100%", aspectRatio: 1200 / 630, marginTop: space[2], marginBottom: space[2], borderRadius: radius.md, overflow: "hidden", backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.line },
  pin: { position: "absolute", left: "50%", top: "50%", width: 18, height: 18, marginLeft: -9, marginTop: -9, borderRadius: 9, borderWidth: 3, borderColor: "#fff", backgroundColor: c.brand },
  flag: { paddingVertical: space[3], borderBottomWidth: 1, borderColor: c.line },
  flagText: { fontFamily: font.sansMedium, fontSize: 15, lineHeight: 21, color: c.ink },
});
