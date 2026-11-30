// The vendor questionnaire, shared by the agent app (review screen), the
// vendor web page and the public fact sheet.
//
// Source of truth: this file. `npm run sync-shared` (repo root) copies it to
// app/src/shared/ and web/lib/shared/; don't edit those copies.
//
// Sections and examples follow the spec's "Vendor questionnaire contents".
// Every question allows "not sure". `significant` questions get an
// "are you sure?" confirm before "not sure" is accepted, and are flagged to
// the agent if they stay unknown (spec: Compliance → product rules).

export type PropertyKind = "house" | "apartment";

export type Question = {
  key: string;
  label: string; // as the vendor reads it
  factLabel: string; // as a buyer reads it on the fact sheet
  kind: "choice" | "text" | "year" | "yesno" | "longtext";
  options?: string[];
  hint?: string;
  significant?: boolean;
  appliesTo?: PropertyKind[]; // default: every property
  showIf?: { key: string; equals: string }; // follow-up questions
};

export type Section = { id: string; title: string; intro?: string; questions: Question[] };

export const SECTIONS: Section[] = [
  {
    id: "construction",
    title: "Construction",
    intro: "Answer what you know. \"Not sure\" is a fine answer.",
    questions: [
      { key: "year_built", label: "When was it built, roughly?", factLabel: "Year built", kind: "year", hint: "e.g. 1998", significant: true },
      { key: "cladding", label: "What are the outside walls clad in?", factLabel: "Wall cladding", kind: "choice", options: ["Weatherboard", "Brick", "Fibre cement", "Monolithic plaster", "Mixed", "Other"], significant: true },
      { key: "framing", label: "What is the frame made of?", factLabel: "Framing", kind: "choice", options: ["Timber", "Steel", "Concrete", "Other"] },
      { key: "foundation", label: "What kind of foundation does it have?", factLabel: "Foundation", kind: "choice", options: ["Concrete slab", "Piles", "Mixed"], appliesTo: ["house"] },
    ],
  },
  {
    id: "roof",
    title: "Roof",
    questions: [
      { key: "roof_material", label: "What's the roof made of?", factLabel: "Roof", kind: "choice", options: ["Long-run metal (e.g. Colorsteel)", "Concrete tile", "Clay tile", "Pressed metal tile", "Membrane", "Shingle", "Other"], significant: true, appliesTo: ["house"] },
      { key: "roof_age", label: "Roughly how old is the roof, or what year was it put on?", factLabel: "Roof age", kind: "text", hint: "e.g. 2016, or about 10 years", appliesTo: ["house"] },
      { key: "roof_last_work", label: "When was it last repaired or replaced, and what was done?", factLabel: "Roof repairs", kind: "longtext", appliesTo: ["house"] },
    ],
  },
  {
    id: "weathertightness",
    title: "Weathertightness",
    questions: [
      { key: "leaks_known", label: "Do you know of any leaks or moisture issues, now or in the past?", factLabel: "Known leaks or moisture", kind: "yesno", significant: true },
      { key: "leaks_details", label: "What happened, and was it fixed?", factLabel: "Leak details", kind: "longtext", showIf: { key: "leaks_known", equals: "Yes" } },
    ],
  },
  {
    id: "building",
    title: "Body corporate and building",
    questions: [
      { key: "body_corporate", label: "What's the body corporate name or number?", factLabel: "Body corporate", kind: "text", appliesTo: ["apartment"] },
      { key: "bc_levies", label: "What are the body corporate levies?", factLabel: "Levies", kind: "text", hint: "e.g. $4,200 a year", appliesTo: ["apartment"] },
      { key: "shared_walls", label: "Does the home share walls with a neighbour?", factLabel: "Shared walls", kind: "yesno", appliesTo: ["apartment"] },
      { key: "building_issues", label: "Do you know of weathertightness or remediation work on the building, past or planned?", factLabel: "Building remediation", kind: "yesno", significant: true, appliesTo: ["apartment"] },
      { key: "building_issues_details", label: "What do you know about it?", factLabel: "Remediation details", kind: "longtext", appliesTo: ["apartment"], showIf: { key: "building_issues", equals: "Yes" } },
    ],
  },
  {
    id: "insulation",
    title: "Insulation and heating",
    questions: [
      { key: "insulation_ceiling", label: "Is the ceiling insulated?", factLabel: "Ceiling insulation", kind: "yesno" },
      { key: "insulation_walls", label: "Are the walls insulated?", factLabel: "Wall insulation", kind: "yesno" },
      { key: "insulation_underfloor", label: "Is there underfloor insulation?", factLabel: "Underfloor insulation", kind: "yesno", appliesTo: ["house"] },
      { key: "heating", label: "How is the home heated?", factLabel: "Heating", kind: "text", hint: "e.g. heat pump in the lounge, log burner" },
      { key: "ventilation", label: "Is there a ventilation system?", factLabel: "Ventilation system", kind: "yesno" },
    ],
  },
  {
    id: "renovations",
    title: "Renovations and consents",
    questions: [
      { key: "renovations", label: "What work has been done, when, and by whom?", factLabel: "Renovations", kind: "longtext", hint: "e.g. kitchen 2019, by a builder; deck 2021" },
      { key: "consents", label: "Was the work consented?", factLabel: "Consents", kind: "choice", options: ["All consented, with code compliance", "Some unconsented work", "Consented, code compliance still pending", "No work done"], significant: true },
    ],
  },
  {
    id: "services",
    title: "Services",
    questions: [
      { key: "water", label: "Where does the water come from?", factLabel: "Water", kind: "choice", options: ["Town supply", "Tank"] },
      { key: "wastewater", label: "Where does wastewater go?", factLabel: "Wastewater", kind: "choice", options: ["Town sewer", "Septic tank"] },
      { key: "gas", label: "Is there gas?", factLabel: "Gas", kind: "choice", options: ["Mains gas", "Bottled gas", "No gas"] },
      { key: "solar", label: "Are there solar panels?", factLabel: "Solar panels", kind: "yesno" },
      { key: "broadband", label: "What broadband is connected?", factLabel: "Broadband", kind: "choice", options: ["Fibre", "Copper (VDSL/ADSL)", "Wireless", "Satellite", "None"] },
    ],
  },
  {
    id: "chattels",
    title: "Chattels",
    questions: [
      { key: "chattels", label: "What stays with the house?", factLabel: "Chattels", kind: "longtext", hint: "e.g. dishwasher, curtains, heat pump, spa" },
    ],
  },
  {
    id: "issues",
    title: "Known issues",
    intro: "Buyers trust a fact sheet that's upfront. Anything you know of helps your agent handle it well.",
    questions: [
      { key: "defects_known", label: "Do you know of any defects or problems with the property?", factLabel: "Known defects", kind: "yesno", significant: true },
      { key: "defects_details", label: "What are they?", factLabel: "Defect details", kind: "longtext", showIf: { key: "defects_known", equals: "Yes" } },
      { key: "disputes", label: "Any disputes with neighbours, about boundaries, fences or anything else?", factLabel: "Disputes", kind: "yesno", significant: true },
      { key: "disputes_details", label: "What's the dispute about?", factLabel: "Dispute details", kind: "longtext", showIf: { key: "disputes", equals: "Yes" } },
      { key: "claims", label: "Any insurance, EQC or natural hazard claims on the property?", factLabel: "Insurance or EQC claims", kind: "yesno", significant: true },
      { key: "claims_details", label: "What were they for, and were repairs done?", factLabel: "Claim details", kind: "longtext", showIf: { key: "claims", equals: "Yes" } },
    ],
  },
  // No neighbourhood questions: schools, transport and nearby places come from
  // public data on the fact sheet (CHR-17), so the vendor isn't asked.
];

export function kindFor(propertyType: string | null | undefined): PropertyKind {
  return propertyType === "apartment" || propertyType === "townhouse" ? "apartment" : "house";
}

// Body corporate questions follow the LINZ title when there is one (CHR-52).
export const BODY_CORPORATE_KEYS = ["body_corporate", "bc_levies", "building_issues", "building_issues_details"];

/** Does this question apply? `titleKind` is listingTitleKind() from linz.ts:
 * null when the listing isn't matched to LINZ, so the property type decides.
 * A plain freehold title hides the body corporate questions; a unit title
 * shows them whatever the property type. Other questions follow the property type. */
export function appliesTo(q: Question, propertyType: string | null | undefined, titleKind?: string | null): boolean {
  if (BODY_CORPORATE_KEYS.includes(q.key)) {
    if (titleKind === "Unit title") return true;
    if (titleKind === "Freehold") return false;
  }
  return !q.appliesTo || q.appliesTo.includes(kindFor(propertyType));
}

export function sectionsFor(propertyType: string | null | undefined, titleKind?: string | null): Section[] {
  return SECTIONS.map((s) => {
    const questions = s.questions.filter((q) => appliesTo(q, propertyType, titleKind));
    // A freehold townhouse keeps "shared walls" but has no body corporate.
    const title = s.id === "building" && !questions.some((q) => BODY_CORPORATE_KEYS.includes(q.key)) ? "Building" : s.title;
    return { ...s, title, questions };
  }).filter((s) => s.questions.length > 0);
}

export const QUESTION_BY_KEY: Record<string, Question> = Object.fromEntries(
  SECTIONS.flatMap((s) => s.questions).map((q) => [q.key, q])
);

export type Answer = {
  field_key: string;
  value: string | null;
  not_sure: boolean;
  not_sure_confirmed?: boolean;
  source?: string;
  confirmed_by_agent?: boolean;
};

export function isVisible(q: Question, answers: Record<string, Answer | undefined>): boolean {
  if (!q.showIf) return true;
  return answers[q.showIf.key]?.value === q.showIf.equals;
}

// Rule 10.7 prompts: risk patterns where hidden defects are likely, so the
// agent must get expert-backed confirmation or disclose the risk.
export function riskPrompts(answers: Record<string, Answer | undefined>): string[] {
  const prompts: string[] = [];
  const year = Number(answers.year_built?.value);
  const cladding = answers.cladding?.value;
  if (cladding === "Monolithic plaster") {
    prompts.push(
      year >= 1994 && year <= 2004
        ? `Monolithic cladding, built ${year}: a known weathertightness risk period. Get expert advice or disclose the risk before signing off.`
        : "Monolithic cladding mentioned. Check the build year and weathertightness, or disclose the risk before signing off."
    );
  }
  if (answers.leaks_known?.value === "Yes") prompts.push("The vendor reports leaks or moisture. Confirm what was fixed, or disclose it.");
  if (answers.building_issues?.value === "Yes") prompts.push("The vendor reports building remediation. Confirm the details with the body corporate, or disclose it.");
  if (answers.consents?.value === "Some unconsented work") prompts.push("The vendor reports unconsented work. Disclose it, and suggest buyers check the LIM.");
  return prompts;
}

// Source tags, worded as the design system's SourceTag component.
export function sourceLabel(a: Pick<Answer, "source" | "confirmed_by_agent">): string {
  if (a.source === "agent" || a.confirmed_by_agent) return "Confirmed by agent";
  if (a.source === "linz" || a.source === "cotality" || a.source === "council") return "Public record";
  if (a.source === "document") return "From a document";
  return "Stated by vendor";
}
