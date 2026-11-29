// LINZ address search and property lookup for the agent app (CHR-37, CHR-46).
// Runs as a Supabase edge function so the agent app can call it from any
// origin with the agent's session (verify_jwt). The LINZ key is a function
// secret and never reaches the app.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { LinzError, lookupProperty, searchAddresses } from "./linz.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);
  const body = (await req.json().catch(() => null)) as { action?: string; query?: string; address_id?: number } | null;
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
    console.error("linz", body?.action, String(e));
    return json({ error: notFound ? "address_not_found" : "linz_unavailable" }, notFound ? 404 : 502);
  }
});
