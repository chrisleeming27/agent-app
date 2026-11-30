import { createClient } from "@supabase/supabase-js";

// Vendors and buyers have no accounts. Everything they can do goes through
// security-definer database functions keyed by an unguessable token
// (vendor_open/vendor_save/vendor_submit, public_fact_sheet), so this
// client needs no session at all.
export function anonClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function friendlyError(message: string | undefined): string {
  if (!message) return "Something didn't save. Check your connection and try again.";
  if (message.includes("link_expired")) return "This link is no longer active. Ask your agent for a new one. Your answers so far are saved.";
  if (message.includes("link_invalid")) return "This link isn't valid. Check you've opened the whole link from your agent's message.";
  if (message.includes("file_too_big")) return "That file is over 20 MB. Try a smaller photo, or a PDF with fewer pages.";
  if (message.includes("file_type_not_allowed")) return "That file type can't be added. Upload a JPG, PNG, HEIC or PDF.";
  if (message.includes("already_signed_off")) return "Your agent has already signed off these answers. Contact them to change anything.";
  return "Something didn't save. Check your connection and try again.";
}
