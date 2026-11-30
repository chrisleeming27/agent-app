// CHR-36: counts a public fact sheet view or a Download PDF tap.
// Called by the fact sheet page in the buyer's browser. Goes through the anon
// client and the record_fact_sheet_event database function, which counts
// published listings only and drops repeats from the same browser within
// 30 minutes. Nothing about the visitor is stored except the random,
// 30-minute visitor key their browser sends.

import { anonClient } from "@/lib/supabase/anon";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{1,64}$/;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: unknown; kind?: unknown; visitor?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const kind = body?.kind;
  const visitor = typeof body?.visitor === "string" && UUID.test(body.visitor) ? body.visitor : null;
  if (!TOKEN.test(token) || (kind !== "view" && kind !== "pdf")) return json({ error: "bad_request" }, 400);

  const { data, error } = await anonClient().rpc("record_fact_sheet_event", {
    p_qr_token: token,
    p_kind: kind,
    p_visitor_key: visitor,
  });
  // Counting must never get in a buyer's way: report, don't throw.
  if (error) return json({ counted: false, error: "not_recorded" }, 502);
  return json({ counted: data === true });
}
