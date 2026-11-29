// Neighbourhood lookup for one listing. Called by the agent app with the
// agent's own session; saves through agent_save_neighbourhood, which checks
// the listing is theirs. No API keys: every source here is open.
//
//   POST { listing_id, query? }   query overrides the address to look up
//
// Sources (each group records its own source and checked date, because every
// fact on the sheet shows where it came from):
//   location  OpenStreetMap Nominatim, Photon as backup (LINZ NZ Addresses needs a key; later)
//   NOTE: OpenStreetMap's public services refuse Supabase's servers, so the app
//   finds the location and nearby places on the agent's device and sends them
//   in the body ({ location, places }). The lookups here are a fallback.
//   schools   Ministry of Education enrolment zones, via Eagle Technology
//   transport Metlink GTFS stops and routes, Greater Wellington Regional Council
//   places    OpenStreetMap contributors, via Overpass

import { createClient } from "npm:@supabase/supabase-js@2";

const UA = "KnowMyHome/0.1 (https://agent-app-sandy.vercel.app)";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ZONES =
  "https://services.arcgis.com/XTtANUDT8Va4DLwI/ArcGIS/rest/services/NZ_School_Zone_boundaries/FeatureServer/0/query";
const METLINK = "https://services2.arcgis.com/RS7BXJAO6ksvblJm/arcgis/rest/services/Metlink_GTFS/FeatureServer";

type Group<T> = {
  status: "ok" | "error";
  items: T[];
  source: string;
  source_url: string;
  checked_at: string;
  note?: string;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function getJson(url: string, init?: RequestInit, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { "User-Agent": UA, ...(init?.headers ?? {}) } });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
    const j = await r.json();
    if (j?.error) throw new Error(j.error.message ?? "service error");
    return j;
  } finally {
    clearTimeout(t);
  }
}

// Straight-line metres. Shown as "about 350 m", never as a walking time.
function metres(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000, rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

const point = (lat: number, lng: number) =>
  `geometry=${lng},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects`;

type Loc = { lat: number; lng: number; label: string; precise: boolean; source: string };

async function nominatim(q: string): Promise<Loc | null> {
  const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nz&limit=1&addressdetails=0&q=${encodeURIComponent(q)}`;
  const r = await getJson(u, undefined, 10000);
  if (!Array.isArray(r) || r.length === 0) return null;
  return { lat: Number(r[0].lat), lng: Number(r[0].lon), label: String(r[0].display_name), precise: r[0].type === "house" || Number(r[0].place_rank) >= 30, source: "OpenStreetMap Nominatim" };
}

// Photon (komoot) searches the same OpenStreetMap data. Used when Nominatim
// refuses requests from Supabase's servers, which it sometimes does.
async function photon(q: string): Promise<Loc | null> {
  const r = await getJson(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(q)}`, undefined, 10000);
  const f = ((r.features ?? []) as { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[])
    .find((x) => x.properties.countrycode === "NZ");
  if (!f) return null;
  const p = f.properties;
  const street = [p.housenumber, p.street ?? p.name].filter(Boolean).join(" ");
  const label = [street, p.district ?? p.locality, p.city, p.postcode].filter(Boolean).join(", ");
  return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label, precise: !!p.housenumber, source: "OpenStreetMap (Photon)" };
}

async function geocode(q: string): Promise<Loc | null> {
  try {
    return await nominatim(q);
  } catch (e) {
    console.error("nominatim failed, trying photon:", String(e));
    return await photon(q);
  }
}

const ORDER = ["Contributing", "Full Primary", "Intermediate", "Composite", "Secondary"];
const rank = (t: string) => (ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);

async function schools(lat: number, lng: number, now: string): Promise<Group<{ name: string; type: string; school_id: number }>> {
  const base = {
    source: "Ministry of Education enrolment zones (via Eagle Technology)",
    source_url: "https://www.educationcounts.govt.nz/find-school",
    checked_at: now,
  };
  try {
    const r = await getJson(`${ZONES}?${point(lat, lng)}&outFields=School_ID,School_name,Institution_type&returnGeometry=false&f=json`);
    const items = (r.features ?? [])
      .map((f: { attributes: Record<string, unknown> }) => ({
        name: String(f.attributes.School_name),
        type: String(f.attributes.Institution_type ?? ""),
        school_id: Number(f.attributes.School_ID),
      }))
      .sort((a: { type: string; name: string }, b: { type: string; name: string }) =>
        rank(a.type) - rank(b.type) || a.name.localeCompare(b.name));
    return { status: "ok", items, ...base };
  } catch (e) {
    return { status: "error", items: [], note: String(e), ...base };
  }
}

type Route = { number: string; name: string; kind: "bus" | "school" | "rail" | "ferry" | "other" };
const routeKind = (t: string): Route["kind"] =>
  /school/i.test(t) ? "school" : /bus/i.test(t) ? "bus" : /rail|train/i.test(t) ? "rail" : /ferry/i.test(t) ? "ferry" : "other";

async function transport(lat: number, lng: number, now: string): Promise<Group<{ name: string; code: string; distance_m: number; routes: Route[] }>> {
  const base = { source: "Metlink (Greater Wellington Regional Council)", source_url: "https://www.metlink.org.nz/", checked_at: now };
  try {
    const r = await getJson(
      `${METLINK}/4/query?${point(lat, lng)}&distance=600&units=esriSRUnit_Meter&outFields=stop_code,stop_name,stop_lat,stop_lon,location_type&returnGeometry=false&f=json`,
    );
    const stops = (r.features ?? [])
      .map((f: { attributes: Record<string, unknown> }) => f.attributes)
      .filter((a: Record<string, unknown>) => String(a.location_type ?? "0") === "0")
      .map((a: Record<string, unknown>) => ({
        name: String(a.stop_name),
        code: String(a.stop_code),
        lat: Number(a.stop_lat),
        lng: Number(a.stop_lon),
        distance_m: metres(lat, lng, Number(a.stop_lat), Number(a.stop_lon)),
      }))
      .sort((a: { distance_m: number }, b: { distance_m: number }) => a.distance_m - b.distance_m)
      .slice(0, 3);
    const items = await Promise.all(
      stops.map(async (s: { name: string; code: string; lat: number; lng: number; distance_m: number }) => {
        let routes: Route[] = [];
        try {
          // Routes whose line passes within 20 m of the stop.
          const rr = await getJson(
            `${METLINK}/2/query?${point(s.lat, s.lng)}&distance=20&units=esriSRUnit_Meter&outFields=route_short_name,route_long_name,route_type_text&returnDistinctValues=true&returnGeometry=false&f=json`,
          );
          const byNumber = new Map<string, Route>();
          for (const f of (rr.features ?? []) as { attributes: Record<string, unknown> }[]) {
            const n = String(f.attributes.route_short_name ?? "").trim();
            if (n && !byNumber.has(n)) {
              byNumber.set(n, { number: n, name: String(f.attributes.route_long_name ?? ""), kind: routeKind(String(f.attributes.route_type_text ?? "")) });
            }
          }
          routes = [...byNumber.values()].sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }));
        } catch { /* stop still listed without routes */ }
        return { name: s.name, code: s.code, distance_m: s.distance_m, routes };
      }),
    );
    return { status: "ok", items, ...base, note: items.length ? undefined : "No Metlink stops within 600 m. Metlink covers the Wellington region only." };
  } catch (e) {
    return { status: "error", items: [], note: String(e), ...base };
  }
}

// What buyers ask about at open homes. Up to `max` nearest of each, within `r` metres.
const KINDS: { kind: string; filter: string; r: number; max: number }[] = [
  { kind: "Supermarket", filter: '[shop=supermarket]', r: 2000, max: 2 },
  { kind: "Dairy or convenience store", filter: '[shop=convenience]', r: 1000, max: 1 },
  { kind: "Pharmacy", filter: '[amenity=pharmacy]', r: 2000, max: 1 },
  { kind: "Medical centre", filter: '[amenity~"^(doctors|clinic)$"]', r: 2000, max: 1 },
  { kind: "Library", filter: '[amenity=library]', r: 2000, max: 1 },
  { kind: "Early childhood centre", filter: '[amenity~"^(kindergarten|childcare)$"]', r: 1500, max: 2 },
  { kind: "Park or reserve", filter: '[leisure~"^(park|nature_reserve)$"][name]', r: 1000, max: 2 },
  { kind: "Playground", filter: '[leisure=playground]', r: 1000, max: 1 },
  { kind: "Swimming pool or sports centre", filter: '[leisure~"^(swimming_pool|sports_centre)$"][name][access!=private]', r: 2000, max: 1 },
];

async function places(lat: number, lng: number, now: string): Promise<Group<{ name: string; kind: string; distance_m: number }>> {
  const base = { source: "OpenStreetMap contributors", source_url: "https://www.openstreetmap.org/copyright", checked_at: now };
  const q = `[out:json][timeout:45];(${KINDS.map((k) => `nw${k.filter}(around:${k.r},${lat},${lng});`).join("")});out center tags;`;
  const ask = (host: string, ms: number) =>
    getJson(`${host}/api/interpreter`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "data=" + encodeURIComponent(q),
    }, ms);
  try {
    // The public Overpass servers are busy at times: try the main one, then a mirror.
    const r = await ask("https://overpass-api.de", 50000).catch(() => ask("https://overpass.kumi.systems", 50000));
    const els = (r.elements ?? []) as { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } }[];
    const items: { name: string; kind: string; distance_m: number }[] = [];
    for (const k of KINDS) {
      const match = (t: Record<string, string>) => {
        // re-apply the filter client side so each element lands in one kind
        if (k.kind === "Supermarket") return t.shop === "supermarket";
        if (k.kind.startsWith("Dairy")) return t.shop === "convenience";
        if (k.kind === "Pharmacy") return t.amenity === "pharmacy";
        if (k.kind === "Medical centre") return t.amenity === "doctors" || t.amenity === "clinic";
        if (k.kind === "Library") return t.amenity === "library";
        if (k.kind.startsWith("Early")) return t.amenity === "kindergarten" || t.amenity === "childcare";
        if (k.kind.startsWith("Park")) return (t.leisure === "park" || t.leisure === "nature_reserve") && !!t.name;
        if (k.kind === "Playground") return t.leisure === "playground";
        return (t.leisure === "swimming_pool" || t.leisure === "sports_centre") && !!t.name && t.access !== "private";
      };
      const seen = new Set<string>();
      els
        .filter((e) => e.tags && match(e.tags))
        .map((e) => {
          const p = e.center ?? { lat: e.lat!, lon: e.lon! };
          return { name: e.tags!.name ?? (k.kind === "Playground" ? "Playground" : ""), kind: k.kind, distance_m: metres(lat, lng, p.lat, p.lon) };
        })
        .filter((x) => x.name && x.distance_m <= k.r)
        .sort((a, b) => a.distance_m - b.distance_m)
        .filter((x) => (seen.has(x.name) ? false : (seen.add(x.name), true)))
        .slice(0, k.max)
        .forEach((x) => items.push(x));
    }
    return { status: "ok", items, ...base };
  } catch (e) {
    return { status: "error", items: [], note: `OpenStreetMap didn't answer (${String(e)}). Look up again in a few minutes.`, ...base };
  }
}

// Results sent by the app: keep only well-formed values inside New Zealand.
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
function cleanLocation(v: unknown): Loc | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const lat = Number(o.lat), lng = Number(o.lng);
  if (!(lat > -53 && lat < -29 && lng > 165 && lng < 179.9)) return null;
  const source = ["OpenStreetMap Nominatim", "OpenStreetMap (Photon)"].includes(String(o.source)) ? String(o.source) : "OpenStreetMap";
  return { lat, lng, label: str(o.label, 300) || "Unnamed location", precise: o.precise === true, source };
}
function cleanPlaces(v: unknown): Group<{ name: string; kind: string; distance_m: number }> | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.items)) return null;
  const items = (o.items as Record<string, unknown>[])
    .slice(0, 40)
    .map((i) => ({ name: str(i?.name, 120), kind: str(i?.kind, 60), distance_m: Math.round(Number(i?.distance_m)) }))
    .filter((i) => i.name && i.kind && i.distance_m >= 0 && i.distance_m <= 5000);
  const checked = new Date(String(o.checked_at));
  return {
    status: o.status === "error" ? "error" : "ok",
    items: o.status === "error" ? [] : items,
    note: o.status === "error" ? str(o.note, 300) || undefined : undefined,
    source: "OpenStreetMap contributors",
    source_url: "https://www.openstreetmap.org/copyright",
    checked_at: isNaN(checked.getTime()) ? new Date().toISOString() : checked.toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!, {
    global: { headers: { Authorization: auth } },
  });

  let body: { listing_id?: string; query?: string; location?: unknown; places?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (!body.listing_id) return json({ error: "listing_id_required" }, 400);

  // RLS returns the listing only to its own agent.
  const { data: listing, error: le } = await supabase
    .from("listings")
    .select("id, address_line, suburb, city")
    .eq("id", body.listing_id)
    .maybeSingle();
  if (le || !listing) return json({ error: "not_your_listing" }, 404);

  const query = (body.query ?? "").trim() ||
    [listing.address_line, listing.suburb, listing.city, "New Zealand"].filter(Boolean).join(", ");

  // The app normally sends the location and nearby places it looked up itself
  // (OpenStreetMap refuses requests from Supabase's servers). Fall back to
  // looking up here if it didn't.
  let loc = cleanLocation(body.location);
  if (!loc) {
    try {
      loc = await geocode(query);
    } catch (e) {
      console.error("geocode failed:", String(e));
      return json({ error: "geocode_failed", detail: String(e) }, 502);
    }
  }
  if (!loc) return json({ error: "address_not_found", query }, 404);

  const now = new Date().toISOString();
  const sent = cleanPlaces(body.places);
  const [s, t, p] = await Promise.all([
    schools(loc.lat, loc.lng, now),
    transport(loc.lat, loc.lng, now),
    sent ? Promise.resolve(sent) : places(loc.lat, loc.lng, now),
  ]);
  const data = {
    location: {
      matched: loc.label,
      precise: loc.precise,
      source: loc.source,
      source_url: "https://www.openstreetmap.org/copyright",
    },
    schools: s,
    transport: t,
    places: p,
  };

  const { data: saved, error: se } = await supabase.rpc("agent_save_neighbourhood", {
    p_listing_id: listing.id,
    p_lat: loc.lat,
    p_lng: loc.lng,
    p_matched_address: loc.label,
    p_query: query,
    p_data: data,
  });
  if (se) return json({ error: "save_failed", detail: se.message }, 500);
  return json(saved);
});
