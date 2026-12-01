import type { BrowserContext, Route } from "@playwright/test";

// A small in-memory stand-in for Supabase REST + auth, installed with
// context.route() so both apps (agent app and vendor site) share one "database".
// It mirrors the rules the real database enforces for the flows under test:
// - vendor_open raises link_invalid / link_expired (revoked or past expires_at)
// - PATCH/GET apply eq / is / gt filters, order=created_at.desc, limit
// It is deliberately small; extend it when a new flow needs more.

const SUPABASE_URL = "http://127.0.0.1:54321";
export const AGENT_ID = "11111111-1111-1111-1111-111111111111";

type Row = Record<string, unknown>;
export type MockDb = Record<string, Row[]>;
export type MockSupabase = {
  db: MockDb;
  /** Make the next PATCHes to a table fail: "offline" aborts the request, "zero-rows" matches nothing (as RLS would). */
  failPatch: { table: string; mode: "offline" | "zero-rows" } | null;
};

function applyFilters(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows;
  for (const [key, raw] of params) {
    if (["select", "order", "limit", "offset", "columns"].includes(key)) continue;
    const dot = raw.indexOf(".");
    const op = raw.slice(0, dot);
    const val = raw.slice(dot + 1);
    out = out.filter((r) => {
      const v = r[key];
      if (op === "eq") return String(v) === val;
      if (op === "is") return val === "null" ? v == null : String(v) === val;
      if (op === "gt") return v != null && String(v) > val;
      return true;
    });
  }
  if (params.get("order")?.startsWith("created_at.desc")) {
    out = [...out].sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1));
  }
  const limit = params.get("limit");
  return limit ? out.slice(0, Number(limit)) : out;
}

const isLive = (l: Row) => !l.revoked_at && new Date(String(l.expires_at)) > new Date();

function vendorOpen(db: MockDb, token: string) {
  const link = db.vendor_links?.find((l) => l.token === token);
  if (!link) return { status: 400, body: { code: "P0001", message: "link_invalid" } };
  if (!isLive(link)) return { status: 400, body: { code: "P0001", message: "link_expired" } };
  const listing = db.listings.find((l) => l.id === link.listing_id)!;
  const answers = (db.facts ?? [])
    .filter((f) => f.listing_id === listing.id)
    .map(({ field_key, value, not_sure, not_sure_confirmed }) => ({ field_key, value, not_sure, not_sure_confirmed }));
  return { status: 200, body: { ...listing, agent_name: "Test Agent", agency_name: null, answers } };
}

// CHR-40: same checks as public.agent_mark_settled.
function markSettled(db: MockDb, p: { p_listing_id: string; p_settled_on: string | null }) {
  const listing = db.listings.find((l) => l.id === p.p_listing_id);
  if (!listing) return { status: 400, body: { code: "P0001", message: "not_your_listing" } };
  if (listing.personal_data_deleted_at) return { status: 400, body: { code: "P0001", message: "personal_data_already_deleted" } };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
  if (p.p_settled_on && p.p_settled_on > today) return { status: 400, body: { code: "P0001", message: "settlement_date_in_future" } };
  listing.settled_on = p.p_settled_on;
  return { status: 200, body: listing };
}

function fakeSession() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = 4102444800; // 2100-01-01
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: AGENT_ID, role: "authenticated", exp })}.sig`,
    refresh_token: "test-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id: AGENT_ID, aud: "authenticated", role: "authenticated", phone: "64210000001" },
  };
}

export async function mockSupabase(context: BrowserContext, db: MockDb, opts: { signedIn?: boolean } = {}): Promise<MockSupabase> {
  const state: MockSupabase = { db, failPatch: null };
  let seq = 0;

  if (opts.signedIn) {
    // supabase-js storage key is sb-<first host label>-auth-token.
    await context.addInitScript((session) => {
      try {
        localStorage.setItem("sb-127-auth-token", JSON.stringify(session));
      } catch {}
      // Make the web share sheet fall back to copying, so tests don't hang on it.
      try {
        Object.defineProperty(navigator, "share", { value: undefined });
      } catch {}
    }, fakeSession());
  }

  await context.route(`${SUPABASE_URL}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" };
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });

    if (method === "OPTIONS") {
      return route.fulfill({ status: 200, headers: { ...cors, "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    }
    const path = url.pathname;
    if (path.startsWith("/auth/v1/user")) return json(200, fakeSession().user);
    if (path.startsWith("/auth/v1/")) return json(200, {});
    if (path === "/rest/v1/rpc/vendor_open") {
      const r = vendorOpen(db, JSON.parse(req.postData() ?? "{}").p_token);
      return json(r.status, r.body);
    }
    if (path === "/rest/v1/rpc/agent_mark_settled") {
      const r = markSettled(db, JSON.parse(req.postData() ?? "{}"));
      return json(r.status, r.body);
    }
    if (path.startsWith("/rest/v1/rpc/")) return json(200, null);

    const table = path.replace("/rest/v1/", "");
    const rows = (db[table] ??= []);
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");

    if (method === "GET" || method === "HEAD") {
      const out = applyFilters(rows, url.searchParams);
      const range = { "content-range": `0-${Math.max(out.length - 1, 0)}/${out.length}` };
      if (method === "HEAD") return route.fulfill({ status: 200, headers: { ...cors, ...range } });
      return route.fulfill({ status: 200, contentType: "application/json", headers: { ...cors, ...range }, body: JSON.stringify(single ? out[0] ?? null : out) });
    }
    if (method === "PATCH") {
      const fail = state.failPatch?.table === table ? state.failPatch.mode : null;
      if (fail === "offline") return route.abort("internetdisconnected");
      const patch = JSON.parse(req.postData() ?? "{}");
      const hit = fail === "zero-rows" ? [] : applyFilters(rows, url.searchParams);
      hit.forEach((r) => Object.assign(r, patch));
      return json(200, single ? hit[0] ?? null : hit);
    }
    if (method === "POST") {
      const body = JSON.parse(req.postData() ?? "{}");
      seq += 1;
      const row: Row = { id: `${table}-${seq}`, created_at: new Date(Date.now() + seq).toISOString(), ...body };
      if (table === "vendor_links") {
        row.token ??= `newtoken${seq}`;
        row.expires_at ??= new Date(Date.now() + 14 * 864e5).toISOString();
        row.revoked_at ??= null;
      }
      rows.push(row);
      return json(201, single ? row : [row]);
    }
    return json(200, []);
  });

  return state;
}
