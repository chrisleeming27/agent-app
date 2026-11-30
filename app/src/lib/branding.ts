// Agency branding (CHR-32): read, upload and save through the database
// functions in supabase/migrations/20261129190000_agency_branding.sql.
// If that migration isn't applied yet, fetchBranding() reports
// "unavailable" and the app hides the Branding entry point.

import { Platform } from "react-native";

import { LOGO_BUCKET, LOGO_TYPES, type LogoType } from "@/shared/branding";
import { supabase } from "./supabase";

export type Branding = {
  agency_id: string | null;
  can_edit: boolean;
  logo_path: string | null;
  color: string | null;
};

export type BrandingResult = { status: "ok"; branding: Branding } | { status: "unavailable" } | { status: "error" };

/** PostgREST answers "function not found" when the migration isn't applied. */
function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? ""));
}

export async function fetchBranding(): Promise<BrandingResult> {
  const { data, error } = await supabase.rpc("agent_branding");
  if (isMissingFunction(error)) return { status: "unavailable" };
  if (error || !data) return { status: "error" };
  return { status: "ok", branding: data as Branding };
}

export function logoPublicUrl(path: string): string {
  return supabase.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Reads a picked file's bytes on web (File) or native (file:// uri). */
export async function readPickedFile(asset: { uri: string; file?: File }): Promise<Uint8Array> {
  if (Platform.OS === "web" && asset.file) return new Uint8Array(await asset.file.arrayBuffer());
  const res = await fetch(asset.uri);
  return new Uint8Array(await res.arrayBuffer());
}

export class BrandingError extends Error {}

const SAVE_MESSAGES: Record<string, string> = {
  brand_color_low_contrast: "This colour is too light to read on the fact sheet. Pick a darker one.",
  brand_color_invalid: "Enter the colour as a hex code, like #2f4a3c.",
  brand_logo_invalid: "The logo didn't upload properly. Choose it again.",
  not_agency_admin: "Only your agency's admin can change its branding.",
};

function friendly(message: string | undefined, fallback: string): string {
  const key = Object.keys(SAVE_MESSAGES).find((k) => message?.includes(k));
  return key ? SAVE_MESSAGES[key] : fallback;
}

/**
 * Uploads a new logo (if given) into the agent's agency folder, then saves
 * the logo path and colour. Removes the previous logo file afterwards.
 */
export async function saveBranding(opts: {
  current: Branding;
  newLogo: { bytes: Uint8Array; type: LogoType } | null;
  removeLogo: boolean;
  color: string | null;
}): Promise<Branding> {
  const { current, newLogo, removeLogo, color } = opts;
  let logoPath = removeLogo ? null : current.logo_path;

  if (newLogo) {
    const { data: agencyId, error } = await supabase.rpc("agent_prepare_branding");
    if (error || !agencyId) throw new BrandingError(friendly(error?.message, "We couldn't save your branding. Check your connection and try again."));
    logoPath = `${agencyId}/logo-${Date.now()}.${LOGO_TYPES[newLogo.type]}`;
    const { error: upErr } = await supabase.storage
      .from(LOGO_BUCKET)
      .upload(logoPath, newLogo.bytes, { contentType: newLogo.type, upsert: false, cacheControl: "31536000" });
    if (upErr) throw new BrandingError("The logo didn't upload. Check your connection and try again.");
  }

  const { data, error } = await supabase.rpc("agent_save_branding", { p_logo_path: logoPath, p_color: color });
  if (error || !data) {
    if (newLogo && logoPath) await supabase.storage.from(LOGO_BUCKET).remove([logoPath]).catch(() => undefined);
    throw new BrandingError(friendly(error?.message, "We couldn't save your branding. Check your connection and try again."));
  }

  // Best effort: tidy up the logo file that's no longer used.
  if (current.logo_path && current.logo_path !== logoPath) {
    await supabase.storage.from(LOGO_BUCKET).remove([current.logo_path]).catch(() => undefined);
  }
  return data as Branding;
}
