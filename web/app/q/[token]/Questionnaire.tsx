"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LogoMark } from "@/components/LogoMark";
import { Documents } from "./Documents";
import { anonClient, friendlyError } from "@/lib/supabase/anon";
import {
  type Answer,
  type Question,
  isVisible,
  sectionsFor,
} from "@/lib/shared/questions";
import { type LinzEstate, type LinzTitle, listingTitleKind } from "@/lib/shared/linz";

type Listing = {
  address_line: string;
  suburb: string | null;
  city: string;
  property_type: string | null;
  status: string;
  vendor_name: string | null;
  vendor_confirmed_at: string | null;
  agent_name: string;
  agency_name: string | null;
  answers: Answer[];
  pending_count?: number;
  // CHR-52: just enough of the LINZ title to decide which questions apply.
  // Null when the listing isn't matched to LINZ. Never shown to the vendor.
  linz_title?: { titles: LinzTitle[]; estates: LinzEstate[] } | null;
};

type Answers = Record<string, Answer | undefined>;

export function Questionnaire({ token }: { token: string }) {
  const supabase = useMemo(() => anonClient(), []);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Expired, or cancelled by the agent (both raise link_expired): a plain
  // page, not an error.
  const [inactive, setInactive] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(-1); // -1 = intro, DOCS = photos and documents, CONFIRM = check and send, +1 = done
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingUnsure, setConfirmingUnsure] = useState<string | null>(null);
  const [truthful, setTruthful] = useState(false);
  // Moving between steps swaps the whole page, so put focus on the new heading:
  // screen readers then announce where the vendor is, and Tab starts from the top.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const movedRef = useRef(false);
  useEffect(() => {
    if (!movedRef.current) return;
    headingRef.current?.focus();
  }, [step]);
  const go = useCallback((to: number | ((s: number) => number)) => {
    movedRef.current = true;
    setStep(to);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    supabase.rpc("vendor_open", { p_token: token }).then(({ data, error }) => {
      if (error?.message?.includes("link_expired")) return setInactive(true);
      if (error) return setLoadError(friendlyError(error.message));
      const l = data as Listing;
      setListing(l);
      setAnswers(Object.fromEntries(l.answers.map((a) => [a.field_key, a])));
    });
  }, [supabase, token]);

  const titleKind = useMemo(() => listingTitleKind(listing?.linz_title), [listing?.linz_title]);
  const sections = useMemo(() => sectionsFor(listing?.property_type, titleKind), [listing?.property_type, titleKind]);
  // Steps: -1 intro, 0..n-1 question sections, then photos & documents, then confirm, then done.
  const DOCS = sections.length;
  const CONFIRM = sections.length + 1;
  const totalSteps = sections.length + 1;
  // After sign-off the vendor can still change answers; changes go to the agent
  // to approve, and buyers keep seeing the approved version meanwhile.
  const afterSignOff = listing?.status === "published";

  const set = useCallback((key: string, patch: Partial<Answer>) => {
    setAnswers((prev) => ({
      ...prev,
      [key]: { field_key: key, value: null, not_sure: false, ...prev[key], ...patch },
    }));
  }, []);

  function chooseUnsure(q: Question) {
    if (q.significant) {
      // Spec: a short "are you sure?" before accepting "not sure" on a
      // significant question, so vendors don't skip it by accident.
      setConfirmingUnsure(q.key);
    } else {
      set(q.key, { value: null, not_sure: true, not_sure_confirmed: false });
    }
  }

  async function saveSection(index: number) {
    const keys = sections[index].questions.map((q) => q.key);
    const payload = keys
      .map((k) => answers[k])
      .filter((a): a is Answer => !!a && (a.not_sure || (a.value ?? "").trim() !== ""))
      .map((a) => ({ field_key: a.field_key, value: a.value, not_sure: a.not_sure, not_sure_confirmed: !!a.not_sure_confirmed }));
    if (payload.length === 0) return true;
    const { error } = await supabase.rpc("vendor_save", { p_token: token, p_answers: payload });
    if (error) {
      setSaveError(friendlyError(error.message));
      return false;
    }
    return true;
  }

  // Catch two things found in testing: an impossible build year, and a "Yes"
  // to a defect/claim/leak question with nothing said about it.
  function validateSection(index: number): string | null {
    for (const q of sections[index].questions) {
      if (!isVisible(q, answers)) continue;
      const a = answers[q.key];
      if (q.kind === "year" && a && !a.not_sure && (a.value ?? "").trim() !== "") {
        const y = Number(a.value);
        if (!(y >= 1840 && y <= new Date().getFullYear())) {
          return `"${q.label}" needs a year between 1840 and ${new Date().getFullYear()}. Choose "Not sure" if you don't know.`;
        }
      }
      if (q.kind === "longtext" && q.showIf) {
        const detail = answers[q.key];
        const empty = !detail || (!detail.not_sure && (detail.value ?? "").trim() === "");
        if (empty) {
          return `You said Yes to an earlier question, so please add a line or two on "${q.label}". Buyers and your agent need this to be on the record.`;
        }
      }
    }
    return null;
  }

  async function next() {
    setSaveError(null);
    setConfirmingUnsure(null);
    if (step >= 0 && step < sections.length) {
      const problem = validateSection(step);
      if (problem) {
        setSaveError(problem);
        return;
      }
      setSaving(true);
      const ok = await saveSection(step);
      setSaving(false);
      if (!ok) return;
    }
    go((s) => s + 1);
  }

  async function submit(blankQs: Question[] = []) {
    if (!truthful) {
      setSaveError("Tick the box above to confirm your answers are true, then send.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    // Anything left blank goes to the agent as "not sure", so it's flagged for
    // follow-up and prints as "Not known" rather than silently missing.
    if (blankQs.length > 0) {
      const { error: blankError } = await supabase.rpc("vendor_save", {
        p_token: token,
        p_answers: blankQs.map((q) => ({ field_key: q.key, value: null, not_sure: true, not_sure_confirmed: false })),
      });
      if (blankError) {
        setSaving(false);
        return setSaveError(friendlyError(blankError.message));
      }
    }
    const { error } = await supabase.rpc("vendor_submit", { p_token: token });
    setSaving(false);
    if (error) return setSaveError(friendlyError(error.message));
    go(CONFIRM + 1);
  }

  if (inactive) {
    return (
      <main className="page stack">
        <LogoMark />
        <h1>This link is no longer active.</h1>
        <p>Ask your agent for a new one.</p>
        <p className="muted">Any answers you saved are kept.</p>
      </main>
    );
  }
  if (loadError) {
    return (
      <main className="page stack">
        <LogoMark />
        <h1>We couldn&apos;t open this questionnaire</h1>
        <p className="muted">{loadError}</p>
      </main>
    );
  }
  if (!listing) {
    return (
      <main className="page">
        <p className="muted">Opening your questionnaire…</p>
      </main>
    );
  }

  const address = [listing.address_line, listing.suburb, listing.city].filter(Boolean).join(", ");
  const firstName = listing.vendor_name?.split(" ")[0];

  // ------------------------------------------------------------ intro
  if (step === -1) {
    return (
      <main className="page">
        <div className="stack">
          <LogoMark size={32} />
          <p className="small muted">{address}</p>
          <h1 ref={headingRef} tabIndex={-1}>{firstName ? `Kia ora ${firstName}, tell us about your home` : "Tell us about your home"}</h1>
          <p className="muted">
            {listing.agent_name}
            {listing.agency_name ? ` from ${listing.agency_name}` : ""} has asked you to fill this in. It takes about 15
            minutes. Your answers become a fact sheet buyers can read at the open home, once your agent has checked
            them.
          </p>
          <p className="muted">
            &ldquo;Not sure&rdquo; is a fine answer to anything. Please don&apos;t guess. Your progress saves as you go,
            so you can come back to this link later.
          </p>
          {afterSignOff && (
            <p className="notice">
              Your agent has already signed off these answers. You can still change one if something&apos;s wrong or
              has changed. {listing.agent_name} will check your change before buyers see it.
              {listing.pending_count ? ` You have ${listing.pending_count} ${listing.pending_count === 1 ? "change" : "changes"} waiting for them.` : ""}
            </p>
          )}
        </div>
        <div className="bar no-print">
          <div className="bar-inner">
            <button className="btn btn-primary" onClick={next}>
              {listing.answers.length > 0 ? "Carry on where I left off" : "Start"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ------------------------------------------------------------ done
  if (step > CONFIRM) {
    return (
      <main className="page stack">
        <LogoMark size={32} />
        <h1 ref={headingRef} tabIndex={-1}>Thanks, that&apos;s everything</h1>
        <p className="muted">
          {afterSignOff
            ? `Any changes you made are with ${listing.agent_name} to check. Buyers keep seeing the approved fact sheet until they do.`
            : `Your answers are with ${listing.agent_name}. They'll check them against the public record before anything is shared with buyers.`}{" "}
          You can open this link again if you remember something.
        </p>
      </main>
    );
  }

  // ------------------------------------------------------------ photos & documents
  if (step === DOCS) {
    return (
      <main className="page">
        <div className="small muted" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span>Step {DOCS + 1} of {totalSteps} · Photos and documents</span>
          <span>{listing.address_line}</span>
        </div>
        <div className="progress" aria-hidden="true">
          <div style={{ width: `${((DOCS + 1) / (totalSteps + 1)) * 100}%` }} />
        </div>
        <h1 ref={headingRef} tabIndex={-1} style={{ marginTop: 20 }}>Photos and documents</h1>
        <Documents supabase={supabase} token={token} afterSignOff={afterSignOff} />
        <div className="bar no-print">
          <div className="bar-inner">
            <button className="btn btn-secondary" onClick={() => go((s) => s - 1)}>Back</button>
            <button className="btn btn-primary" onClick={next}>Continue</button>
          </div>
        </div>
      </main>
    );
  }

  // ------------------------------------------------------------ confirm
  if (step === CONFIRM) {
    const unsure = sections.flatMap((s) => s.questions).filter((q) => answers[q.key]?.not_sure);
    const blank = sections.flatMap((sec, si) =>
      sec.questions
        .filter((q) => isVisible(q, answers) && !answers[q.key]?.not_sure && !(answers[q.key]?.value ?? "").trim())
        .map((q) => ({ q, si }))
    );
    return (
      <main className="page">
        <div className="stack">
          <p className="small muted">{address}</p>
          <h1 ref={headingRef} tabIndex={-1}>Check and send to your agent</h1>
          {afterSignOff && (
            <p className="notice" role="status">
              Your agent has already signed off this fact sheet. Any answers you changed will go to them to check, and
              buyers keep seeing the approved version until they do.
            </p>
          )}
          {unsure.length > 0 && <p className="muted">You marked {unsure.length} as not sure. Your agent will follow those up.</p>}
          {blank.length > 0 && !afterSignOff && (
            <div className="stack" style={{ gap: 8 }}>
              <p className="muted">
                {blank.length === 1 ? "This question is" : `These ${blank.length} questions are`} still blank. Tap one
                to answer it, or send as is and {blank.length === 1 ? "it" : "they"} will go to your agent as
                &ldquo;not sure&rdquo;.
              </p>
              <ul className="blank-list">
                {blank.map(({ q, si }) => (
                  <li key={q.key}>
                    <button type="button" className="linkish" onClick={() => go(si)}>
                      {q.label}
                    </button>
                    <span className="small muted"> · {sections[si].title}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="check" style={{ marginTop: 24 }}>
            <input type="checkbox" checked={truthful} onChange={(e) => setTruthful(e.target.checked)} />
            <span>My answers are true to the best of my knowledge.</span>
          </label>
          {saveError && <p className="notice" role="alert">{saveError}</p>}
        </div>
        <div className="bar no-print">
          <div className="bar-inner">
            <button className="btn btn-secondary" onClick={() => go((s) => s - 1)}>Back</button>
            <button className="btn btn-primary" disabled={saving} onClick={() => submit(afterSignOff ? [] : blank.map((b) => b.q))}>
              {saving ? "Sending…" : afterSignOff ? "Send my changes" : "Send to my agent"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ------------------------------------------------------------ a section
  const section = sections[step];
  return (
    <main className="page">
      <div className="small muted" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" className="linkish" aria-label="Back to the start" title="Back to the start"
            onClick={() => go(-1)} style={{ lineHeight: 0 }}>
            <LogoMark size={22} />
          </button>
          Step {step + 1} of {totalSteps} · {section.title}
        </span>
        <span>{listing.address_line}</span>
      </div>
      <div className="progress" aria-hidden="true">
        <div style={{ width: `${((step + 1) / (totalSteps + 1)) * 100}%` }} />
      </div>
      <h1 ref={headingRef} tabIndex={-1} style={{ marginTop: 20 }}>{section.title}</h1>
      {section.intro && <p className="small muted" style={{ marginTop: 8 }}>{section.intro}</p>}

      <div style={{ marginTop: 8 }}>
        {section.questions
          .filter((q) => isVisible(q, answers))
          .map((q) => (
            <QuestionField
              key={q.key}
              q={q}
              answer={answers[q.key]}
              onValue={(value) => set(q.key, { value, not_sure: false, not_sure_confirmed: false })}
              onUnsure={() => chooseUnsure(q)}
              confirming={confirmingUnsure === q.key}
              onConfirmUnsure={() => {
                set(q.key, { value: null, not_sure: true, not_sure_confirmed: true });
                setConfirmingUnsure(null);
              }}
              onCancelUnsure={() => setConfirmingUnsure(null)}
            />
          ))}
      </div>
      {saveError && <p className="notice" role="alert" style={{ marginTop: 16 }}>{saveError}</p>}

      <div className="bar no-print">
        <div className="bar-inner">
          <button className="btn btn-secondary" onClick={() => go((s) => s - 1)}>Back</button>
          <button className="btn btn-primary" disabled={saving} onClick={next}>
            {saving ? "Saving…" : "Save and continue"}
          </button>
        </div>
      </div>
    </main>
  );
}

function QuestionField(props: {
  q: Question;
  answer: Answer | undefined;
  disabled?: boolean;
  onValue: (v: string) => void;
  onUnsure: () => void;
  confirming: boolean;
  onConfirmUnsure: () => void;
  onCancelUnsure: () => void;
}) {
  const { q, answer, disabled } = props;
  const unsure = !!answer?.not_sure;
  const value = unsure ? "" : (answer?.value ?? "");
  const id = `q-${q.key}`;

  const unsureChip = (
    <button type="button" className="chip unsure" aria-pressed={unsure} disabled={disabled} onClick={props.onUnsure}>
      Not sure
    </button>
  );

  let control;
  if (q.kind === "choice" || q.kind === "yesno") {
    const options = q.kind === "yesno" ? ["No", "Yes"] : q.options ?? [];
    control = (
      <div className="chips" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o} type="button" className="chip" aria-pressed={value === o} disabled={disabled} onClick={() => props.onValue(o)}>
            {o}
          </button>
        ))}
        {unsureChip}
      </div>
    );
  } else {
    const input =
      q.kind === "longtext" ? (
        <textarea id={id + "-input"} className="input" aria-labelledby={id} placeholder={q.hint} value={value} disabled={disabled}
          onChange={(e) => props.onValue(e.target.value)} />
      ) : (
        <input id={id + "-input"} className="input" aria-labelledby={id} placeholder={q.hint} value={value} disabled={disabled}
          inputMode={q.kind === "year" ? "numeric" : undefined} maxLength={q.kind === "year" ? 4 : 400}
          onChange={(e) => props.onValue(q.kind === "year" ? e.target.value.replace(/\D/g, "") : e.target.value)} />
      );
    control = (
      <>
        {input}
        <div className="row-unsure chips" role="group" aria-labelledby={id}>{unsureChip}</div>
      </>
    );
  }

  return (
    <div className="question">
      <span className="qlabel" id={id}>{q.label}</span>
      {control}
      {props.confirming && (
        <div className="confirm" role="alert">
          This one matters to buyers. If you can find out (an old invoice, the LIM, a neighbour), it helps. Otherwise
          your agent will follow it up, and the fact sheet will say &ldquo;not known&rdquo;.
          <div className="actions">
            <button type="button" className="chip" onClick={props.onCancelUnsure}>I&apos;ll answer it</button>
            <button type="button" className="chip unsure" onClick={props.onConfirmUnsure}>Keep as not sure</button>
          </div>
        </div>
      )}
    </div>
  );
}
