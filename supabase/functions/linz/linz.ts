// LINZ Data Service lookups (CHR-37, CHR-46). Server only: the key is read
// from LINZ_API_KEY and never reaches a browser or the app.
//
// Layers used (all free with a LINZ Data Service key):
//   layer-123113  NZ Addresses
//   table-115638  NZ Properties: Property-Address Reference (address -> property)
//   table-113970  NZ Properties: Property-Title Reference   (property -> titles)
//   layer-50804   NZ Property Titles        (no owner names)
//   table-51566   NZ Property Title Estates List
//   layer-50772   NZ Primary Parcels
//   layer-101290  NZ Building Outlines
//   table-114085  NZ Properties: National District Valuation Roll (some councils only)
//   tables 105617/105618/105619/105636 decode the roll's codes
// Deliberately not used: any "Including Owners" layer or NZ Properties: Ownership.
// Copy of web/lib/linz/server.ts for the Supabase edge function.

import type { LinzAddress, LinzData, LinzEstate, LinzParcel, LinzTitle, LinzValuation } from "./types.ts";

type Feature = { properties: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } | null };

export class LinzError extends Error {}

function key(): string {
  const k = Deno.env.get("LINZ_API_KEY");
  if (!k) throw new LinzError("LINZ_API_KEY is not set");
  return k;
}

async function wfs(typeName: string, params: Record<string, string>, timeoutMs = 8000): Promise<Feature[]> {
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: `data.linz.govt.nz:${typeName}`,
    outputFormat: "json",
    ...params,
  });
  const res = await fetch(`https://data.linz.govt.nz/services;key=${key()}/wfs?${q}`, {
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok || text.startsWith("<")) throw new LinzError(`LINZ ${typeName} failed (${res.status})`);
  return (JSON.parse(text).features ?? []) as Feature[];
}

/** CQL string literal: quotes doubled, wildcards and control characters dropped. */
const lit = (s: string) => `'${s.replace(/[%_\\]/g, "").replace(/'/g, "''").replace(/[\u0000-\u001f]/g, "")}'`;
const str = (v: unknown) => (v == null || v === "" ? null : String(v).trim() || null);
const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const ascii = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function toAddress(f: Feature): LinzAddress {
  const p = f.properties;
  const [lng, lat] = (f.geometry?.coordinates as number[]) ?? [0, 0];
  const full = String(p.full_address);
  const unit = str(p.unit);
  const street = `${p.full_address_number} ${p.full_road_name}`;
  return {
    address_id: Number(p.address_id),
    full_address: full,
    address_line: unit && !street.includes("/") ? `${unit}/${street}` : street,
    suburb: str(p.suburb_locality),
    city: str(p.town_city) ?? str(p.territorial_authority),
    territorial_authority: str(p.territorial_authority),
    lat,
    lng,
  };
}

/** Up to 8 current addresses starting with what the agent typed, e.g. "12 Aro St". */
export async function searchAddresses(query: string): Promise<LinzAddress[]> {
  const q = ascii(query.split(",")[0]).replace(/\s+/g, " ").trim();
  if (q.length < 3) return [];
  const features = await wfs("layer-123113", {
    count: "8",
    srsName: "EPSG:4326",
    cql_filter: `full_address_ascii ILIKE ${lit(q).slice(0, -1)}%' AND address_lifecycle='Current'`,
  });
  return features.map(toAddress);
}

const shoelace = (ring: number[][]) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
};
function polygonArea(g: Feature["geometry"]): number {
  if (!g) return 0;
  const polys = g.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : g.type === "Polygon" ? [g.coordinates as number[][][]] : [];
  return polys.reduce((sum, rings) => sum + shoelace(rings[0]) - rings.slice(1).reduce((h, r) => h + shoelace(r), 0), 0);
}

async function decode(table: string, codeField: string, code: string | null): Promise<string | null> {
  if (!code) return null;
  try {
    const f = await wfs(table, { count: "1", cql_filter: `${codeField}=${lit(code.trim())}` }, 5000);
    return str(f[0]?.properties.description);
  } catch {
    return null;
  }
}

async function valuationFor(unitIds: string[]): Promise<LinzValuation | null> {
  if (unitIds.length === 0) return null;
  const f = await wfs("table-114085", { count: "1", cql_filter: unitIds.map((u) => `unit_of_property_id=${lit(u)}`).join(" OR ") });
  const p = f[0]?.properties;
  if (!p) return null;
  const [age, construction, condition, zoning] = await Promise.all([
    decode("table-105617", "age_code", str(p.building_age_indicator)),
    decode("table-105619", "construction_code", str(p.building_construction_indicator)),
    decode("table-105618", "condition_code", str(p.building_condition_indicator)),
    decode("table-105636", "zoning_code", str(p.zoning)),
  ]);
  const ha = num(p.land_area);
  return {
    effective_date: str(p.current_effective_valuation_date)?.replace(/Z$/, "") ?? null,
    land_area_m2: ha == null ? null : Math.round(ha * 10000),
    floor_area_m2: num(p.building_total_floor_area),
    building_age: age,
    construction,
    condition,
    zoning,
    bedrooms: num(p.no_of_bedrooms),
    garages: (num(p.mass_garage_freestanding) ?? 0) + (num(p.mass_garaged_under_main_roof) ?? 0) || null,
    view: str(p.mass_view),
    contour: str(p.mass_contour),
    capital_value: num(p.capital_value),
    land_value: num(p.land_value),
  };
}

/** Everything LINZ has on one address. Parts that fail are left out rather than failing the whole lookup. */
export async function lookupProperty(addressId: number): Promise<LinzData> {
  const id = Math.trunc(addressId);
  const [addr] = await wfs("layer-123113", { count: "1", srsName: "EPSG:4326", cql_filter: `address_id=${id}` });
  if (!addr) throw new LinzError("address_not_found");
  const address = toAddress(addr);
  const point = `SRID=4326;POINT(${address.lng} ${address.lat})`;

  const refs = await wfs("table-115638", { count: "10", cql_filter: `address_id=${id}` }).catch(() => []);
  const unitIds = [...new Set(refs.map((r) => String(r.properties.unit_of_property_id)))];

  let titleNos: string[] = [];
  if (unitIds.length) {
    const tr = await wfs("table-113970", {
      count: "10",
      cql_filter: unitIds.map((u) => `unit_of_property_id=${lit(u)}`).join(" OR "),
    }).catch(() => []);
    titleNos = tr.map((t) => String(t.properties.title_no));
  }
  let parcelFeatures: Feature[] = [];
  if (titleNos.length === 0) {
    // No property record: fall back to the parcel under the address point.
    parcelFeatures = await wfs("layer-50772", { count: "3", cql_filter: `INTERSECTS(shape,${point})` }).catch(() => []);
    titleNos = parcelFeatures.flatMap((p) => String(p.properties.titles ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  }
  titleNos = [...new Set(titleNos)].slice(0, 6);
  const byTitle = titleNos.map((t) => `title_no=${lit(t)}`).join(" OR ");

  const [titleF, estateF, parcelF, buildingF, valuation] = await Promise.all([
    titleNos.length ? wfs("layer-50804", { count: "10", cql_filter: byTitle, propertyName: "title_no,type,status,issue_date,guarantee_status,estate_description,spatial_extents_shared" }).catch(() => []) : [],
    titleNos.length ? wfs("table-51566", { count: "10", cql_filter: byTitle }).catch(() => []) : [],
    parcelFeatures.length
      ? Promise.resolve(parcelFeatures)
      : titleNos.length
        ? wfs("layer-50772", { count: "5", cql_filter: titleNos.map((t) => `titles LIKE '%${t.replace(/'/g, "''").replace(/[%_]/g, "")}%'`).join(" OR ") }).catch(() => [])
        : [],
    wfs("layer-101290", { count: "3", srsName: "EPSG:2193", cql_filter: `DWITHIN(shape,${point},8,meters)` }).catch(() => []),
    valuationFor(unitIds).catch(() => null),
  ]);

  const titles: LinzTitle[] = titleF.map((f) => ({
    title_no: String(f.properties.title_no),
    type: str(f.properties.type),
    status: str(f.properties.status),
    issue_date: str(f.properties.issue_date),
    guarantee_status: str(f.properties.guarantee_status),
    estate_description: str(f.properties.estate_description),
    shared_extent: f.properties.spatial_extents_shared === true,
  }));
  const estates: LinzEstate[] = estateF.map((f) => ({
    title_no: String(f.properties.title_no),
    type: str(f.properties.type),
    share: str(f.properties.share),
    legal_description: str(f.properties.legal_description),
    area_m2: num(f.properties.area),
  }));
  const parcels: LinzParcel[] = parcelF.map((f) => ({
    appellation: String(f.properties.appellation),
    parcel_intent: str(f.properties.parcel_intent),
    area_m2: num(f.properties.survey_area) ?? num(f.properties.calc_area),
  }));
  // The biggest outline near the address point is the house, not the garden shed.
  const outlines = buildingF.map((f) => ({ area: polygonArea(f.geometry), source: str(f.properties.capture_source_name) })).sort((a, b) => b.area - a.area);
  const building = outlines[0] && outlines[0].area > 10 ? { footprint_m2: Math.round(outlines[0].area), source: outlines[0].source } : null;

  return {
    address,
    location: { lat: address.lat, lng: address.lng },
    titles,
    estates,
    parcels,
    building,
    valuation,
    retrieved_at: new Date().toISOString(),
  };
}
