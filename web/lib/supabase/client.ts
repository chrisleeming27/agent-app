import { createBrowserClient } from "@supabase/ssr";

// For client components (the vendor questionnaire and visitor fact-sheet
// pages). Anonymous/public access only — RLS on the database is what
// actually protects data, this key carries no special privilege.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
