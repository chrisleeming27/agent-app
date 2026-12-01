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
const agent = { id: "22222222-2222-2222-2222-222222222222", display_name: "Test Agent", license_number: "10012345", agency_name: "Example Realty", phone: "+64210000001" };

// CHR-54: the agent's recommended providers. Stateful, so the agent app can
// add/edit/delete them here and the fact sheet (/f/qr-test) shows the result.
// /f/no-providers: agent has none; /f/providers-off: section switched off.
const providers = [
  { id: "p-1", agent_id: agent.id, kind: "inspector", name: "Harbour Building Inspections", details: "NZIBI member · Wellington", phone: "04 555 0101", website: "https://example.com/harbour", referral_benefit: true, benefit_details: "$100 referral fee", created_at: "2026-11-30T00:00:01Z" },
  { id: "p-2", agent_id: agent.id, kind: "inspector", name: "Northgate House Checks", details: "Pre-purchase and moisture testing", phone: null, website: "https://example.com/northgate", referral_benefit: false, benefit_details: null, created_at: "2026-11-30T00:00:02Z" },
  { id: "p-3", agent_id: agent.id, kind: "lawyer", name: "Kōwhai Property Law", details: "Conveyancing", phone: "+64 4 555 0102", website: null, referral_benefit: false, benefit_details: null, created_at: "2026-11-30T00:00:03Z" },
];
listing.show_buyer_providers = true;
let seq = 10;
const publicProvider = ({ kind, name, details, phone, website, referral_benefit, benefit_details }) =>
  ({ kind, name, details, phone, website, referral_benefit, benefit_details: referral_benefit ? benefit_details : null });

const rpc = {
  vendor_open: () => ({ ...listing, status: "sent_to_vendor", agent_name: agent.display_name, agency_name: agent.agency_name, answers: [] }),
  vendor_save: () => null,
  vendor_documents: () => [],
  vendor_submit: () => null,
  public_fact_sheet: (b) => b.p_qr_token === "missing" ? null : ({
    ...listing, linz_title_ref: "WN12A/345", last_confirmed_at: now,
    hazard_note: b.p_qr_token === "hazard" ? "The house has monolithic plaster cladding and was built in 1998, a period when some homes of this type had weathertightness problems. A building report is strongly recommended." : null,
    agent_name: agent.display_name, agent_licence: agent.license_number, agency_name: agent.agency_name, facts,
  }),
  public_fact_sheet_providers: (b) => {
    if (b.p_qr_token === "missing") return null;
    if (b.p_qr_token === "providers-off") return { show: false, providers: [] };
    if (b.p_qr_token === "no-providers") return { show: true, providers: [] };
    const show = listing.show_buyer_providers !== false;
    const order = { inspector: 0, lawyer: 1 };
    return { show, providers: show ? [...providers].sort((a, c) => order[a.kind] - order[c.kind] || (a.created_at < c.created_at ? -1 : 1)).map(publicProvider) : [] };
  },
  agent_set_buyer_providers: (b) => { listing.show_buyer_providers = !!b.p_show; return listing.show_buyer_providers; },
  // /f/branded (wide logo) and /f/branded-square (square logo) show agency branding (CHR-32).
  public_fact_sheet_branding: (b) => b.p_qr_token?.startsWith("branded")
    ? { logo_path: `${AGENCY}/${b.p_qr_token === "branded-square" ? "square" : "wide"}.svg`, color: "#2f4a3c" }
    : null,
};
const AGENCY = "33333333-3333-3333-3333-333333333333";
// Placeholder agency logos, served as public Storage objects.
const logos = {
  "wide.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80"><rect width="320" height="80" fill="#1f3b5c"/><text x="160" y="50" font-family="sans-serif" font-size="30" fill="#fff" text-anchor="middle">Example Realty</text></svg>',
  "square.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#ffe14d"/><text x="60" y="95" font-family="sans-serif" font-size="18" font-weight="bold" fill="#222" text-anchor="middle">Example</text></svg>',
};
const tables = { agent_providers: providers, listings: [listing], facts, fact_amendments: [], vendor_links: [{ token: "vendor-test", expires_at: "2099-01-01T00:00:00Z", revoked_at: null }], agents: [agent] };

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
      return send(200, fn(body ? JSON.parse(body) : {}));
    }
    const t = url.pathname.match(/^\/rest\/v1\/(\w+)/);
    if (t) {
      const rows = tables[t[1]] ?? [];
      const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
      if (t[1] === "agent_providers" && req.method !== "GET" && req.method !== "HEAD") {
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const data = body ? JSON.parse(body) : {};
        if (req.method === "POST") {
          const row = { id: `p-${++seq}`, agent_id: agent.id, created_at: new Date().toISOString(), ...data };
          providers.push(row);
          return send(201, single ? row : [row]);
        }
        const i = providers.findIndex((p) => p.id === id);
        if (req.method === "DELETE") { if (i >= 0) providers.splice(i, 1); return send(204); }
        if (i >= 0) Object.assign(providers[i], data);
        return send(200, single ? providers[i] ?? null : i >= 0 ? [providers[i]] : []);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(201, rows.slice(0, 1)[0] ?? {});
      return send(200, single ? rows[0] ?? null : rows, { "content-range": `0-${rows.length - 1}/${rows.length}` });
    }
    const logo = url.pathname.match(/^\/storage\/v1\/object\/public\/agency-logos\/[0-9a-f-]{36}\/([\w.]+)$/);
    if (logo && logos[logo[1]]) { res.writeHead(200, { ...cors, "content-type": "image/svg+xml" }); return res.end(logos[logo[1]]); }
    if (url.pathname === "/auth/v1/user") return send(200, { id: agent.id, aud: "authenticated", role: "authenticated", phone: agent.phone });
    if (url.pathname.startsWith("/auth/v1/")) return send(200, {});
    send(404, { message: "not mocked" });
  });
}).listen(PORT, () => console.log(`mock supabase on :${PORT}`));
