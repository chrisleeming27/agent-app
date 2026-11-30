// One listing: the three steps of the loop, in order.
// 1. Send the questionnaire  2. Review and sign off  3. Share the fact sheet

import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { goHome, Screen, TopBar } from "@/components/Screen";
import { Body, Button, Heading, TextLink } from "@/components/ui";
import {
  agentFactSheetUrl,
  describeStats,
  type FactSheetStats,
  type FactSheetVersion,
  formatDate,
  LISTING_COLUMNS,
  type Listing,
  statusLabel,
  factSheetUrl,
  questionnaireUrl,
  shareText,
} from "@/lib/listings";
import { formatNz } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

export default function ListingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [listing, setListing] = useState<Listing | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Cancelling a live link: ask first, then revoke. The row stays (audit trail).
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [versions, setVersions] = useState<FactSheetVersion[]>([]);
  const [stats, setStats] = useState<FactSheetStats | null>(null);

  const load = useCallback(async () => {
    const [{ data: l }, { data: links }, { count }, { data: vs }, { data: st }] = await Promise.all([
      supabase.from("listings").select(LISTING_COLUMNS).eq("id", id).single(),
      supabase
        .from("vendor_links")
        .select("token, expires_at, revoked_at")
        .eq("listing_id", id)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1),
      supabase.from("facts").select("id", { count: "exact", head: true }).eq("listing_id", id),
      // Every sign-off keeps a numbered copy (CHR-31). If the table isn't there
      // yet (migration not applied), this errors and the list stays empty.
      supabase
        .from("fact_sheet_versions")
        .select("version, signed_off_at, backfilled")
        .eq("listing_id", id)
        .order("version", { ascending: false }),
      // Buyer views (CHR-36). If the function isn't there yet, this errors and nothing shows.
      supabase.rpc("agent_fact_sheet_stats", { p_listing_id: id }),
    ]);
    setListing(l as Listing);
    setLink(links?.[0] ? questionnaireUrl(links[0].token) : null);
    setAnswered(count ?? 0);
    setVersions((vs ?? []) as FactSheetVersion[]);
    const s = st as Partial<FactSheetStats> | null;
    setStats(
      s && typeof s.views === "number"
        ? { views: s.views, pdf_downloads: Number(s.pdf_downloads ?? 0), views_7d: Number(s.views_7d ?? 0) }
        : null
    );
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function sendToVendor() {
    if (!listing) return;
    setBusy(true);
    setNote(null);
    let url = link;
    if (!url) {
      // New link: expires in 14 days. The vendor's saved answers belong to
      // the listing, so a fresh link resumes where they left off.
      const { data, error } = await supabase.from("vendor_links").insert({ listing_id: listing.id }).select("token").single();
      if (error || !data) {
        setBusy(false);
        setNote("We couldn't create the link. Check your connection and try again.");
        return;
      }
      url = questionnaireUrl(data.token);
      setLink(url);
      if (listing.status === "draft") {
        await supabase.from("listings").update({ status: "sent_to_vendor" }).eq("id", listing.id);
      }
    }
    const first = listing.vendor_name?.split(" ")[0];
    const message = `${first ? `Hi ${first}, ` : ""}here's the short questionnaire about ${listing.address_line} for your fact sheet. It takes about 15 minutes and saves as you go: ${url}`;

    if (listing.vendor_phone && Platform.OS !== "web") {
      // Opens the agent's own Messages app with the text ready to send.
      const sep = Platform.OS === "ios" ? "&" : "?";
      await Linking.openURL(`sms:${listing.vendor_phone}${sep}body=${encodeURIComponent(message)}`);
    } else {
      const how = await shareText(message);
      if (how === "copied") setNote("Message and link copied. Paste it into a text or email to the vendor.");
    }
    setBusy(false);
    load();
  }

  async function cancelLink() {
    if (!listing) return;
    setCancelling(true);
    setCancelError(null);
    setNote(null);
    // Revoke every live link on this listing, so an older one can't take its
    // place. Answers belong to the listing, so they're untouched, and the next
    // "Send to vendor" makes a fresh link that resumes them.
    const { data, error } = await supabase
      .from("vendor_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("listing_id", listing.id)
      .is("revoked_at", null)
      .select("id");
    setCancelling(false);
    if (error || !data || data.length === 0) {
      // Offline, or nothing was updated: the link is still live.
      setCancelError("We couldn't cancel the link. It's still active. Check your connection and try again.");
      return;
    }
    setConfirmCancel(false);
    setLink(null);
    setNote("Link cancelled. The vendor's answers are kept. Send to vendor makes a new link.");
    load();
  }

  async function shareFactSheet() {
    if (!listing?.qr_token) return;
    const how = await shareText(`Fact sheet for ${listing.address_line}: ${factSheetUrl(listing.qr_token)}`);
    if (how === "copied") setNote("Fact sheet link copied.");
  }

  if (!listing) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title="Listing" />
      </View>
    );
  }

  const published = listing.status === "published";
  const submitted = !!listing.vendor_confirmed_at;
  const update = published && listing.has_pending_review;

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Listing" />
      <Screen>
        <Heading style={{ marginBottom: space[1] }}>{listing.address_line}</Heading>
        <Body style={{ fontSize: 14 }}>{[listing.suburb, listing.city].filter(Boolean).join(", ")}</Body>
        <Text style={styles.status}>{statusLabel(listing)}</Text>

        {/* Step 1 */}
        <View style={styles.step}>
          <Text style={styles.stepTitle}>1. Vendor questionnaire</Text>
          <Body style={styles.stepBody}>
            {submitted
              ? `${listing.vendor_name ?? "The vendor"} sent their answers and confirmed them as true.`
              : answered > 0
                ? `${answered} answers saved so far. The vendor hasn't sent them yet.`
                : link
                  ? "Link sent. Nothing answered yet."
                  : `Send ${listing.vendor_name ?? "the vendor"} a link to answer on their phone. It expires in 14 days.`}
            {listing.vendor_phone ? ` Vendor's mobile: ${formatNz(listing.vendor_phone)}.` : ""}
          </Body>
          {!published && (
            <Button
              label={link ? "Send the link again" : "Send to vendor"}
              variant={submitted ? "secondary" : "primary"}
              onPress={sendToVendor}
              busy={busy}
            />
          )}
          {link && !published ? (
            <Text selectable style={styles.link}>
              {link}
            </Text>
          ) : null}
          {link && !published && !confirmCancel ? (
            <Button
              label="Cancel link"
              variant="secondary"
              onPress={() => {
                setCancelError(null);
                setConfirmCancel(true);
              }}
            />
          ) : null}
          {link && !published && confirmCancel ? (
            <View style={styles.confirm} accessibilityLiveRegion="polite">
              <Body style={styles.confirmText}>
                {"Cancel this link? The vendor won't be able to open it. Their answers are kept."}
              </Body>
              <View style={{ gap: space[3] }}>
                <Button label="Yes, cancel link" variant="primary" onPress={cancelLink} busy={cancelling} />
                <Button
                  label="Keep link"
                  variant="secondary"
                  disabled={cancelling}
                  onPress={() => {
                    setConfirmCancel(false);
                    setCancelError(null);
                  }}
                />
              </View>
            </View>
          ) : null}
          {cancelError ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {cancelError}
            </Text>
          ) : null}
        </View>

        {/* Step 2 */}
        <View style={styles.step}>
          <Text style={styles.stepTitle}>2. Review and sign off</Text>
          <Body style={styles.stepBody}>
            {update
              ? `${listing.vendor_name ?? "The vendor"} changed some answers after you signed off. Buyers still see the version you approved, with a note that an update is pending. Check the changes and sign off again.`
              : published
              ? "Signed off. Buyers see this version."
              : "Check each answer, fix anything that's wrong, and sign off. Nothing is shown to buyers until you do."}
          </Body>
          <Button
            label={update ? "Review the vendor's changes" : published ? "View the answers" : "Review answers"}
            variant={update || (submitted && !published) ? "primary" : "secondary"}
            onPress={() => router.push({ pathname: "/listing/[id]/review", params: { id: listing.id } })}
          />
        </View>

        {/* Step 3 */}
        <View style={[styles.step, { borderBottomWidth: 0 }]}>
          <Text style={styles.stepTitle}>3. Fact sheet and QR code</Text>
          <Body style={styles.stepBody}>
            {published
              ? "Open it to print the PDF with its QR code for the open home, or share the link."
              : "Ready once you've signed off."}
          </Body>
          {published && listing.qr_token ? (
            <View style={{ gap: space[3] }}>
              {/* The agent's link: their own views aren't counted. */}
              <Button label="Open fact sheet" onPress={() => Linking.openURL(agentFactSheetUrl(listing.qr_token!))} />
              <Button label="Share link" variant="secondary" onPress={shareFactSheet} />
            </View>
          ) : null}
          {published && stats ? <ViewStats stats={stats} /> : null}
          {versions.length > 0 ? (
            <View style={{ marginTop: space[3] }}>
              <Text style={styles.versionsTitle} accessibilityRole="header">
                Signed-off versions
              </Text>
              <Body style={{ fontSize: 14, lineHeight: 20, marginBottom: space[2] }}>
                A copy is kept each time you sign off, exactly as buyers saw it. The QR code always shows the latest.
              </Body>
              {versions.map((v, i) => (
                <Pressable
                  key={v.version}
                  accessibilityRole="link"
                  accessibilityLabel={`Version ${v.version}, confirmed ${formatDate(v.signed_off_at)}${i === 0 ? ", shown to buyers now" : ""}. Open read-only.`}
                  onPress={() =>
                    router.push({ pathname: "/listing/[id]/version/[version]", params: { id: listing.id, version: String(v.version) } })
                  }
                  style={({ pressed }) => [styles.versionRow, i === versions.length - 1 && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.versionName}>Version {v.version}</Text>
                    <Text style={styles.versionMeta}>
                      Confirmed {formatDate(v.signed_off_at)}
                      {i === 0 ? " · shown to buyers now" : ""}
                    </Text>
                  </View>
                  <Text style={styles.versionOpen}>View</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {note ? <Body style={{ color: c.ink, fontFamily: font.sansMedium, marginTop: space[4] }}>{note}</Body> : null}
        <View style={{ alignItems: "center", marginTop: space[6] }}>
          <TextLink label="Back to listings" onPress={goHome} />
        </View>
      </Screen>
    </View>
  );
}

function ViewStats({ stats }: { stats: FactSheetStats }) {
  const { headline, recent } = describeStats(stats);
  return (
    <View style={styles.stats} accessible accessibilityLabel={`Buyer views. ${headline}${recent ? `. ${recent}` : ""}.`}>
      <Text style={styles.versionsTitle}>Buyer views</Text>
      <Text style={styles.statsHeadline}>{headline}</Text>
      {recent ? <Text style={styles.versionMeta}>{recent}</Text> : null}
      {!recent ? (
        <Text style={styles.versionMeta}>{"Counted when buyers open the QR code or link. Your own views aren't counted."}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { marginTop: space[3], paddingTop: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, gap: 2 },
  statsHeadline: { fontFamily: font.sansMedium, fontSize: 15, lineHeight: 22, color: c.ink },
  status: { fontFamily: font.sansMedium, fontSize: 13, color: c.inkMuted, marginTop: space[2] },
  step: { paddingVertical: space[5], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line, gap: space[3] },
  stepTitle: { fontFamily: font.serif, fontSize: 20, lineHeight: 25, color: c.ink },
  stepBody: { fontSize: 15, lineHeight: 22 },
  link: { fontFamily: font.sans, fontSize: 13, color: c.link },
  confirm: { paddingTop: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, gap: space[3] },
  confirmText: { fontSize: 15, lineHeight: 22, color: c.ink },
  error: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: c.ink },
  versionsTitle: { fontFamily: font.sansSemiBold, fontSize: 15, color: c.ink, marginBottom: space[1] },
  versionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[3],
    minHeight: 44,
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  versionName: { fontFamily: font.sansSemiBold, fontSize: 15, color: c.ink },
  versionMeta: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted },
  versionOpen: { fontFamily: font.sansMedium, fontSize: 14, color: c.link, textDecorationLine: "underline" },
});
