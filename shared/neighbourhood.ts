// Neighbourhood data, as saved by supabase/functions/neighbourhood. Shared by
// the agent app (review screen) and the public fact sheet.
//
// Source of truth: this file. `npm run sync-shared` (repo root) copies it to
// app/src/shared/ and web/lib/shared/; don't edit those copies.
//
// Rules (spec: Neighbourhood section):
// - every item names its source, and the date it was checked
// - distances are straight-line, never shown as walking times
// - school zones carry a "confirm with the school" line, and a stale warning
//   once the check is more than six months old
// - nothing prints until the agent has checked the matched location

export type Group<T> = {
  status: "ok" | "error";
  items: T[];
  source: string;
  source_url: string;
  checked_at: string;
  note?: string;
};

export type ZonedSchool = { name: string; type: string; school_id: number };
export type Route = { number: string; name: string; kind: "bus" | "school" | "rail" | "ferry" | "other" };
export type Stop = { name: string; code: string; distance_m: number; routes: Route[] | string[] };
export type Place = { name: string; kind: string; distance_m: number };

export type NeighbourhoodData = {
  location?: { matched: string; precise: boolean; source: string; source_url: string };
  schools?: Group<ZonedSchool>;
  transport?: Group<Stop>;
  places?: Group<Place>;
};

export type Neighbourhood = {
  data: NeighbourhoodData;
  fetched_at: string;
  checked_at: string | null;
  matched_address?: string | null;
  query?: string | null;
};

export const STALE_DAYS = 183;

export function isStale(iso: string | null | undefined, now = new Date()): boolean {
  if (!iso) return false;
  return now.getTime() - new Date(iso).getTime() > STALE_DAYS * 24 * 3600 * 1000;
}

export function distance(m: number): string {
  if (m < 1000) return `${Math.max(50, Math.round(m / 50) * 50)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function nzDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" });
}

// Ministry of Education institution types, worded for buyers.
const SCHOOL_TYPE: Record<string, string> = {
  Contributing: "Primary (years 1–6)",
  "Full Primary": "Primary (years 1–8)",
  Intermediate: "Intermediate (years 7–8)",
  Composite: "Composite (years 1–13)",
  Secondary: "Secondary",
};
export const schoolType = (t: string) => SCHOOL_TYPE[t] ?? t;

// Older saves stored route numbers as plain strings.
export function routesOf(s: Stop): Route[] {
  return (s.routes as (Route | string)[]).map((r) =>
    typeof r === "string" ? { number: r, name: "", kind: "bus" as const } : r
  );
}

export function routeLine(s: Stop): string {
  const rs = routesOf(s);
  const pub = rs.filter((r) => r.kind !== "school").map((r) => r.number);
  const school = rs.filter((r) => r.kind === "school").map((r) => r.number);
  const parts: string[] = [];
  if (pub.length) parts.push(`${pub.length === 1 ? "Route" : "Routes"} ${pub.join(", ")}`);
  if (school.length) parts.push(`school ${school.length === 1 ? "bus" : "buses"} ${school.join(", ")}`);
  return parts.join("; ");
}

// Short source names for the tag beside each row.
export function shortSource(group: "schools" | "transport" | "places"): string {
  return group === "schools" ? "Ministry of Education" : group === "transport" ? "Metlink" : "OpenStreetMap";
}

export function hasAny(n: NeighbourhoodData | undefined): boolean {
  return !!n && [n.schools, n.transport, n.places].some((g) => g && g.items.length > 0);
}

// ---------------------------------------------------------------------------
// Lookups that run on the agent's device. OpenStreetMap's public services
// (Nominatim, Photon, Overpass) refuse or time out for requests from
// Supabase's servers, so the app does these two steps itself and sends the
// results to the `neighbourhood` function, which adds school zones and
// Metlink and saves. Same sources, same labels on the sheet.

export type Located = { lat: number; lng: number; label: string; precise: boolean; source: string };

async function getJson(url: string, init: RequestInit = {}, ms = 15000): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

export async function findAddress(q: string): Promise<Located | null> {
  try {
    const r = await getJson(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nz&limit=1&q=${encodeURIComponent(q)}`
    );
    if (!Array.isArray(r) || r.length === 0) return null;
    return {
      lat: Number(r[0].lat),
      lng: Number(r[0].lon),
      label: String(r[0].display_name),
      precise: r[0].type === "house" || Number(r[0].place_rank) >= 30,
      source: "OpenStreetMap Nominatim",
    };
  } catch {
    // Same OpenStreetMap data, different search service.
    const r = await getJson(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(q)}`);
    const f = (r.features ?? []).find((x: any) => x.properties?.countrycode === "NZ");
    if (!f) return null;
    const p = f.properties;
    const street = [p.housenumber, p.street ?? p.name].filter(Boolean).join(" ");
    return {
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      label: [street, p.district ?? p.locality, p.city, p.postcode].filter(Boolean).join(", "),
      precise: !!p.housenumber,
      source: "OpenStreetMap (Photon)",
    };
  }
}

function metres(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000, rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

// What buyers ask about at open homes: up to `max` nearest of each, within `r` metres.
const KINDS: { kind: string; filter: string; r: number; max: number; match: (t: Record<string, string>) => boolean }[] = [
  { kind: "Supermarket", filter: "[shop=supermarket]", r: 2000, max: 2, match: (t) => t.shop === "supermarket" },
  { kind: "Dairy or convenience store", filter: "[shop=convenience]", r: 1000, max: 1, match: (t) => t.shop === "convenience" },
  { kind: "Pharmacy", filter: "[amenity=pharmacy]", r: 2000, max: 1, match: (t) => t.amenity === "pharmacy" },
  { kind: "Medical centre", filter: '[amenity~"^(doctors|clinic)$"]', r: 2000, max: 1, match: (t) => t.amenity === "doctors" || t.amenity === "clinic" },
  { kind: "Library", filter: "[amenity=library]", r: 2000, max: 1, match: (t) => t.amenity === "library" },
  { kind: "Early childhood centre", filter: '[amenity~"^(kindergarten|childcare)$"]', r: 1500, max: 2, match: (t) => t.amenity === "kindergarten" || t.amenity === "childcare" },
  { kind: "Park or reserve", filter: '[leisure~"^(park|nature_reserve)$"][name]', r: 1000, max: 2, match: (t) => (t.leisure === "park" || t.leisure === "nature_reserve") && !!t.name },
  { kind: "Playground", filter: "[leisure=playground]", r: 1000, max: 1, match: (t) => t.leisure === "playground" },
  { kind: "Swimming pool or sports centre", filter: '[leisure~"^(swimming_pool|sports_centre)$"][name][access!=private]', r: 2000, max: 1, match: (t) => (t.leisure === "swimming_pool" || t.leisure === "sports_centre") && !!t.name && t.access !== "private" },
];

export async function findPlaces(lat: number, lng: number): Promise<Group<Place>> {
  const base = { source: "OpenStreetMap contributors", source_url: "https://www.openstreetmap.org/copyright", checked_at: new Date().toISOString() };
  const q = `[out:json][timeout:45];(${KINDS.map((k) => `nw${k.filter}(around:${k.r},${lat},${lng});`).join("")});out center tags;`;
  const ask = (host: string) =>
    getJson(`${host}/api/interpreter`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "data=" + encodeURIComponent(q),
    }, 55000);
  try {
    const r = await ask("https://overpass-api.de").catch(() => ask("https://overpass.kumi.systems"));
    const els = (r.elements ?? []) as { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } }[];
    const items: Place[] = [];
    for (const k of KINDS) {
      const seen = new Set<string>();
      els
        .filter((e) => e.tags && k.match(e.tags))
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
