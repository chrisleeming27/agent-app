// Types from shared/linz.ts (keep in sync).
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
