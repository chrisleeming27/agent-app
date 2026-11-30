import * as Clipboard from "expo-clipboard";
import { Platform, Share } from "react-native";

export type ListingStatus = "draft" | "sent_to_vendor" | "ready_to_review" | "published";

export type Listing = {
  id: string;
  address_line: string;
  suburb: string | null;
  city: string;
  property_type: string | null;
  status: ListingStatus;
  vendor_name: string | null;
  vendor_phone: string | null;
  vendor_confirmed_at: string | null;
  qr_token: string | null;
  signed_off_at: string | null;
  hazard_note: string | null;
  has_pending_review: boolean;
  linz_address_id: number | null;
  lat: number | null;
  lng: number | null;
  created_at: string;
};

export const LISTING_COLUMNS =
  "id, address_line, suburb, city, property_type, status, vendor_name, vendor_phone, vendor_confirmed_at, qr_token, signed_off_at, hazard_note, has_pending_review, linz_address_id, lat, lng, created_at";

export const STATUS_LABEL: Record<ListingStatus, string> = {
  draft: "Not sent yet",
  sent_to_vendor: "With the vendor",
  ready_to_review: "Ready to review",
  published: "Signed off",
};

/** The status to show an agent: a vendor update after sign-off needs their attention. */
export const statusLabel = (l: Pick<Listing, "status" | "has_pending_review">) =>
  l.status === "published" && l.has_pending_review ? "Vendor update to review" : STATUS_LABEL[l.status];

export type Amendment = {
  id: string;
  field_key: string;
  old_value: unknown;
  old_not_sure: boolean | null;
  value: unknown;
  not_sure: boolean;
};

export const PROPERTY_TYPES: { value: string; label: string }[] = [
  { value: "house", label: "House" },
  { value: "townhouse", label: "Townhouse" },
  { value: "apartment", label: "Apartment or unit" },
  { value: "lifestyle_block", label: "Lifestyle block" },
  { value: "section", label: "Section" },
];

const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const questionnaireUrl = (token: string) => `${WEB_URL}/q/${token}`;
export const factSheetUrl = (qrToken: string) => `${WEB_URL}/f/${qrToken}`;
/** The agent's own way in: "#agent" tells the page not to count this browser's views (CHR-36). Never share this one. */
export const agentFactSheetUrl = (qrToken: string) => `${factSheetUrl(qrToken)}#agent`;

/** Buyer views of the public fact sheet (CHR-36), from agent_fact_sheet_stats. */
export type FactSheetStats = { views: number; pdf_downloads: number; views_7d: number };

const times = (n: number) => (n === 1 ? "once" : `${n} times`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Viewed 34 times · 12 PDF downloads" and "5 in the last 7 days", or "No views yet". */
export function describeStats(s: FactSheetStats): { headline: string; recent: string | null } {
  if (s.views === 0 && s.pdf_downloads === 0) return { headline: "No views yet", recent: null };
  const headline = [
    s.views > 0 ? `Viewed ${times(s.views)}` : "Not viewed yet",
    s.pdf_downloads > 0 ? plural(s.pdf_downloads, "PDF download", "PDF downloads") : "no PDF downloads",
  ].join(" · ");
  const recent = s.views > 0 ? (s.views_7d > 0 ? `${plural(s.views_7d, "view", "views")} in the last 7 days` : "No views in the last 7 days") : null;
  return { headline, recent };
}

export const shortAddress = (l: Pick<Listing, "address_line" | "suburb" | "city">) =>
  [l.address_line, l.suburb ?? l.city].filter(Boolean).join(", ");

/** Opens the share sheet where there is one; otherwise copies to the clipboard. Returns what happened. */
export async function shareText(message: string): Promise<"shared" | "copied"> {
  if (Platform.OS !== "web") {
    await Share.share({ message });
    return "shared";
  }
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if (nav?.share) {
    try {
      await nav.share({ text: message });
      return "shared";
    } catch {
      // cancelled or blocked: fall back to copying
    }
  }
  await Clipboard.setStringAsync(message);
  return "copied";
}

/** A frozen copy of the fact sheet as published at one sign-off (CHR-31). */
export type FactSheetSnapshot = {
  address_line: string;
  suburb: string | null;
  city: string;
  property_type: string | null;
  linz_title_ref: string | null;
  last_confirmed_at: string | null;
  hazard_note: string | null;
  agent_name: string;
  agent_licence: string | null;
  agency_name: string | null;
  facts: { field_key: string; value: unknown; not_sure: boolean; source?: string; confirmed_by_agent?: boolean }[];
};

export type FactSheetVersion = {
  version: number;
  signed_off_at: string;
  backfilled: boolean;
};

/** "29 November 2026", as the fact sheet prints dates. */
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" });
// ---------------------------------------------------------------- LINZ (CHR-37, CHR-46)
import type { LinzAddress, LinzData } from "@/shared/linz";
import { supabase } from "./supabase";

// Calls the "linz" Supabase edge function with the agent's session. The LINZ
// key lives there as a function secret.
async function linzCall<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke("linz", { body });
  if (error || !data) throw new Error("linz_unavailable");
  return data as T;
}

export const searchLinzAddresses = (query: string) => linzCall<{ addresses: LinzAddress[] }>({ action: "search", query }).then((r) => r.addresses);

/** Fetches what LINZ holds for the address and saves it against the listing. */
export async function fetchAndSaveLinz(listingId: string, addressId: number): Promise<LinzData> {
  const { data } = await linzCall<{ data: LinzData }>({ action: "lookup", address_id: addressId });
  const { error } = await supabase.rpc("agent_save_linz", {
    p_listing_id: listingId,
    p_address_id: addressId,
    p_data: data,
    p_title_ref: data.titles[0]?.title_no ?? "",
  });
  if (error) throw new Error("save_failed");
  return data;
}
