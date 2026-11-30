// Tiny stand-in for the Supabase REST/auth API, so the accessibility checks
// run against fake data and never touch the real project.
// Started by playwright.config.ts; or run: node e2e/mock-supabase.mjs (listens on :54321)
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 54321);
const now = new Date().toISOString();
const facts = [
  { field_key: "year_built", value: "1998", not_sure: false, source: "vendor", confirmed_by_agent: true },
  { field_key: "cladding", value: "Monolithic plaster", not_sure: false, source: "vendor", confirmed_by_agent: false },
  { field_key: "roof_material", value: "Long-run metal (e.g. Colorsteel)", not_sure: false, source: "vendor" },
  { field_key: "framing", value: null, not_sure: true, not_sure_confirmed: true, source: "vendor" },
  { field_key: "leaks_known", value: "Yes", not_sure: false, source: "vendor" },
  { field_key: "leaks_details", value: "Small leak by the deck door in 2019, resealed by a builder.", not_sure: false, source: "vendor" },
];
const listing = {
  id: "11111111-1111-1111-1111-111111111111", address_line: "51 Aro Street", suburb: "Aro Valley", city: "Wellington",
  property_type: "house", status: "vendor_submitted", vendor_name: "Sam Example", vendor_phone: "+64210000000",
  vendor_confirmed_at: now, qr_token: "qr-test", signed_off_at: null,
  hazard_note: null, has_pending_review: false, created_at: now,
};
// CHR-36: two signed-off listings for the agent's view counts. "12 Tui Lane"
// has views seeded from 10 days ago (so total and last-7-days differ);
// "8 Kea Road" has none ("No views yet").
const published = (id, address_line, qr_token) => ({
  ...listing, id, address_line, suburb: "Thorndon", qr_token, status: "published",
  signed_off_at: now, last_confirmed_at: now, published_at: now,
});
const listings = [
  listing,
  published("33333333-3333-3333-3333-333333333333", "12 Tui Lane", "qr-views"),
  published("44444444-4444-4444-4444-444444444444", "8 Kea Road", "qr-quiet"),
];
const tenDaysAgo = Date.now() - 10 * 864e5;
// Every token except "missing" is a live fact sheet in this mock; events are kept per token.
const events = [
  ...[1, 2, 3].map((i) => ({ token: "qr-views", kind: "view", visitor_key: null, at: tenDaysAgo + i })),
  { token: "qr-views", kind: "pdf", visitor_key: null, at: tenDaysAgo + 9 },
];
const jwtSub = (auth) => {
  try { return JSON.parse(Buffer.from((auth ?? "").replace(/^Bearer\s+/i, "").split(".")[1], "base64url").toString()).sub; } catch { return undefined; }
};
const agent = { id: "22222222-2222-2222-2222-222222222222", display_name: "Test Agent", license_number: "10012345", agency_name: "Example Realty", phone: "+64210000001" };

const rpc = {
  // Mirrors supabase/migrations/20261130090000_fact_sheet_views.sql.
  record_fact_sheet_event: (b, req) => {
    if (!["view", "pdf"].includes(b.p_kind)) return { __status: 400, code: "P0001", message: "bad_kind" };
    if (b.p_qr_token === "missing") return false;
    const owner = agent.id; // one agent owns every listing in this mock
    if (jwtSub(req.headers.authorization) === owner) return false;
    const cutoff = Date.now() - 30 * 60 * 1000;
    if (b.p_visitor_key && events.some((e) => e.token === b.p_qr_token && e.kind === b.p_kind && e.visitor_key === b.p_visitor_key && e.at > cutoff)) return false;
    events.push({ token: b.p_qr_token, kind: b.p_kind, visitor_key: b.p_visitor_key ?? null, at: Date.now() });
    return true;
  },
  agent_fact_sheet_stats: (b) => {
    const l = listings.find((x) => x.id === b.p_listing_id);
    if (!l) return { __status: 400, code: "P0001", message: "not_your_listing" };
    const mine = events.filter((e) => e.token === l.qr_token);
    const weekAgo = Date.now() - 7 * 864e5;
    return {
      views: mine.filter((e) => e.kind === "view").length,
      pdf_downloads: mine.filter((e) => e.kind === "pdf").length,
      views_7d: mine.filter((e) => e.kind === "view" && e.at > weekAgo).length,
    };
  },
  vendor_open: () => ({ ...listing, status: "sent_to_vendor", agent_name: agent.display_name, agency_name: agent.agency_name, answers: [] }),
  vendor_save: () => null,
  vendor_documents: () => [],
  vendor_submit: () => null,
  public_fact_sheet: (b) => b.p_qr_token === "missing" ? null : ({
    ...listing, linz_title_ref: "WN12A/345", last_confirmed_at: now,
    hazard_note: b.p_qr_token === "hazard" ? "The house has monolithic plaster cladding and was built in 1998, a period when some homes of this type had weathertightness problems. A building report is strongly recommended." : null,
    agent_name: agent.display_name, agent_licence: agent.license_number, agency_name: agent.agency_name, facts,
  }),
};
const tables = { listings, facts, fact_amendments: [], vendor_links: [{ token: "vendor-test", expires_at: "2099-01-01T00:00:00Z", revoked_at: null }], agents: [agent] };

http.createServer((req, res) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://x");
    const send = (status, data, extra = {}) => { res.writeHead(status, { ...cors, "content-type": "application/json", ...extra }); res.end(data === undefined ? "" : JSON.stringify(data)); };
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)/);
    if (m) {
      const fn = rpc[m[1]];
      if (!fn) return send(200, null); // writes from the agent app: pretend success
      const out = fn(body ? JSON.parse(body) : {}, req);
      if (out && typeof out === "object" && out.__status) { const { __status, ...err } = out; return send(__status, err); }
      return send(200, out);
    }
    // Test-only: the raw events recorded for one token, so e2e tests can check counts.
    if (url.pathname === "/__test/fact-sheet-events") {
      return send(200, events.filter((e) => e.token === url.searchParams.get("token")).map(({ kind, visitor_key }) => ({ kind, visitor_key })));
    }
    const t = url.pathname.match(/^\/rest\/v1\/(\w+)/);
    if (t) {
      let rows = tables[t[1]] ?? [];
      // Apply eq filters on columns the mock rows actually have (e.g. listings?id=eq.…).
      for (const [k, v] of url.searchParams) {
        if (v.startsWith("eq.") && rows.some((r) => k in r)) rows = rows.filter((r) => String(r[k]) === v.slice(3));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(201, rows.slice(0, 1)[0] ?? {});
      const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
      return send(200, single ? rows[0] ?? null : rows, { "content-range": `0-${rows.length - 1}/${rows.length}` });
    }
    if (url.pathname === "/auth/v1/user") return send(200, { id: agent.id, aud: "authenticated", role: "authenticated", phone: agent.phone });
    if (url.pathname.startsWith("/auth/v1/")) return send(200, {});
    send(404, { message: "not mocked" });
  });
}).listen(PORT, () => console.log(`mock supabase on :${PORT}`));
