// The agent's listings. Layout follows design/screens/listings.html:
// a plain list separated by hairlines, no cards.

import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LogoMark } from "@/components/Logo";
import { Body, Button, Heading, TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { fetchBranding } from "@/lib/branding";
import { fetchProviders } from "@/lib/providers";
import { LISTING_COLUMNS, type Listing, statusLabel } from "@/lib/listings";
import { supabase } from "@/lib/supabase";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

export default function Listings() {
  const insets = useSafeAreaInsets();
  const { agent, signOut } = useAuth();
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Only offer Branding once the database supports it (CHR-32 migration).
  const [brandingAvailable, setBrandingAvailable] = useState(false);

  // Same for recommended providers (CHR-54 migration).
  const [providersAvailable, setProvidersAvailable] = useState(false);

  useEffect(() => {
    fetchBranding().then((r) => setBrandingAvailable(r.status === "ok"));
    fetchProviders().then((r) => setProvidersAvailable(r.status !== "unavailable"));
  }, []);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase
      .from("listings")
      .select(LISTING_COLUMNS)
      .order("created_at", { ascending: false });
    if (e) setError("We couldn't load your listings. Pull down to try again.");
    else {
      setError(null);
      setListings(data as Listing[]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space[5], paddingBottom: insets.bottom + space[7] }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={styles.header}>
          <LogoMark size={28} />
          <Text style={styles.agency}>{agent?.agency_name ?? agent?.display_name ?? ""}</Text>
        </View>

        <Heading style={{ marginTop: space[6] }}>Your listings</Heading>

        {error ? <Body>{error}</Body> : null}

        {listings && listings.length === 0 ? (
          <Body style={{ marginBottom: space[5] }}>
            No listings yet. Add your first one, then send the vendor their questionnaire.
          </Body>
        ) : null}

        <View style={{ marginBottom: space[6] }}>
          {listings?.map((l, i) => (
            <Pressable
              key={l.id}
              accessibilityRole="button"
              accessibilityHint="Opens the listing"
              onPress={() => router.push({ pathname: "/listing/[id]", params: { id: l.id } })}
              style={({ pressed }) => [styles.row, i === 0 && styles.firstRow, pressed && { backgroundColor: c.surfaceRaised }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.address}>{l.address_line}</Text>
                <Text style={styles.suburb}>{[l.suburb, l.city].filter(Boolean).join(", ")}</Text>
              </View>
              <Text style={[styles.status, (l.status === "ready_to_review" || l.has_pending_review) && { color: c.brand, fontFamily: font.sansSemiBold }]}>
                {statusLabel(l)}
              </Text>
            </Pressable>
          ))}
        </View>

        <Button label="New listing" onPress={() => router.push("/new")} />
        <View style={{ alignItems: "center", marginTop: space[6], gap: space[5] }}>
          {brandingAvailable ? <TextLink label="Fact sheet branding" onPress={() => router.push("/branding")} /> : null}
          {providersAvailable ? <TextLink label="Recommended inspectors and lawyers" onPress={() => router.push("/providers")} /> : null}
          <TextLink label="Sign out" onPress={signOut} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space[5] },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  agency: { fontFamily: font.sansMedium, fontSize: 13, color: c.inkMuted },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[4],
    paddingVertical: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  firstRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  address: { fontFamily: font.serif, fontSize: 18, lineHeight: 23, color: c.ink },
  suburb: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, marginTop: 2 },
  status: { fontFamily: font.sansMedium, fontSize: 13, color: c.inkMuted },
});
