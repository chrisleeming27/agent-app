// What LINZ tells us about a listing (CHR-37, CHR-46), and how it reads to an
// agent and a buyer. Shared by the agent app and the web fact sheet.
//
// Source of truth: this file. `npm run sync-shared` (repo root) copies it to
// app/src/shared/ and web/lib/shared/; don't edit those copies.
//
// Owner names are never fetched or stored (spec: Security → Publishing).

export type LinzAddress = {
  address_id: number;
  full_address: string;
  address_line: string; // "51 Aro Street" or "Unit 2, 51 Aro Street"
  suburb: string | null;
  city: string | null;
  territorial_authority: string | null;
  lat: number;
  lng: number;
};

export type LinzTitle = {
  title_no: string;
  type: string | null; // Freehold, Leasehold, Unit Title, Composite...
  status: string | null;
  issue_date: string | null;
  guarantee_status: string | null;
  estate_description: string | null;
  shared_extent: boolean; // other titles share this land (cross lease, unit title)
};

export type LinzEstate = { title_no: string; type: string | null; share: string | null; legal_description: string | null; area_m2: number | null };
export type LinzParcel = { appellation: string; parcel_intent: string | null; area_m2: number | null };

export type LinzValuation = {
  effective_date: string | null;
  land_area_m2: number | null;
  floor_area_m2: number | null;
  building_age: string | null;
  construction: string | null;
  condition: string | null;
  zoning: string | null;
  bedrooms: number | null;
  garages: number | null;
  view: string | null;
  contour: string | null;
  capital_value: number | null;
  land_value: number | null;
};

/** Ground height and slope from LINZ LiDAR (CHR-48). Missing on lookups saved before CHR-48. */
export type LinzElevation =
  | {
      status: "ok";
      height_m: number; // at the address point, metres above sea level (NZVD2016)
      slope_deg: number; // plane fitted across the parcel
      aspect_deg: number; // downhill bearing, degrees clockwise from north
      aspect: string | null; // "north", "south-west"...; null when the section is flat
      survey: string; // "Wellington - Wellington City LiDAR 1m DEM (2025)"
      samples: number;
      sampled: "parcel" | "around_address";
    }
  | { status: "no_coverage" } // no LiDAR survey covers this address
  | { status: "failed" }; // LINZ didn't answer; Refresh from LINZ tries again

export type LinzData = {
  address: LinzAddress;
  location: { lat: number; lng: number };
  titles: LinzTitle[];
  estates: LinzEstate[];
  parcels: LinzParcel[];
  building: { footprint_m2: number; source: string | null } | null;
  valuation: LinzValuation | null;
  elevation?: LinzElevation;
  retrieved_at: string;
};

export type LinzRow = { key: string; label: string; value: string; note?: string; agentOnly?: boolean };

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "Pacific/Auckland" }) : null;
const m2 = (n: number | null | undefined) => (n == null ? null : `${Math.round(n).toLocaleString("en-NZ")} m²`);
const nzd = (n: number | null) => (n == null ? null : `$${n.toLocaleString("en-NZ")}`);

/** Plain-language title type, noting cross leases (the title description says so). */
export function titleKind(t: LinzTitle, estates: LinzEstate[]): string {
  const est = estates.find((e) => e.title_no === t.title_no);
  const text = `${t.estate_description ?? ""} ${est?.type ?? ""}`.toLowerCase();
  if (/unit title|stratum/.test(`${t.type ?? ""} ${text}`.toLowerCase())) return "Unit title";
  if (text.includes("lease") && t.shared_extent && (t.type ?? "").toLowerCase() === "freehold") return "Cross lease";
  if ((t.type ?? "").toLowerCase() === "leasehold") return "Leasehold";
  return t.type ?? "Unknown";
}

/** Plain label for a slope, from the rounded degrees. */
export function slopeLabel(deg: number): string {
  const d = Math.round(deg);
  return d <= 2 ? "flat" : d <= 7 ? "gentle" : d <= 15 ? "moderate" : "steep";
}

/** Where the LiDAR survey name goes, e.g. "Wellington City LiDAR 1m DEM (2025)". */
const surveyName = (s: string) => s.replace(/^[^-]+ - (?=.*LiDAR)/, "");

/** Rows for the review screen and the fact sheet. agentOnly rows (valuations) never print. */
export function linzRows(d: LinzData): LinzRow[] {
  const rows: LinzRow[] = [];
  const t = d.titles[0];
  if (d.titles.length) {
    rows.push({ key: "title_no", label: d.titles.length > 1 ? "Titles" : "Title", value: d.titles.map((x) => x.title_no).join(", ") });
  }
  if (t) {
    rows.push({ key: "title_type", label: "Title type", value: titleKind(t, d.estates) });
    const est = d.estates.find((e) => e.title_no === t.title_no);
    if (est?.legal_description) rows.push({ key: "legal", label: "Legal description", value: est.legal_description });
    if (est?.share && est.share !== "1/1") rows.push({ key: "share", label: "Share of the land", value: est.share });
    if (t.issue_date) rows.push({ key: "issued", label: "Title issued", value: fmtDate(t.issue_date)! });
  }
  const area = d.estates.find((e) => e.area_m2)?.area_m2 ?? d.parcels.find((p) => p.area_m2)?.area_m2 ?? null;
  if (area) rows.push({ key: "land_area", label: "Land area", value: m2(area)!, note: "From the title" });
  if (d.parcels.length) rows.push({ key: "parcel", label: "Land parcel", value: d.parcels.map((p) => p.appellation).join("; ") });
  if (d.building) {
    rows.push({
      key: "footprint",
      label: "Building footprint",
      value: `About ${m2(d.building.footprint_m2)}`,
      note: d.building.source ? `Traced from ${d.building.source}` : "Traced from aerial photos",
    });
  }
  const e = d.elevation;
  if (e?.status === "ok") {
    const note = `LINZ LiDAR: ${surveyName(e.survey)}`;
    rows.push({ key: "elevation", label: "Height above sea level", value: `About ${Math.round(e.height_m)} m`, note: `${note}, at the address point` });
    const deg = Math.round(e.slope_deg);
    const label = slopeLabel(e.slope_deg);
    rows.push({ key: "slope", label: "Slope of the section", value: `${deg}° (${label})`, note: e.sampled === "parcel" ? `${note}, average across the land parcel` : `${note}, average around the address point` });
    if (e.aspect) rows.push({ key: "aspect", label: "Slope faces", value: e.aspect[0].toUpperCase() + e.aspect.slice(1), note });
  }
  const v = d.valuation;
  if (v) {
    const note = v.effective_date ? `Council rating valuation, ${fmtDate(v.effective_date)}` : "Council rating valuation";
    if (v.building_age) rows.push({ key: "rv_age", label: "Building age (council)", value: v.building_age, note });
    if (v.floor_area_m2) rows.push({ key: "rv_floor", label: "Floor area (council)", value: m2(v.floor_area_m2)!, note });
    if (v.construction) rows.push({ key: "rv_construction", label: "Walls and roof (council)", value: v.construction, note });
    if (v.condition) rows.push({ key: "rv_condition", label: "Condition (council)", value: v.condition, note });
    if (v.bedrooms) rows.push({ key: "rv_bedrooms", label: "Bedrooms (council)", value: String(v.bedrooms), note });
    if (v.zoning) rows.push({ key: "rv_zoning", label: "Zoning (council)", value: v.zoning, note });
    if (v.capital_value) rows.push({ key: "rv_cv", label: "Rating valuation (CV)", value: nzd(v.capital_value)!, note, agentOnly: true });
  }
  return rows;
}

/** Mismatches between LINZ and the vendor's answers. Shown to the agent only, never the vendor. */
export function linzFlags(d: LinzData, propertyType: string | null, yearBuilt: string | null | undefined): string[] {
  const flags: string[] = [];
  const t = d.titles[0];
  if (t) {
    const kind = titleKind(t, d.estates);
    if (kind === "Unit title" && propertyType && !["apartment", "townhouse"].includes(propertyType)) {
      flags.push(`LINZ shows a unit title, but the listing is set up as a ${propertyType.replace("_", " ")}. Check the property type and body corporate details.`);
    }
    if (kind === "Cross lease") {
      flags.push("LINZ shows a cross lease. Check the flats plan matches what's built, and mention it to buyers.");
    }
    if (t.status && t.status !== "LIVE") flags.push(`The title's status is "${t.status}", not live. Check the title.`);
  }
  if (d.titles.length > 1) flags.push(`This address sits on ${d.titles.length} titles. Check they're all part of the sale.`);
  const y = Number(yearBuilt);
  const age = d.valuation?.building_age ?? "";
  const decade = /(\d{4})/.exec(age)?.[1];
  if (y && decade && Math.abs(y - Number(decade)) > 15) {
    flags.push(`The vendor says it was built in ${y}, but the council records the building age as ${age}.`);
  }
  return flags;
}

/** Aerial photo centred on a point, from LINZ Basemaps' public preview service
 * (no key; CC BY 4.0, credit "LINZ"). The centre of the image is the point. */
export const aerialUrl = (lat: number, lng: number, zoom = 19) =>
  `https://basemaps.linz.govt.nz/v1/preview/aerial/WebMercatorQuad/${zoom}/${lng.toFixed(7)}/${lat.toFixed(7)}`;
export const AERIAL_CREDIT = "Aerial photo from LINZ Basemaps (CC BY 4.0). The pin marks the address, not the boundary.";
