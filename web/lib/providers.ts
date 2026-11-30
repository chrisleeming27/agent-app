// Next steps for buyers (CHR-54). SAMPLE DATA ONLY: invented firms to show the
// layout until real providers are chosen. Every entry is labelled "Sample" on
// the fact sheet, has no phone link, and points at example.com.
export type Provider = {
  name: string;
  kind: "inspector" | "lawyer";
  blurb: string;
  area: string;
  website: string;
  partner: boolean; // pays Know My Home a referral fee (must be labelled)
  sample: true;
};

export const SAMPLE_PROVIDERS: Provider[] = [
  { name: "Harbourline Building Inspections", kind: "inspector", blurb: "Pre-purchase reports, moisture testing", area: "Wellington", website: "https://example.com/inspector-1", partner: true, sample: true },
  { name: "Northgate House Checks", kind: "inspector", blurb: "Pre-purchase and meth testing", area: "Wellington", website: "https://example.com/inspector-2", partner: false, sample: true },
  { name: "Kōwhai Property Law", kind: "lawyer", blurb: "Conveyancing and sale and purchase agreements", area: "Wellington", website: "https://example.com/lawyer-1", partner: true, sample: true },
  { name: "Tasman Street Conveyancing", kind: "lawyer", blurb: "Fixed-fee conveyancing", area: "Wellington", website: "https://example.com/lawyer-2", partner: false, sample: true },
];
