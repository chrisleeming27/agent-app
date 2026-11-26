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
  created_at: string;
};

export const LISTING_COLUMNS =
  "id, address_line, suburb, city, property_type, status, vendor_name, vendor_phone, vendor_confirmed_at, qr_token, signed_off_at, hazard_note, created_at";

export const STATUS_LABEL: Record<ListingStatus, string> = {
  draft: "Not sent yet",
  sent_to_vendor: "With the vendor",
  ready_to_review: "Ready to review",
  published: "Signed off",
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
