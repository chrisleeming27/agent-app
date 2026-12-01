"use client";

// Vendor uploads (CHR-29): photos, plans and documents such as consents, a
// builder's report or the LIM. Files go to a private bucket; only the agent
// sees them, and the agent alone decides which photos and plans buyers see.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";

import { friendlyError } from "@/lib/supabase/anon";
import { DOC_TYPES, DOC_TYPE_LABEL, formatSize, makeThumbnail, mimeOf, uploadProblem } from "@/lib/uploads";

type Doc = {
  id: string;
  doc_type: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  removal_requested: boolean;
};

const BUCKET = "listing-documents";

export function Documents({ supabase, token, afterSignOff }: { supabase: SupabaseClient; token: string; afterSignOff: boolean }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [docType, setDocType] = useState("photo");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("vendor_documents", { p_token: token });
    if (error) return setProblem(friendlyError(error.message));
    setDocs(data as Doc[]);
  }, [supabase, token]);

  useEffect(() => {
    // load() only sets state after awaiting the RPC, so nothing is set
    // synchronously here; the rule can't see through the async callback.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function uploadOne(file: File): Promise<string | null> {
    const bad = uploadProblem(file);
    if (bad) return bad;
    const mime = mimeOf(file)!;
    const thumb = docType === "photo" || docType === "plans" ? await makeThumbnail(file) : null;
    const { data: slot, error: e1 } = await supabase.rpc("vendor_begin_upload", {
      p_token: token,
      p_doc_type: docType,
      p_name: file.name,
      p_mime: mime,
      p_size: file.size,
      p_with_thumb: !!thumb,
    });
    if (e1 || !slot) return friendlyError(e1?.message);
    const { id, path, thumb_path } = slot as { id: string; path: string; thumb_path: string | null };
    const { error: e2 } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false });
    if (e2) return `"${file.name}" didn't upload. Check your connection and try again.`;
    if (thumb && thumb_path) {
      // A missing preview isn't fatal: the agent still gets the full file.
      await supabase.storage.from(BUCKET).upload(thumb_path, thumb, { contentType: "image/jpeg", upsert: false });
    }
    const { error: e3 } = await supabase.rpc("vendor_finish_upload", { p_token: token, p_id: id });
    if (e3) return `"${file.name}" didn't finish uploading. Try again.`;
    return null;
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setProblem(null);
    const problems: string[] = [];
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      setBusy(list.length > 1 ? `Uploading ${i + 1} of ${list.length}…` : "Uploading…");
      const p = await uploadOne(list[i]);
      if (p) problems.push(p);
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    if (problems.length) setProblem(problems.join(" "));
    load();
  }

  async function remove(doc: Doc) {
    setProblem(null);
    setBusy("Removing…");
    const { error } = await supabase.rpc("vendor_remove_document", { p_token: token, p_id: doc.id });
    setBusy(null);
    if (error) return setProblem(friendlyError(error.message));
    load();
  }

  return (
    <div>
      <p className="small muted" style={{ marginTop: 8 }}>
        Photos of the house, floor plans, and any paperwork you have: building consents, a builder&apos;s report, the
        LIM, warranties. Only your agent sees these. They choose which photos and plans go on the fact sheet. Skip
        this if you have nothing handy.
      </p>

      <div className="question">
        <span className="qlabel" id="doc-type">What are you adding?</span>
        <div className="chips" role="group" aria-labelledby="doc-type">
          {DOC_TYPES.map((t) => (
            <button key={t.value} type="button" className="chip" aria-pressed={docType === t.value} onClick={() => setDocType(t.value)}>
              {t.label}
            </button>
          ))}
        </div>
        <label className="btn btn-secondary upload-btn" style={{ marginTop: 16 }} aria-disabled={!!busy}>
          <input
            ref={input}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/heic,image/heif,application/pdf,.heic,.heif"
            disabled={!!busy}
            onChange={(e) => onFiles(e.target.files)}
          />
          {busy ?? "Choose files"}
        </label>
        <p className="caption muted" style={{ marginTop: 8 }}>JPG, PNG, HEIC or PDF, up to 20 MB each.</p>
        {problem && <p className="notice" role="alert" style={{ marginTop: 12 }}>{problem}</p>}
      </div>

      <h2 className="section-title" style={{ fontSize: 20 }}>Added so far</h2>
      {docs === null ? (
        <p className="small muted">Loading…</p>
      ) : docs.length === 0 ? (
        <p className="small muted">Nothing yet.</p>
      ) : (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d.id}>
              <span className="doc-name">
                <strong>{d.original_name}</strong>
                <span className="caption muted">
                  {DOC_TYPE_LABEL[d.doc_type] ?? d.doc_type} · {formatSize(d.size_bytes)}
                  {d.removal_requested ? " · removal waiting for your agent" : ""}
                </span>
              </span>
              {!d.removal_requested && (
                <button type="button" className="linkish small" disabled={!!busy} onClick={() => remove(d)} aria-label={`Remove ${d.original_name}`}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {afterSignOff && docs && docs.length > 0 && (
        <p className="caption muted" style={{ marginTop: 8 }}>
          Your agent has signed off already. Anything you add or remove goes to them to check first.
        </p>
      )}
    </div>
  );
}
