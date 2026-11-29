import { headers } from "next/headers";
import QRCode from "qrcode";

import { LogoMark } from "@/components/LogoMark";
import { anonClient } from "@/lib/supabase/anon";
import { LOGO_BUCKET, isLogoPath, usableBrandColor } from "@/lib/shared/branding";
import { type Answer, QUESTION_BY_KEY, isVisible, sectionsFor, sourceLabel } from "@/lib/shared/questions";
import { PrintButton } from "./PrintButton";

type Sheet = {
  address_line: string;
  suburb: string | null;
  city: string;
  property_type: string | null;
  linz_title_ref: string | null;
  last_confirmed_at: string | null;
  has_pending_review?: boolean;
  hazard_note: string | null;
  agent_name: string;
  agent_licence: string | null;
  agency_name: string | null;
  facts: Answer[];
};

type Branding = { logoUrl: string | null; color: string | null };

// Agency logo and colour (CHR-32), from their own function so this page
// keeps working, unbranded, if that migration isn't applied yet.
async function fetchBranding(token: string): Promise<Branding> {
  const { data, error } = await anonClient().rpc("public_fact_sheet_branding", { p_qr_token: token });
  const b = (error ? null : data) as { logo_path: string | null; color: string | null } | null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
  return {
    logoUrl: isLogoPath(b?.logo_path) ? `${base}/storage/v1/object/public/${LOGO_BUCKET}/${b.logo_path}` : null,
    color: usableBrandColor(b?.color),
  };
}

export const metadata = { title: "Property fact sheet · Know My Home" };

// The public fact sheet behind the open-home QR code. Printing this page
// (Save as PDF) gives the A4 handout; the QR on it points back here.
export default async function FactSheet({ params }: PageProps<"/f/[token]">) {
  const { token } = await params;
  const [{ data }, branding] = await Promise.all([
    anonClient().rpc("public_fact_sheet", { p_qr_token: token }),
    fetchBranding(token).catch((): Branding => ({ logoUrl: null, color: null })),
  ]);
  const sheet = data as Sheet | null;

  if (!sheet) {
    return (
      <main className="page stack">
        <LogoMark />
        <h1>This fact sheet isn&apos;t available</h1>
        <p className="muted">It may not be signed off yet, or the link may be wrong. Ask the agent for a new one.</p>
      </main>
    );
  }

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${host}/f/${token}`;
  const qrSvg = await QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#1c2420", light: "#00000000" } });

  const answers: Record<string, Answer> = Object.fromEntries(sheet.facts.map((f) => [f.field_key, f]));
  const sections = sectionsFor(sheet.property_type);
  const confirmed = sheet.last_confirmed_at
    ? new Date(sheet.last_confirmed_at).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <main className="page">
      <div
        className={`sheet-head stack${branding.color ? " branded" : ""}`}
        style={branding.color ? { borderBottomColor: branding.color } : undefined}
      >
        {branding.logoUrl && (
          // Always an <img>, never inlined: an SVG logo can't run anything this way.
          // eslint-disable-next-line @next/next/no-img-element
          <img className="agency-logo" src={branding.logoUrl} alt={sheet.agency_name ? `${sheet.agency_name} logo` : "Agency logo"} />
        )}
        <div className="credit">
          <LogoMark size={20} />
          <span>Property fact sheet</span>
        </div>
        <h1>{sheet.address_line}</h1>
        <p className="muted">{[sheet.suburb, sheet.city].filter(Boolean).join(", ")}</p>
        <p className="small muted">
          Checked and signed off by {sheet.agent_name}
          {sheet.agency_name ? `, ${sheet.agency_name}` : ""}
          {sheet.agent_licence ? ` (licence ${sheet.agent_licence})` : ""}
          {confirmed ? `. Last confirmed ${confirmed}.` : "."}
        </p>
        {sheet.has_pending_review && (
          <p className="notice" role="note">
            The vendor has sent an update that the agent hasn&apos;t checked yet. The facts below are the last version
            the agent confirmed{confirmed ? `, on ${confirmed}` : ""}. Ask the agent if anything has changed.
          </p>
        )}
      </div>

      {sheet.hazard_note && (
        <div className="hazard" role="note">
          <div>
            <strong>Disclosed by the agent</strong>
            <p style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{sheet.hazard_note}</p>
          </div>
        </div>
      )}

      {sheet.linz_title_ref && (
        <>
          <h2 className="section-title">Title</h2>
          <div className="fact">
            <span className="flabel">Title reference</span>
            <span className="fvalue">
              <strong>{sheet.linz_title_ref}</strong>
              <span className="tag record"><i />Public record</span>
            </span>
          </div>
        </>
      )}

      {sections.map((s) => {
        const qs = s.questions.filter((q) => isVisible(q, answers));
        if (qs.length === 0) return null;
        return (
          <section key={s.id}>
            <h2 className="section-title">{s.title}</h2>
            {qs.map((q) => {
              const a = answers[q.key];
              const known = a && !a.not_sure && (a.value ?? "").trim() !== "";
              return (
                <div className="fact" key={q.key}>
                  <span className="flabel">{QUESTION_BY_KEY[q.key]?.factLabel ?? q.key}</span>
                  <span className="fvalue">
                    {known ? <strong>{a!.value}</strong> : <span className="unknown">Not known</span>}
                    {known && (
                      <span className={`tag ${sourceLabel(a!) === "Confirmed by agent" ? "agent" : ""}`}>
                        <i />
                        {sourceLabel(a!)}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </section>
        );
      })}

      <hr className="rule" style={{ marginTop: 32 }} />
      <div className="qr">
        <span dangerouslySetInnerHTML={{ __html: qrSvg }} aria-label="QR code for this fact sheet" />
        <p className="small muted">Scan to open this fact sheet on your phone, always the latest signed-off version.</p>
      </div>
      <p className="disclaimer">
        This fact sheet records what the vendor has stated and what the agent has checked, as labelled beside each fact.
        &ldquo;Not known&rdquo; means the vendor wasn&apos;t sure and it hasn&apos;t been confirmed. It is not a building
        inspection. Buyers should get their own builder&apos;s report and a LIM from the council before committing.
      </p>
      <div className="credit" style={{ marginTop: 20 }}>
        <LogoMark size={16} />
        <span>Made with Know My Home</span>
      </div>

      <div className="no-print" style={{ marginTop: 32 }}>
        <PrintButton />
      </div>
    </main>
  );
}
