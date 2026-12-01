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
  lat?: number | null;
  lng?: number | null;
};

// Links for the web fact sheet. The printed PDF keeps them clickable too.
export const links = {
  googleMaps: (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
  appleMaps: (lat: number, lng: number, label: string) =>
    `https://maps.apple.com/?ll=${lat},${lng}&q=${encodeURIComponent(label)}`,
  place: (name: string, lat: number, lng: number) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} near ${lat},${lng}`)}`,
  metlinkStop: (code: string) => `https://www.metlink.org.nz/stop/${encodeURIComponent(code)}`,
  school: (id: number) => `https://www.educationcounts.govt.nz/find-school/school?school=${id}`,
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
// Address lookup that runs on the agent's device. OpenStreetMap's public
// address services (Nominatim, Photon) refuse requests from Supabase's
// servers, so the app finds the location and sends it to the `neighbourhood`
// function, which adds school zones, Metlink and nearby places, and saves.

export type Located = { lat: number; lng: number; label: string; precise: boolean; source: string };

// Responses are third-party JSON (Nominatim, Photon), read defensively below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
