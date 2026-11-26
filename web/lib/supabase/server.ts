import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// For server components and route handlers. Also where the Claude draft
// step, LINZ/Cotality lookups and PDF generation will run — see the spec's
// Security section: API keys for Claude, LINZ and Cotality live only here,
// never in the app or the browser bundle.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // setAll called from a Server Component; safe to ignore if you
            // have middleware refreshing the session.
          }
        },
      },
    }
  );
}
