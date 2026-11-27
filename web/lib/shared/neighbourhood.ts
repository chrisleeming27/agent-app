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
