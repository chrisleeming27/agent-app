// "Next steps for buyers" (CHR-54): the building inspectors and property
// lawyers an agent recommends. Shared by the agent app (Recommended providers
// screen) and the public fact sheet.
//
// Source of truth: this file. `npm run sync-shared` (repo root) copies it to
// app/src/shared/ and web/lib/shared/; don't edit those copies.
//
// The database enforces the same rules (supabase/migrations/
// 20261201100000_buyer_providers.sql): a phone or a website, http(s) websites
// only, and a described benefit whenever there is one.

export type ProviderKind = "inspector" | "lawyer";

export const PROVIDER_KINDS: { value: ProviderKind; label: string; plural: string }[] = [
  { value: "inspector", label: "Building inspector", plural: "Building inspectors" },
  { value: "lawyer", label: "Property lawyer or conveyancer", plural: "Property lawyers" },
];

/** A provider as buyers see it (public_fact_sheet_providers). */
export type PublicProvider = {
  kind: ProviderKind;
  name: string;
  details: string | null;
  phone: string | null;
  website: string | null;
  referral_benefit: boolean;
  benefit_details: string | null;
};

/** A provider row as the agent edits it (agent_providers). */
export type Provider = PublicProvider & { id: string; created_at?: string };

export type ProviderDraft = Omit<PublicProvider, "kind"> & { kind: ProviderKind | null };

export const MAX_NAME = 120;
export const MAX_DETAILS = 200;

const PHONE_RE = /^\+?[0-9][0-9 ()-]{5,19}$/;

/** Trims; adds https:// when the agent typed a bare domain. Empty → null. */
export function normaliseWebsite(input: string | null | undefined): string | null {
  const t = (input ?? "").trim();
  if (!t) return null;
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
}

/** Only http(s) links reach the fact sheet; anything else is dropped. */
export function safeWebsite(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** tel: link for a stored phone number, or null if it doesn't look like one. */
export function telHref(phone: string | null | undefined): string | null {
  const t = (phone ?? "").trim();
  if (!PHONE_RE.test(t)) return null;
  return `tel:${t.replace(/[^\d+]/g, "")}`;
}

/** Field errors for the agent's form, keyed by field. Empty object = valid. */
export function validateProvider(d: ProviderDraft): Partial<Record<"kind" | "name" | "contact" | "phone" | "website" | "benefit_details" | "details", string>> {
  const e: ReturnType<typeof validateProvider> = {};
  if (!d.kind) e.kind = "Choose inspector or lawyer.";
  const name = d.name.trim();
  if (!name) e.name = "Add the person's or firm's name.";
  else if (name.length > MAX_NAME) e.name = `Keep the name under ${MAX_NAME} characters.`;
  if ((d.details ?? "").length > MAX_DETAILS) e.details = `Keep this under ${MAX_DETAILS} characters.`;
  const phone = (d.phone ?? "").trim();
  const website = normaliseWebsite(d.website);
  if (!phone && !website) e.contact = "Add a phone number or a website, so buyers can get in touch.";
  if (phone && !PHONE_RE.test(phone)) e.phone = "Enter a phone number, like 04 555 0101.";
  if (website && (!safeWebsite(website) || /\s/.test(website) || !/^https?:\/\/[a-z0-9]/i.test(website))) e.website = "Enter a web address, like harbourinspections.co.nz.";
  if (d.referral_benefit && !(d.benefit_details ?? "").trim()) e.benefit_details = "Say what the benefit is. Buyers see this next to the provider.";
  if ((d.benefit_details ?? "").length > MAX_DETAILS) e.benefit_details = `Keep this under ${MAX_DETAILS} characters.`;
  return e;
}

/**
 * The disclosure printed next to a provider when the agent or agency gets a
 * benefit for the referral (REAA Code of Conduct: disclose referral benefits).
 */
export function benefitDisclosure(p: Pick<PublicProvider, "referral_benefit" | "benefit_details">, agentName: string, agencyName?: string | null): string | null {
  if (!p.referral_benefit) return null;
  const who = agencyName ? `${agentName} or ${agencyName}` : agentName;
  const what = (p.benefit_details ?? "").trim();
  return `Referral benefit: ${who} receives a benefit if you use this provider${what ? ` (${what.replace(/[.\s]+$/, "")})` : ""}.`;
}
