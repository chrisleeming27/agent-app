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
// Elevation (CHR-48) comes from LINZ Basemaps, not the Data Service: see elevationFor().
// Deliberately not used: any "Including Owners" layer or NZ Properties: Ownership.
// Copy of web/lib/linz/server.ts for the Supabase edge function.

import type { LinzAddress, LinzData, LinzElevation, LinzEstate, LinzParcel, LinzTitle, LinzValuation } from "./types.ts";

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
    parcelFeatures = await wfs("layer-50772", { count: "3", srsName: "EPSG:4326", cql_filter: `INTERSECTS(shape,${point})` }).catch(() => []);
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
        ? wfs("layer-50772", { count: "5", srsName: "EPSG:4326", cql_filter: titleNos.map((t) => `titles LIKE '%${t.replace(/'/g, "''").replace(/[%_]/g, "")}%'`).join(" OR ") }).catch(() => [])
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

  // Slope and height (CHR-48). A failure here never fails the rest of the lookup.
  const basemapsKey = Deno.env.get("LINZ_BASEMAPS_KEY");
  const elevation: LinzElevation = basemapsKey
    ? await elevationFor(address, parcelF.flatMap((f) => toPolygons(f.geometry)), address.territorial_authority, basemapsKey).catch((e) => {
        console.error("linz elevation", String(e));
        return { status: "failed" as const };
      })
    : (console.error("linz elevation: LINZ_BASEMAPS_KEY is not set"), { status: "failed" });

  return {
    address,
    location: { lat: address.lat, lng: address.lng },
    titles,
    estates,
    parcels,
    building,
    valuation,
    elevation,
    retrieved_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- Elevation (CHR-48)
// Ground height and slope from the LINZ 1m LiDAR DEMs, read from LINZ Basemaps'
// elevation tiles ("terrain-rgb" PNGs: height = -10000 + (R*65536 + G*256 + B) / 10
// metres, NZVD2016). Needs a Basemaps API key in LINZ_BASEMAPS_KEY; that's a
// different key from the LINZ Data Service one. The survey name comes from the
// tile set's public attribution list (no key).

const BASEMAPS = "https://basemaps.linz.govt.nz/v1/tiles/elevation/WebMercatorQuad";
type Ring = number[][]; // [lng, lat] pairs
type Polygon = Ring[]; // outer ring first, then holes

const inRing = (lng: number, lat: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inPolygons = (lng: number, lat: number, polys: Polygon[]) =>
  polys.some((p) => p[0] && inRing(lng, lat, p[0]) && !p.slice(1).some((h) => inRing(lng, lat, h)));

/** Polygons from a GeoJSON geometry in [lng, lat]. LINZ WFS can answer EPSG:4326 as [lat, lng]; swap if so. */
export function toPolygons(g: Feature["geometry"]): Polygon[] {
  if (!g) return [];
  const polys = g.type === "MultiPolygon" ? (g.coordinates as Polygon[]) : g.type === "Polygon" ? [g.coordinates as Polygon] : [];
  const first = polys[0]?.[0]?.[0];
  if (first && first[0] < 0 && first[1] > 0) return polys.map((p) => p.map((r) => r.map(([a, b]) => [b, a])));
  return polys;
}

/** Minimal PNG reader for Basemaps tiles: 8-bit RGB or RGBA, not interlaced. */
export async function decodePng(bytes: Uint8Array): Promise<{ width: number; height: number; channels: number; pixels: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0, channels = 0;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= bytes.length; ) {
    const len = view.getUint32(o);
    const type = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(o + 8);
      height = view.getUint32(o + 12);
      const colorType = data[9];
      if (data[8] !== 8 || data[12] !== 0 || (colorType !== 2 && colorType !== 6)) throw new LinzError("unsupported_png");
      channels = colorType === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  if (!width || !idat.length) throw new LinzError("bad_png");
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  idat.reduce((at, d) => (joined.set(d, at), at + d.length), 0);
  const raw = new Uint8Array(await new Response(new Blob([joined]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const stride = width * channels;
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? px[(y - 1) * stride + x - channels] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) {
        const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = (v + p) & 255;
    }
  }
  return { width, height, channels, pixels: px };
}

const tileXY = (lng: number, lat: number, z: number) => {
  const n = 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

export type Attribution = {
  collections: { id: string; title: string; summaries?: { "linz:priority"?: number[] } }[];
  features: { collection: string; geometry: { type: string; coordinates: unknown } }[];
};

/** The LiDAR survey whose footprint covers the point. Footprints are coarse, so prefer one named after the council. */
export function surveyFor(attr: Attribution, lng: number, lat: number, council: string | null): string | null {
  const byId = new Map(attr.collections.map((c) => [c.id, c]));
  const hits = attr.features
    .filter((f) => inPolygons(lng, lat, toPolygons(f.geometry as Feature["geometry"])))
    .map((f) => byId.get(f.collection))
    .filter((c): c is Attribution["collections"][number] => !!c && /lidar/i.test(c.title))
    .sort((a, b) => (b.summaries?.["linz:priority"]?.[0] ?? 0) - (a.summaries?.["linz:priority"]?.[0] ?? 0));
  if (!hits.length) return null;
  // "Wellington City" must pick "Wellington - Wellington City LiDAR", not "Wellington - Hutt City LiDAR".
  const full = (council ?? "").trim().toLowerCase();
  const short = full.replace(/\s+(district|city|territory)$/, "");
  const named = (n: string) => n && hits.find((c) => c.title.toLowerCase().replace(/^[^-]+ - /, "").includes(n));
  return (named(full) || named(short) || hits[0]).title;
}

let attribution: { at: number; data: Attribution } | null = null; // kept for a day per warm instance

type Fetcher = (url: string) => Promise<Response>;

/**
 * Height at the address point, and slope and facing direction of a plane
 * fitted to heights sampled on a grid inside the parcel (or a 20 m square
 * around the address when there's no parcel shape).
 */
export async function elevationFor(
  point: { lat: number; lng: number },
  parcels: Polygon[],
  council: string | null,
  apiKey: string,
  get: Fetcher = (u) => fetch(u, { signal: AbortSignal.timeout(8000), cache: "no-store" }),
): Promise<LinzElevation> {
  if (!attribution || attribution.at < Date.now() - 86_400_000) {
    const res = await get(`${BASEMAPS}/attribution.json`);
    if (!res.ok) throw new LinzError(`LINZ elevation attribution failed (${res.status})`);
    attribution = { at: Date.now(), data: (await res.json()) as Attribution };
  }
  const survey = surveyFor(attribution.data, point.lng, point.lat, council);
  if (!survey) return { status: "no_coverage" };

  // Local metres around the address point, for the grid and the plane fit.
  const mLat = 111_320;
  const mLng = 111_320 * Math.cos((point.lat * Math.PI) / 180);
  let polys = parcels.filter((p) => inPolygons(point.lng, point.lat, [p]));
  if (!polys.length) polys = parcels;
  if (!polys.length) {
    const dLng = 10 / mLng, dLat = 10 / mLat;
    polys = [[[[point.lng - dLng, point.lat - dLat], [point.lng + dLng, point.lat - dLat], [point.lng + dLng, point.lat + dLat], [point.lng - dLng, point.lat + dLat], [point.lng - dLng, point.lat - dLat]]]];
  }
  const xs = polys.flatMap((p) => p[0].map((c) => c[0]));
  const ys = polys.flatMap((p) => p[0].map((c) => c[1]));
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const N = 9;
  const samples: { lng: number; lat: number }[] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const lng = minX + ((i + 0.5) / N) * (maxX - minX);
      const lat = minY + ((j + 0.5) / N) * (maxY - minY);
      if (inPolygons(lng, lat, polys)) samples.push({ lng, lat });
    }
  }

  // Zoom 17 is about 0.9 m a pixel in NZ, matching the 1 m DEM. Zoom out for big blocks.
  let z = 17;
  const tilesAt = (zz: number) => new Set([...samples, point].map((s) => tileXY(s.lng, s.lat, zz).map(Math.floor).join("/")));
  while (z > 12 && tilesAt(z).size > 4) z--;
  const tiles = new Map<string, Awaited<ReturnType<typeof decodePng>>>();
  await Promise.all(
    [...tilesAt(z)].map(async (t) => {
      const [x, y] = t.split("/");
      const res = await get(`${BASEMAPS}/${z}/${x}/${y}.png?api=${encodeURIComponent(apiKey)}&pipeline=terrain-rgb`);
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("png")) throw new LinzError(`LINZ elevation tile failed (${res.status})`);
      tiles.set(t, await decodePng(new Uint8Array(await res.arrayBuffer())));
    }),
  );
  const heightAt = (lng: number, lat: number) => {
    const [fx, fy] = tileXY(lng, lat, z);
    const img = tiles.get(`${Math.floor(fx)}/${Math.floor(fy)}`)!;
    const px = Math.min(img.width - 1, Math.floor((fx - Math.floor(fx)) * img.width));
    const py = Math.min(img.height - 1, Math.floor((fy - Math.floor(fy)) * img.height));
    const i = (py * img.width + px) * img.channels;
    if (img.channels === 4 && img.pixels[i + 3] === 0) return null;
    return -10000 + (img.pixels[i] * 65536 + img.pixels[i + 1] * 256 + img.pixels[i + 2]) / 10;
  };

  const height = heightAt(point.lng, point.lat);
  const pts = samples
    .map((s) => ({ x: (s.lng - point.lng) * mLng, y: (s.lat - point.lat) * mLat, h: heightAt(s.lng, s.lat) }))
    .filter((p): p is { x: number; y: number; h: number } => p.h != null);
  // Basemaps fills gaps with exactly 0 m (sea level). A section that's all 0 m has no LiDAR.
  if (height == null || pts.length < 4 || pts.every((p) => p.h === 0)) return { status: "no_coverage" };

  // Least-squares plane h = a·x + b·y + c (x east, y north, metres).
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n, my = pts.reduce((s, p) => s + p.y, 0) / n, mh = pts.reduce((s, p) => s + p.h, 0) / n;
  let sxx = 0, syy = 0, sxy = 0, sxh = 0, syh = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my, dh = p.h - mh;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy; sxh += dx * dh; syh += dy * dh;
  }
  const det = sxx * syy - sxy * sxy;
  const a = det ? (sxh * syy - syh * sxy) / det : 0;
  const b = det ? (syh * sxx - sxh * sxy) / det : 0;
  const slope = (Math.atan(Math.hypot(a, b)) * 180) / Math.PI;
  // The ground faces downhill: bearing of (-a, -b), clockwise from north.
  const bearing = ((Math.atan2(-a, -b) * 180) / Math.PI + 360) % 360;
  return {
    status: "ok",
    height_m: Math.round(height * 10) / 10,
    slope_deg: Math.round(slope * 10) / 10,
    aspect_deg: Math.round(bearing),
    aspect: Math.round(slope) < 3 ? null : COMPASS[Math.round(bearing / 45) % 8],
    survey,
    samples: n,
    sampled: parcels.length ? "parcel" : "around_address",
  };
}
