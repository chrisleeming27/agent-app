// LINZ address search and property lookup for the agent app (CHR-37, CHR-46).
// The LINZ key stays on this server. Only a signed-in agent may call it: the
// app sends its Supabase access token as a bearer token.

import { createClient } from "@supabase/supabase-js";

import { LinzError, lookupProperty, searchAddresses } from "@/lib/linz/server";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "not_signed_in" }, 401);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user } = await supabase.auth.getUser(token);
  if (!user.user) return json({ error: "not_signed_in" }, 401);

  const body = (await request.json().catch(() => null)) as { action?: string; query?: string; address_id?: number } | null;
  try {
    if (body?.action === "search" && typeof body.query === "string") {
      return json({ addresses: await searchAddresses(body.query.slice(0, 120)) });
    }
    if (body?.action === "lookup" && Number.isFinite(body.address_id)) {
      return json({ data: await lookupProperty(Number(body.address_id)) });
    }
    return json({ error: "bad_request" }, 400);
  } catch (e) {
    const notFound = e instanceof LinzError && e.message === "address_not_found";
    return json({ error: notFound ? "address_not_found" : "linz_unavailable" }, notFound ? 404 : 502);
  }
}
