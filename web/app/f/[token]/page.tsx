import { headers } from "next/headers";
import QRCode from "qrcode";

import { LogoMark } from "@/components/LogoMark";
import { anonClient } from "@/lib/supabase/anon";
import { LOGO_BUCKET, isLogoPath, usableBrandColor } from "@/lib/shared/branding";
import { type Answer, QUESTION_BY_KEY, isVisible, sectionsFor, sourceLabel } from "@/lib/shared/questions";
import { AERIAL_CREDIT, type LinzData, aerialUrl, linzRows } from "@/lib/shared/linz";
import { PROVIDER_KINDS, type PublicProvider, benefitDisclosure, safeWebsite, telHref } from "@/lib/shared/providers";
import { Gallery, type GalleryImage } from "./Gallery";
import type { Neighbourhood as NeighbourhoodData } from "@/lib/shared/neighbourhood";
import { Neighbourhood } from "./Neighbourhood";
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
  // CHR-31: the numbered sign-off this page shows. Absent until the
  // fact_sheet_versions migration is applied; the page then reads as before.
  version?: number;
  version_confirmed_at?: string;
  linz?: { data: LinzData; fetched_at: string } | null;
  images?: { id: string; doc_type: string; path: string; thumb_path: string | null; mime_type: string; name: string }[];
  neighbourhood: NeighbourhoodData | null;
};

type Branding = { logoUrl: string | null; color: string | null };

// "Next steps for buyers" (CHR-54): whether the agent left the section on for
// this listing, and their recommended providers. From its own function so the
// page still shows the general advice if that migration isn't applied yet.
type BuyerProviders = { show: boolean; providers: PublicProvider[] };

async function fetchProviders(token: string): Promise<BuyerProviders> {
  const { data, error } = await anonClient().rpc("public_fact_sheet_providers", { p_qr_token: token });
  const p = (error ? null : data) as Partial<BuyerProviders> | null;
  return { show: p?.show !== false, providers: Array.isArray(p?.providers) ? p.providers : [] };
}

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
  const [{ data }, branding, buyer] = await Promise.all([
    anonClient().rpc("public_fact_sheet", { p_qr_token: token }),
    fetchBranding(token).catch((): Branding => ({ logoUrl: null, color: null })),
    fetchProviders(token).catch((): BuyerProviders => ({ show: true, providers: [] })),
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

  // Only photos and plans the agent published are readable by buyers; sign them for an hour.
  const anon = anonClient();
  const signed = async (path: string) => (await anon.storage.from("listing-documents").createSignedUrl(path, 3600)).data?.signedUrl ?? "";
  const toGallery = async (kind: string): Promise<GalleryImage[]> =>
    (
      await Promise.all(
        (sheet.images ?? [])
          .filter((i) => i.doc_type === kind)
          .map(async (i) => ({
            id: i.id,
            name: i.name,
            full: await signed(i.path),
            thumb: i.mime_type === "application/pdf" ? "" : await signed(i.thumb_path ?? i.path),
          }))
      )
    ).filter((i) => i.full);
  const photos = await toGallery("photo");
  const plans = await toGallery("plans");
  const publicRows = sheet.linz ? linzRows(sheet.linz.data).filter((r) => !r.agentOnly) : [];

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${host}/f/${token}`;
  const qrSvg = await QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#1c2420", light: "#00000000" } });

  const answers: Record<string, Answer> = Object.fromEntries(sheet.facts.map((f) => [f.field_key, f]));
  const sections = sectionsFor(sheet.property_type);
  const linzByKey = Object.fromEntries(publicRows.map((r) => [r.key, r.value]));
  const vendorRow = (key: string) => {
    const a = answers[key];
    const known = a && !a.not_sure && (a.value ?? "").trim() !== "";
    return { label: QUESTION_BY_KEY[key]?.factLabel ?? key, value: known ? a!.value! : null, tag: known ? sourceLabel(a!) : "" };
  };
  const summary = [
    ...(["title_type", "land_area", "footprint"] as const)
      .filter((k) => linzByKey[k])
      .map((k) => ({ label: publicRows.find((r) => r.key === k)!.label, value: linzByKey[k], tag: "Public record" })),
    ...["year_built", "cladding", "roof_material", "heating"].filter((k) => QUESTION_BY_KEY[k]).map(vendorRow),
  ];
  const confirmed = sheet.last_confirmed_at
    ? new Date(sheet.last_confirmed_at).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" })
    : null;
  const versionDate = sheet.version_confirmed_at
    ? new Date(sheet.version_confirmed_at).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" })
    : confirmed;

  return (
    <main className="page">
      <div
        className={`sheet-head stack${branding.color ? " branded" : ""}`}
        style={branding.color ? { borderBottomColor: branding.color } : undefined}
      >
        {/* Letterhead row: our credit on the left, the agency's logo on the right. */}
        <div className="sheet-top">
          <div className="credit">
            <LogoMark size={20} />
            <span>Property fact sheet</span>
          </div>
          {branding.logoUrl && (
            // Always an <img>, never inlined: an SVG logo can't run anything this way.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="agency-logo" src={branding.logoUrl} alt={sheet.agency_name ? `${sheet.agency_name} logo` : "Agency logo"} />
          )}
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

      {/* Printed, this page is a one-page open-home summary (below) with a QR
          code; on screen, everything. Buyers only ever see one set of facts. */}
      <section className="print-only print-summary" aria-hidden="true">
        <h2 className="section-title">Key facts</h2>
        {summary.map((r) => (
          <div className="fact" key={r.label}>
            <span className="flabel">{r.label}</span>
            <span className="fvalue">
              {r.value ? <strong>{r.value}</strong> : <span className="unknown">Not known</span>}
              {r.value && <span className={`tag ${r.tag === "Public record" ? "record" : r.tag === "Confirmed by agent" ? "agent" : ""}`}><i />{r.tag}</span>}
            </span>
          </div>
        ))}
      </section>

      <div className="screen-only">
      <Gallery title="Photos" images={photos} kind="photo" />

      {sheet.linz?.data.location && (
        <section className="aerial">
          <h2 className="section-title">From above</h2>
          <div className="aerial-frame">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={aerialUrl(sheet.linz.data.location.lat, sheet.linz.data.location.lng)} alt={`Aerial photo of ${sheet.address_line}`} loading="lazy" />
            <span className="aerial-pin" aria-hidden="true" />
          </div>
          <p className="small muted" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="tag record"><i />Public record</span>
            {AERIAL_CREDIT}
          </p>
        </section>
      )}

      {publicRows.length > 0 ? (
        <section>
          <h2 className="section-title">Title and land</h2>
          {publicRows.map((r) => (
            <div className="fact" key={r.key}>
              <span className="flabel">{r.label}</span>
              <span className="fvalue">
                <strong>{r.value}</strong>
                {r.note && <span className="small muted">{r.note}</span>}
                <span className="tag record"><i />Public record</span>
              </span>
            </div>
          ))}
        </section>
      ) : (
        sheet.linz_title_ref && (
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
        )
      )}

      {sections.map((s) => {
        const qs = s.questions.filter((q) => isVisible(q, answers));
        if (qs.length === 0) return null;
        return (
          <details key={s.id} className="fold section-fold" open>
            <summary>
              <h2 className="section-title">{s.title}</h2>
            </summary>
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
          </details>
        );
      })}

      {sheet.neighbourhood && (
        <details className="fold section-fold" open>
          <summary>
            <h2 className="section-title">Neighbourhood</h2>
          </summary>
          <Neighbourhood
            n={sheet.neighbourhood}
            address={[sheet.address_line, sheet.suburb, sheet.city].filter(Boolean).join(", ")}
          />
        </details>
      )}

      <Gallery title="Floor plans and site plans" images={plans} kind="plans" />

      {buyer.show && (
        <NextSteps
          providers={buyer.providers}
          hazard={!!sheet.hazard_note}
          agentName={sheet.agent_name}
          agencyName={sheet.agency_name}
        />
      )}
      </div>

      <hr className="rule" style={{ marginTop: 32 }} />
      <div className="qr">
        <span role="img" aria-label="QR code for this fact sheet" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        <p className="small muted">
          <span className="print-only"><strong>Scan for the full fact sheet:</strong> photos, plans, every answer and the neighbourhood. </span>
          Scan to open this fact sheet on your phone, always the latest signed-off version.
        </p>
      </div>
      <p className="disclaimer">
        This fact sheet records what the vendor has stated and what the agent has checked, as labelled beside each fact.
        &ldquo;Not known&rdquo; means the vendor wasn&apos;t sure and it hasn&apos;t been confirmed. It is not a building
        inspection. Buyers should get their own builder&apos;s report and a LIM from the council before committing.
      </p>
      {sheet.version ? (
        <p className="small muted" style={{ marginTop: 20 }}>
          Version {sheet.version}
          {versionDate ? ` · confirmed ${versionDate}` : ""}
        </p>
      ) : null}
      <div className="credit" style={{ marginTop: sheet.version ? 8 : 20 }}>
        <LogoMark size={16} />
        <span>Made with Know My Home</span>
      </div>

      <div className="no-print" style={{ marginTop: 32 }}>
        <PrintButton />
      </div>
    </main>
  );
}

// Screen only (inside .screen-only): never on the printed open-home sheet.
function NextSteps({ providers, hazard, agentName, agencyName }: { providers: PublicProvider[]; hazard: boolean; agentName: string; agencyName: string | null }) {
  return (
    <details className="fold section-fold next-steps" open>
      <summary>
        <h2 className="section-title">Next steps for buyers</h2>
      </summary>
      <p className="small muted" style={{ marginTop: 4 }}>
        Before you make an offer, get your own building inspection and talk to a property lawyer or conveyancer.
        {hazard ? " The agent has disclosed something about this property above, so an inspection matters even more." : ""}
      </p>
      <p className="small next-steps-choice">You can choose any building inspector or lawyer you like.</p>
      {providers.length > 0 && (
        <>
          <p className="small muted">
            Suggested by {agentName}, the listing agent. Not endorsed by the vendor.
          </p>
          {PROVIDER_KINDS.map((k) => (
            <ProviderList
              key={k.value}
              title={k.plural}
              items={providers.filter((p) => p.kind === k.value)}
              agentName={agentName}
              agencyName={agencyName}
            />
          ))}
        </>
      )}
    </details>
  );
}

function ProviderList({ title, items, agentName, agencyName }: { title: string; items: PublicProvider[]; agentName: string; agencyName: string | null }) {
  if (items.length === 0) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 className="provider-group">{title}</h3>
      {items.map((p, i) => {
        const tel = telHref(p.phone);
        const web = safeWebsite(p.website);
        const disclosure = benefitDisclosure(p, agentName, agencyName);
        return (
          <div className="fact provider" key={`${p.name}-${i}`}>
            <span className="flabel">
              <strong className="provider-name">{p.name}</strong>
              {p.details && <span className="small muted">{p.details}</span>}
              {tel && <span className="small muted">{p.phone}</span>}
              {disclosure && <span className="small provider-disclosure">{disclosure}</span>}
            </span>
            <span className="fvalue provider-actions">
              {tel && (
                <a className="btn btn-secondary provider-btn" href={tel} aria-label={`Call ${p.name}`}>
                  Call
                </a>
              )}
              {web && (
                <a className="btn btn-secondary provider-btn" href={web} target="_blank" rel="noopener noreferrer" aria-label={`${p.name} website (opens in a new tab)`}>
                  Website
                </a>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
