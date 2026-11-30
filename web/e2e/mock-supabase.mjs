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
// CHR-52: LINZ records for the title-kind cases. Only the fields the app reads.
const linzRecord = (title, estate) => ({
  address: { address_id: 1, full_address: "51 Aro Street, Aro Valley, Wellington", address_line: "51 Aro Street", suburb: "Aro Valley", city: "Wellington", territorial_authority: "Wellington City", lat: -41.2948, lng: 174.7655 },
  location: { lat: -41.2948, lng: 174.7655 },
  titles: [{ title_no: "WN12A/345", status: "LIVE", issue_date: "1998-03-02", guarantee_status: "Guarantee", ...title }],
  estates: [{ title_no: "WN12A/345", share: "1/1", ...estate }],
  parcels: [], building: null, valuation: null, retrieved_at: now,
});
const LINZ = {
  freehold: linzRecord(
    { type: "Freehold", estate_description: "Fee Simple, 1/1, Lot 2 Deposited Plan 1234, 612 m2", shared_extent: false },
    { type: "Fee Simple", legal_description: "Lot 2 Deposited Plan 1234", area_m2: 612 }),
  unit: linzRecord(
    { type: "Unit Title", estate_description: "Stratum in Freehold, 1/1, Unit B and Accessory Unit 2 Deposited Plan 5678", shared_extent: true },
    { type: "Stratum in Freehold", legal_description: "Unit B Deposited Plan 5678", area_m2: null }),
};
// Vendor links: vendor-test (house, not matched to LINZ), vendor-freehold (house,
// freehold title), vendor-unit-house (unit title, set up as a house),
// vendor-freehold-townhouse (townhouse, freehold title), vendor-apartment
// (apartment, not matched).
const VENDOR = {
  "vendor-freehold-townhouse": { property_type: "townhouse", linz: LINZ.freehold },
  "vendor-freehold": { property_type: "house", linz: LINZ.freehold },
  "vendor-unit-house": { property_type: "house", linz: LINZ.unit },
  "vendor-apartment": { property_type: "apartment", linz: null },
};
// Fact sheets: qr-freehold, qr-unit-house, qr-freehold-townhouse and qr-apartment, as above.
const SHEET = {
  "qr-freehold-townhouse": { property_type: "townhouse", linz: LINZ.freehold },
  "qr-freehold": { property_type: "house", linz: LINZ.freehold },
  "qr-unit-house": { property_type: "house", linz: LINZ.unit },
  "qr-apartment": { property_type: "apartment", linz: null },
};
const titleOnly = (d) => d && { titles: d.titles, estates: d.estates.map(({ title_no, type }) => ({ title_no, type })) };
// A unit-title listing set up as a house, for the agent app's unit-title flag.
const unitHouse = { ...listing, id: "11111111-1111-1111-1111-111111111112", address_line: "Unit B, 7 Tory Street", suburb: "Te Aro", qr_token: "qr-unit-house", status: "draft", vendor_confirmed_at: null, linz_address_id: 1, lat: -41.2948, lng: 174.7655 };

const agent = { id: "22222222-2222-2222-2222-222222222222", display_name: "Test Agent", license_number: "10012345", agency_name: "Example Realty", phone: "+64210000001" };

const rpc = {
  vendor_open: (b) => ({
    ...listing, status: "sent_to_vendor", agent_name: agent.display_name, agency_name: agent.agency_name, answers: [],
    property_type: VENDOR[b.p_token]?.property_type ?? listing.property_type,
    linz_title: titleOnly(VENDOR[b.p_token]?.linz ?? null),
  }),
  vendor_save: () => null,
  vendor_documents: () => [],
  vendor_submit: () => null,
  public_fact_sheet: (b) => b.p_qr_token === "missing" ? null : ({
    ...listing, linz_title_ref: "WN12A/345", last_confirmed_at: now,
    hazard_note: b.p_qr_token === "hazard" ? "The house has monolithic plaster cladding and was built in 1998, a period when some homes of this type had weathertightness problems. A building report is strongly recommended." : null,
    agent_name: agent.display_name, agent_licence: agent.license_number, agency_name: agent.agency_name, facts,
    ...(SHEET[b.p_qr_token] && {
      property_type: SHEET[b.p_qr_token].property_type,
      linz: SHEET[b.p_qr_token].linz && { data: SHEET[b.p_qr_token].linz, fetched_at: now },
    }),
  }),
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
const tables = { listings: [listing, unitHouse], listing_linz: [{ listing_id: unitHouse.id, data: LINZ.unit, fetched_at: now }], facts, fact_amendments: [], vendor_links: [{ token: "vendor-test", expires_at: "2099-01-01T00:00:00Z", revoked_at: null }], agents: [agent] };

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
      // eq filters, applied only to columns a row has (the fake facts have no listing_id).
      const rows = (tables[t[1]] ?? []).filter((r) =>
        [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || !(k in r) || String(r[k]) === v.slice(3)));
      if (req.method !== "GET" && req.method !== "HEAD") return send(201, rows.slice(0, 1)[0] ?? {});
      const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
      return send(200, single ? rows[0] ?? null : rows, { "content-range": `0-${rows.length - 1}/${rows.length}` });
    }
    const logo = url.pathname.match(/^\/storage\/v1\/object\/public\/agency-logos\/[0-9a-f-]{36}\/([\w.]+)$/);
    if (logo && logos[logo[1]]) { res.writeHead(200, { ...cors, "content-type": "image/svg+xml" }); return res.end(logos[logo[1]]); }
    if (url.pathname === "/auth/v1/user") return send(200, { id: agent.id, aud: "authenticated", role: "authenticated", phone: agent.phone });
    if (url.pathname.startsWith("/auth/v1/")) return send(200, {});
    send(404, { message: "not mocked" });
  });
}).listen(PORT, () => console.log(`mock supabase on :${PORT}`));
