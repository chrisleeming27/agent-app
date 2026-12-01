// Review screen: the per-listing switch for "Next steps for buyers" (CHR-54).
// Saves straight away (also after sign-off): switching it off removes the
// section from the live fact sheet. Hidden if the database doesn't support
// it yet.

import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { TextLink } from "@/components/ui";
import { fetchListingShowProviders, fetchProviders, setListingShowProviders } from "@/lib/providers";
import type { Provider } from "@/shared/providers";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function BuyerNextSteps({ listingId, published }: { listingId: string; published: boolean }) {
  const [show, setShow] = useState<boolean | null>(null);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      fetchListingShowProviders(listingId).then(setShow);
      fetchProviders().then((r) => setProviders(r.status === "ok" ? r.providers : null));
    }, [listingId])
  );

  if (show === null) return null;

  async function toggle(next: boolean) {
    const prev = show;
    setShow(next);
    setBusy(true);
    setError(null);
    const e = await setListingShowProviders(listingId, next);
    setBusy(false);
    if (e) {
      setShow(prev);
      setError(e);
    }
  }

  const inspectors = providers?.filter((p) => p.kind === "inspector").length ?? 0;
  const lawyers = providers?.filter((p) => p.kind === "lawyer").length ?? 0;
  const referrals = providers?.filter((p) => p.referral_benefit).length ?? 0;

  return (
    <View>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        Next steps for buyers
      </Text>
      <View style={styles.row}>
        <Text style={styles.label} nativeID="next-steps-label">
          Show this section on the fact sheet
        </Text>
        <Switch
          value={show}
          onValueChange={toggle}
          disabled={busy}
          accessibilityLabel="Show Next steps for buyers on the fact sheet"
          trackColor={{ false: c.line, true: c.brand }}
          thumbColor={c.surface}
          {...({ activeThumbColor: c.surface } as object)}
        />
      </View>
      <Text style={styles.body} accessibilityLiveRegion="polite">
        {!show
          ? "Off. Buyers won't see the section, your suggested providers or the advice to get an inspection and a lawyer (the general disclaimer stays)."
          : providers && providers.length > 0
            ? `On. Buyers see the advice to get an inspection and a lawyer, that they can choose their own, and your ${count(inspectors, "inspector", "inspectors")} and ${count(lawyers, "lawyer", "lawyers")}${referrals > 0 ? `, with ${count(referrals, "referral benefit", "referral benefits")} disclosed` : ""}.`
            : "On. You haven't added any providers, so buyers see the general advice only, including that they can choose their own."}
        {published ? " Changes show on the live fact sheet straight away." : ""}
      </Text>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={{ alignItems: "flex-start", marginTop: space[3] }}>
        <TextLink label="Edit your recommended providers" onPress={() => router.push("/providers")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontFamily: font.serif, fontSize: 22, lineHeight: 28, color: c.ink, marginTop: space[6], marginBottom: space[1] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[4],
    paddingVertical: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  label: { flex: 1, fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 22, color: c.ink },
  body: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted, marginTop: space[3] },
  error: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.ink, marginTop: space[2] },
});
