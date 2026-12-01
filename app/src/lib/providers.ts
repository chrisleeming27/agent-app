// The agent's recommended building inspectors and property lawyers (CHR-54),
// shown under "Next steps for buyers" on their fact sheets. Stored in
// agent_providers (RLS: each agent sees and edits only their own); see
// supabase/migrations/20261201100000_buyer_providers.sql. If that migration
// isn't applied yet, fetchProviders() reports "unavailable" and the app hides
// the entry points.

import { type Provider, type ProviderDraft, normaliseWebsite } from "@/shared/providers";
import { supabase } from "./supabase";

const COLUMNS = "id, kind, name, details, phone, website, referral_benefit, benefit_details, created_at";

export type ProvidersResult = { status: "ok"; providers: Provider[] } | { status: "unavailable" } | { status: "error" };

/** PostgREST answers "relation/function not found" when the migration isn't applied. */
export function isMissing(error: { code?: string; message?: string } | null): boolean {
  return (
    !!error &&
    (["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"].includes(error.code ?? "") ||
      /could not find|does not exist/i.test(error.message ?? ""))
  );
}

export async function fetchProviders(): Promise<ProvidersResult> {
  const { data, error } = await supabase.from("agent_providers").select(COLUMNS).order("created_at", { ascending: true });
  if (isMissing(error)) return { status: "unavailable" };
  if (error || !data) return { status: "error" };
  return { status: "ok", providers: data as Provider[] };
}

function toRow(d: ProviderDraft) {
  const phone = (d.phone ?? "").trim();
  const benefit = (d.benefit_details ?? "").trim();
  return {
    kind: d.kind,
    name: d.name.trim(),
    details: (d.details ?? "").trim() || null,
    phone: phone || null,
    website: normaliseWebsite(d.website),
    referral_benefit: d.referral_benefit,
    benefit_details: d.referral_benefit ? benefit || null : null,
  };
}

const SAVE_ERROR = "That didn't save. Check your connection and try again.";

export async function saveProvider(id: string | null, d: ProviderDraft): Promise<string | null> {
  const row = toRow(d);
  const { error } = id
    ? await supabase.from("agent_providers").update(row).eq("id", id)
    : await supabase.from("agent_providers").insert(row);
  return error ? SAVE_ERROR : null;
}

export async function deleteProvider(id: string): Promise<string | null> {
  const { error } = await supabase.from("agent_providers").delete().eq("id", id);
  return error ? "That didn't delete. Check your connection and try again." : null;
}

/** The per-listing switch, or null if the database doesn't have it yet. */
export async function fetchListingShowProviders(listingId: string): Promise<boolean | null> {
  const { data, error } = await supabase.from("listings").select("show_buyer_providers").eq("id", listingId).single();
  if (error || !data || typeof (data as { show_buyer_providers?: unknown }).show_buyer_providers !== "boolean") return null;
  return (data as { show_buyer_providers: boolean }).show_buyer_providers;
}

export async function setListingShowProviders(listingId: string, show: boolean): Promise<string | null> {
  const { error } = await supabase.rpc("agent_set_buyer_providers", { p_listing_id: listingId, p_show: show });
  return error ? "That didn't save. Check your connection and try again." : null;
}
