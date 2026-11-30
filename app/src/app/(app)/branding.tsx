// Branding (CHR-32): the agency logo and one brand colour that appear at the
// top of every public fact sheet and its printed A4. The colour is used only
// for the header rule: it never replaces brass (verified) or clay (hazard).

import * as DocumentPicker from "expo-document-picker";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Platform, StyleSheet, Text, View } from "react-native";
import { SvgUri } from "react-native-svg";

import { LogoMark } from "@/components/Logo";
import { Screen, TopBar } from "@/components/Screen";
import { Body, Button, Field, TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { type Branding, BrandingError, fetchBranding, logoPublicUrl, readPickedFile, saveBranding } from "@/lib/branding";
import { LOGO_TYPES, type LogoType, MIN_CONTRAST, checkLogo, contrastWithPage, normaliseHex } from "@/shared/branding";
import { color, font, radius, space } from "@/theme/tokens";

const c = color.light;

type Picked = { uri: string; bytes: Uint8Array; type: LogoType; name: string };

/** Checks what the agent typed. Empty is fine (no colour). */
function colourCheck(input: string): { hex: string | null; error: string | null; ratio: number | null } {
  if (!input.trim()) return { hex: null, error: null, ratio: null };
  const hex = normaliseHex(input);
  if (!hex) return { hex: null, error: "Enter the colour as a hex code, like #2f4a3c.", ratio: null };
  const ratio = contrastWithPage(hex);
  if (ratio < MIN_CONTRAST) {
    return {
      hex,
      ratio,
      error: `This colour is too light to read against the fact sheet's page (${ratio.toFixed(1)}:1). Pick a darker one, with at least ${MIN_CONTRAST}:1 contrast.`,
    };
  }
  return { hex, error: null, ratio };
}

function LogoImage({ uri, svg, label }: { uri: string; svg: boolean; label: string }) {
  // Native Image can't draw SVG; react-native-svg parses it into shapes
  // (nothing in the file runs). On web, Image renders as a plain <img>.
  if (svg && Platform.OS !== "web") {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={label}>
        <SvgUri uri={uri} width={200} height={56} />
      </View>
    );
  }
  return <Image source={{ uri }} style={styles.logo} resizeMode="contain" accessibilityLabel={label} accessibilityRole="image" />;
}

export default function BrandingScreen() {
  const { agent } = useAuth();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "unavailable" | "error">("loading");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [colourInput, setColourInput] = useState("");
  const [colourTouched, setColourTouched] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadState("loading");
    const r = await fetchBranding();
    if (r.status !== "ok") return setLoadState(r.status);
    setBranding(r.branding);
    setColourInput(r.branding.color ?? "");
    setLoadState("ok");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const colour = colourCheck(colourInput);
  const ruleColour = colour.error ? null : colour.hex;
  const currentLogoUri = picked?.uri ?? (!removeLogo && branding?.logo_path ? logoPublicUrl(branding.logo_path) : null);
  const currentIsSvg = picked ? picked.type === "image/svg+xml" : !!branding?.logo_path?.endsWith(".svg");
  const agencyLabel = agent?.agency_name ?? "Your agency";

  async function pickLogo() {
    setLogoError(null);
    setSaveError(null);
    setSaved(false);
    const res = await DocumentPicker.getDocumentAsync({
      type: Object.keys(LOGO_TYPES),
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    // Check the size before reading a very large file into memory.
    if (asset.size && asset.size > 2 * 1024 * 1024) {
      setLogoError(`This logo is ${(asset.size / (1024 * 1024)).toFixed(1)} MB. Logos can be up to 2 MB.`);
      return;
    }
    try {
      const bytes = await readPickedFile(asset);
      const check = checkLogo(bytes, asset.name, asset.mimeType);
      if (!check.ok) {
        setLogoError(check.message);
        return;
      }
      setPicked({ uri: asset.uri, bytes, type: check.type, name: asset.name });
      setRemoveLogo(false);
    } catch {
      setLogoError("We couldn't open that file. Try choosing it again.");
    }
  }

  async function save() {
    setColourTouched(true);
    setSaveError(null);
    setSaved(false);
    if (!branding) return;
    if (colour.error) {
      // Shown under the field too; repeated here so it's seen beside the button. Nothing is saved.
      setSaveError(colour.error);
      return;
    }
    setBusy(true);
    try {
      const next = await saveBranding({
        current: branding,
        newLogo: picked ? { bytes: picked.bytes, type: picked.type } : null,
        removeLogo,
        color: colour.hex,
      });
      setBranding(next);
      setPicked(null);
      setRemoveLogo(false);
      setColourInput(next.color ?? "");
      setSaved(true);
    } catch (e) {
      setSaveError(e instanceof BrandingError ? e.message : "We couldn't save your branding. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const canEdit = loadState === "ok" && !!branding?.can_edit;

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Branding" />
      <Screen
        bottom={
          canEdit ? (
            <View style={{ flex: 1, gap: space[3] }}>
              {saveError ? (
                <Text style={styles.barMessage} accessibilityLiveRegion="polite">
                  {saveError}
                </Text>
              ) : saved ? (
                <Text style={[styles.barMessage, { color: c.brand }]} accessibilityLiveRegion="polite">
                  Saved. Your fact sheets now show this branding.
                </Text>
              ) : null}
              <Button label="Save branding" onPress={save} busy={busy} />
            </View>
          ) : undefined
        }
      >
        <Text style={styles.heading} accessibilityRole="header">
          Your fact sheet branding
        </Text>
        <Body>
          Your agency&apos;s logo and colour go at the top of every fact sheet buyers see, on screen and printed. The
          &ldquo;Made with Know My Home&rdquo; credit stays at the bottom.
        </Body>

        {loadState === "loading" ? (
          <ActivityIndicator style={{ marginTop: space[6] }} color={c.ink} />
        ) : loadState === "unavailable" ? (
          <Body style={styles.notice}>Branding isn&apos;t switched on yet. Your fact sheets use the standard look for now.</Body>
        ) : loadState === "error" ? (
          <View style={{ marginTop: space[5], gap: space[3] }}>
            <Body>We couldn&apos;t load your branding. Check your connection.</Body>
            <TextLink label="Try again" onPress={load} />
          </View>
        ) : !canEdit ? (
          <Body style={styles.notice}>Your agency&apos;s admin looks after its branding. Ask them to change it.</Body>
        ) : (
          <>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              Logo
            </Text>
            <View style={styles.logoBox}>
              {currentLogoUri ? (
                <LogoImage uri={currentLogoUri} svg={currentIsSvg} label={`${agencyLabel} logo preview`} />
              ) : (
                <Text style={styles.muted}>No logo yet</Text>
              )}
            </View>
            {picked ? <Text style={styles.hint}>New logo: {picked.name}. Not saved yet.</Text> : null}
            {removeLogo ? <Text style={styles.hint}>The logo will be removed when you save.</Text> : null}
            {logoError ? (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {logoError}
              </Text>
            ) : (
              <Text style={styles.hint}>PNG, JPG or SVG, up to 2 MB. A wide logo on a clear background prints best.</Text>
            )}
            <View style={styles.logoActions}>
              <View style={{ flex: 1 }}>
                <Button label={currentLogoUri ? "Choose a different logo" : "Choose logo"} variant="secondary" onPress={pickLogo} />
              </View>
            </View>
            {currentLogoUri ? (
              <View style={{ alignItems: "flex-start", marginTop: space[4] }}>
                <TextLink
                  label={picked ? "Don't use this logo" : "Remove logo"}
                  onPress={() => {
                    setSaved(false);
                    if (picked) setPicked(null);
                    else setRemoveLogo(true);
                  }}
                />
              </View>
            ) : null}

            <Text style={styles.sectionTitle} accessibilityRole="header">
              Brand colour
            </Text>
            <View style={styles.colourRow}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Hex code"
                  value={colourInput}
                  onChangeText={(t) => {
                    setColourInput(t);
                    setSaved(false);
                    setSaveError(null);
                  }}
                  onBlur={() => setColourTouched(true)}
                  placeholder="#2f4a3c"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={7}
                  error={colourTouched || colour.ratio !== null ? colour.error : null}
                  hint={
                    colour.ratio !== null && !colour.error
                      ? `Contrast ${colour.ratio.toFixed(1)}:1 against the page. Good to print.`
                      : "Used for the line under the fact sheet header. Leave blank for none."
                  }
                />
              </View>
              <View
                style={[styles.swatch, { backgroundColor: colour.hex ?? "transparent" }]}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            </View>

            <Text style={styles.sectionTitle} accessibilityRole="header">
              Preview
            </Text>
            <View style={styles.preview} accessibilityLabel="Preview of the top of your fact sheet">
              {currentLogoUri ? (
                <LogoImage uri={currentLogoUri} svg={currentIsSvg} label={`${agencyLabel} logo on the fact sheet`} />
              ) : null}
              <View style={styles.previewCredit}>
                <LogoMark size={16} />
                <Text style={styles.previewSmall}>Property fact sheet</Text>
              </View>
              <Text style={styles.previewAddress}>12 Example Street</Text>
              <Text style={styles.previewSmall}>
                Checked and signed off by {agent?.display_name ?? "you"}
                {agent?.agency_name ? `, ${agent.agency_name}` : ""}.
              </Text>
              <View style={[styles.previewRule, ruleColour ? { backgroundColor: ruleColour } : { height: 0 }]} />
              <Text style={[styles.previewSmall, { marginTop: space[3] }]}>
                Hazard flags and agent-confirmed marks keep their own colours.
              </Text>
            </View>

          </>
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: font.serif, fontSize: 24, lineHeight: 29, color: c.ink, marginBottom: space[3] },
  sectionTitle: { fontFamily: font.serif, fontSize: 20, lineHeight: 25, color: c.ink, marginTop: space[6], marginBottom: space[3] },
  notice: { marginTop: space[5], paddingLeft: space[3], borderLeftWidth: 3, borderLeftColor: c.ink },
  logoBox: {
    minHeight: 96,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
    borderRadius: radius.sm,
    padding: space[4],
  },
  logo: { width: 200, height: 56 },
  logoActions: { flexDirection: "row", marginTop: space[4] },
  muted: { fontFamily: font.sans, fontSize: 14, color: c.inkMuted },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted, marginTop: space[2] },
  // Errors stay in ink, not clay: clay (signal) is reserved for Rule 10.7 hazard flags.
  error: { fontFamily: font.sansMedium, fontSize: 13, lineHeight: 18, color: c.ink, marginTop: space[2] },
  barMessage: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: c.ink },
  colourRow: { flexDirection: "row", alignItems: "flex-start", gap: space[3] },
  swatch: {
    width: 50,
    height: 50,
    marginTop: 16 + space[3] + 3,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
  },
  preview: { paddingVertical: space[4], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, gap: space[2] },
  previewCredit: { flexDirection: "row", alignItems: "center", gap: space[2] },
  previewAddress: { fontFamily: font.serif, fontSize: 22, lineHeight: 26, color: c.ink },
  previewSmall: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: c.inkMuted },
  previewRule: { height: 2, marginTop: space[3] },
});
