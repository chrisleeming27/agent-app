// Recommended providers (CHR-54): the building inspectors and property lawyers
// this agent suggests to buyers. Entered once here, shown under "Next steps
// for buyers" on every fact sheet, unless switched off for a listing on its
// review screen. Manual entry only for now (no business lookup, no starter
// list). Any benefit the agent or agency gets for a referral is disclosed on
// the fact sheet next to the provider (REAA Code of Conduct).

import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { Chips } from "@/components/Chips";
import { Screen, TopBar } from "@/components/Screen";
import { Body, Button, Field, TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { deleteProvider, fetchProviders, saveProvider } from "@/lib/providers";
import {
  MAX_DETAILS,
  MAX_NAME,
  PROVIDER_KINDS,
  type Provider,
  type ProviderDraft,
  type ProviderKind,
  benefitDisclosure,
  validateProvider,
} from "@/shared/providers";
import { color, font, space } from "@/theme/tokens";

const c = color.light;

const EMPTY: ProviderDraft = { kind: null, name: "", details: "", phone: "", website: "", referral_benefit: false, benefit_details: "" };

export default function Providers() {
  const { agent } = useAuth();
  const [loadState, setLoadState] = useState<"loading" | "ok" | "unavailable" | "error">("loading");
  const [providers, setProviders] = useState<Provider[]>([]);
  // undefined: showing the list; null: adding; string: editing that id.
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState<ProviderDraft>(EMPTY);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetchProviders();
    if (r.status === "ok") setProviders(r.providers);
    setLoadState(r.status);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  function open(p: Provider | null, kind?: ProviderKind) {
    setDraft(
      p
        ? { kind: p.kind, name: p.name, details: p.details ?? "", phone: p.phone ?? "", website: p.website ?? "", referral_benefit: p.referral_benefit, benefit_details: p.benefit_details ?? "" }
        : { ...EMPTY, kind: kind ?? null }
    );
    setEditing(p ? p.id : null);
    setTried(false);
    setError(null);
    setConfirmDelete(false);
    setNotice(null);
  }

  function close(message: string | null) {
    setEditing(undefined);
    setNotice(message);
    setConfirmDelete(false);
  }

  const errors = validateProvider(draft);
  const show = (k: keyof typeof errors) => (tried ? errors[k] ?? null : null);
  const invalid = Object.keys(errors).length > 0;
  const barError = tried && invalid ? "Check the highlighted fields." : error;
  const set = (patch: Partial<ProviderDraft>) => setDraft((d) => ({ ...d, ...patch }));

  async function save() {
    setTried(true);
    if (invalid) return;
    setBusy(true);
    setError(null);
    const e = await saveProvider(editing ?? null, draft);
    setBusy(false);
    if (e) return setError(e);
    await load();
    close(editing ? "Saved. Your fact sheets show the change." : "Added. It shows on your fact sheets.");
  }

  async function remove() {
    if (!editing) return;
    setBusy(true);
    const e = await deleteProvider(editing);
    setBusy(false);
    if (e) return setError(e);
    await load();
    close("Removed from your fact sheets.");
  }

  const isEditing = editing !== undefined;
  const agentName = agent?.display_name ?? "You";

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Recommended providers" onBack={isEditing ? () => close(null) : undefined} />
      <Screen
        bottom={
          isEditing ? (
            <View style={{ flex: 1, gap: space[3] }}>
              {barError ? (
                <Text style={styles.barMessage} accessibilityRole="alert">
                  {barError}
                </Text>
              ) : null}
              <View style={{ flexDirection: "row", gap: space[3] }}>
                <View style={{ flex: 1 }}>
                  <Button label="Cancel" variant="secondary" onPress={() => close(null)} />
                </View>
                <View style={{ flex: 2 }}>
                  <Button label={editing ? "Save changes" : "Add provider"} onPress={save} busy={busy} />
                </View>
              </View>
            </View>
          ) : undefined
        }
      >
        {loadState === "loading" ? (
          <ActivityIndicator style={{ marginTop: space[6] }} color={c.ink} />
        ) : loadState === "unavailable" ? (
          <Body style={{ marginTop: space[5] }}>Recommended providers aren&apos;t switched on yet.</Body>
        ) : loadState === "error" ? (
          <View style={{ marginTop: space[5], gap: space[3] }}>
            <Body>We couldn&apos;t load your providers. Check your connection.</Body>
            <TextLink label="Try again" onPress={load} />
          </View>
        ) : isEditing ? (
          <View>
            <Text style={styles.heading} accessibilityRole="header">
              {editing ? "Edit provider" : "Add a provider"}
            </Text>
            <Text style={styles.label} nativeID="kind-label">
              Type
            </Text>
            <Chips
              options={PROVIDER_KINDS.map((k) => ({ value: k.value, label: k.label }))}
              value={draft.kind}
              onChange={(v) => set({ kind: v as ProviderKind })}
            />
            {show("kind") ? <Text style={styles.error}>{show("kind")}</Text> : null}
            <View style={{ height: space[5] }} />

            <Field
              label="Name"
              value={draft.name}
              onChangeText={(t) => set({ name: t })}
              placeholder="e.g. Harbour Building Inspections"
              maxLength={MAX_NAME}
              error={show("name")}
              hint="The person or firm, as buyers should search for them."
            />
            <Field
              label="Details (optional)"
              value={draft.details ?? ""}
              onChangeText={(t) => set({ details: t })}
              placeholder="e.g. NZIBI member · Wellington and Hutt Valley"
              maxLength={MAX_DETAILS}
              error={show("details")}
              hint="Accreditation, areas covered or what they do."
            />
            <Field
              label="Phone"
              value={draft.phone ?? ""}
              onChangeText={(t) => set({ phone: t })}
              placeholder="e.g. 04 555 0101"
              keyboardType="phone-pad"
              autoComplete="off"
              error={show("phone") ?? show("contact")}
            />
            <Field
              label="Website"
              value={draft.website ?? ""}
              onChangeText={(t) => set({ website: t })}
              placeholder="e.g. harbourinspections.co.nz"
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              error={show("website")}
              hint="Add a phone number, a website or both."
            />

            <Text style={styles.label}>Do you or your agency get anything for referring buyers to them?</Text>
            <Chips
              options={[
                { value: "no", label: "No" },
                { value: "yes", label: "Yes" },
              ]}
              value={draft.referral_benefit ? "yes" : "no"}
              onChange={(v) => set({ referral_benefit: v === "yes" })}
            />
            <Text style={styles.hint}>
              A fee, gift, discount or referrals back all count. Buyers are told next to the provider.
            </Text>
            {draft.referral_benefit ? (
              <View style={{ marginTop: space[5] }}>
                <Field
                  label="What do you get?"
                  value={draft.benefit_details ?? ""}
                  onChangeText={(t) => set({ benefit_details: t })}
                  placeholder="e.g. $100 referral fee per inspection"
                  maxLength={MAX_DETAILS}
                  error={show("benefit_details")}
                />
                <Text style={styles.previewLabel}>Buyers will see</Text>
                <Text style={styles.preview}>
                  {benefitDisclosure(draft, agentName, agent?.agency_name) ?? ""}
                </Text>
              </View>
            ) : null}

            {editing ? (
              <View style={styles.deleteBlock}>
                {confirmDelete ? (
                  <View style={{ gap: space[3] }}>
                    <Body style={{ color: c.ink }}>Remove {draft.name || "this provider"} from all your fact sheets?</Body>
                    <View style={{ flexDirection: "row", gap: space[3] }}>
                      <View style={{ flex: 1 }}>
                        <Button label="Keep" variant="secondary" onPress={() => setConfirmDelete(false)} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button label="Yes, remove" variant="secondary" onPress={remove} busy={busy} />
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={{ alignItems: "flex-start" }}>
                    <TextLink label="Remove this provider" onPress={() => setConfirmDelete(true)} />
                  </View>
                )}
              </View>
            ) : null}
          </View>
        ) : (
          <View>
            <Text style={styles.heading} accessibilityRole="header">
              Your recommended providers
            </Text>
            <Body>
              Building inspectors and property lawyers you suggest to buyers. They show under &ldquo;Next steps for
              buyers&rdquo; on every fact sheet you sign off, on screen only. You can turn them off for a listing on its
              review screen. The fact sheet always tells buyers they can choose their own.
            </Body>
            {notice ? (
              <Text style={[styles.barMessage, { color: c.brand, marginTop: space[4] }]} accessibilityLiveRegion="polite">
                {notice}
              </Text>
            ) : null}

            {PROVIDER_KINDS.map((k) => {
              const items = providers.filter((p) => p.kind === k.value);
              return (
                <View key={k.value}>
                  <Text style={styles.sectionTitle} accessibilityRole="header">
                    {k.plural}
                  </Text>
                  {items.length === 0 ? (
                    <Text style={[styles.muted, { paddingVertical: space[4] }]}>None yet. Buyers see the general advice only.</Text>
                  ) : (
                    items.map((p) => (
                      <Pressable
                        key={p.id}
                        accessibilityRole="button"
                        accessibilityHint="Opens the provider to edit or remove"
                        onPress={() => open(p)}
                        style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.surfaceRaised }]}
                      >
                        <Text style={styles.name}>{p.name}</Text>
                        {p.details ? <Text style={styles.muted}>{p.details}</Text> : null}
                        <Text style={styles.muted}>{[p.phone, p.website?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · ")}</Text>
                        {p.referral_benefit ? <Text style={styles.benefit}>Referral benefit disclosed: {p.benefit_details}</Text> : null}
                      </Pressable>
                    ))
                  )}
                  <View style={{ marginTop: space[3] }}>
                    <Button label={k.value === "inspector" ? "Add inspector" : "Add lawyer"} variant="secondary" onPress={() => open(null, k.value)} />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: font.serif, fontSize: 24, lineHeight: 29, color: c.ink, marginBottom: space[3] },
  sectionTitle: { fontFamily: font.serif, fontSize: 20, lineHeight: 26, color: c.ink, marginTop: space[6], marginBottom: space[1] },
  row: { paddingVertical: space[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line, gap: 2 },
  name: { fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 24, color: c.ink },
  muted: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: c.inkMuted },
  benefit: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 21, color: c.ink },
  label: { fontFamily: font.sansSemiBold, fontSize: 16, lineHeight: 22, color: c.ink, marginBottom: space[3] },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted, marginTop: space[2] },
  // Errors stay in ink, not clay: clay (signal) is reserved for Rule 10.7 hazard flags.
  error: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.ink, marginTop: space[2] },
  barMessage: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: c.ink },
  previewLabel: { fontFamily: font.sansSemiBold, fontSize: 13, color: c.inkMuted, marginBottom: space[1] },
  preview: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 21, color: c.ink, paddingLeft: space[3], borderLeftWidth: 3, borderLeftColor: c.line },
  deleteBlock: { marginTop: space[6], paddingTop: space[5], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
});
