"use client";

import { useEffect } from "react";

import { countEvent, markAgentFromUrl } from "./viewCount";

function openAll() {
  document.querySelectorAll("details.fold").forEach((d) => d.setAttribute("open", ""));
}

export function PrintButton({ token }: { token: string }) {
  return (
    <button
      className="btn btn-secondary"
      style={{ width: "100%" }}
      onClick={() => {
        countEvent(token, "pdf");
        openAll();
        window.print();
      }}
    >
      Print open-home sheet
    </button>
  );
}

// Sections fold open and closed on screen, but the PDF and any printout show
// everything: open every section before the browser prints, however it's started.
export function ExpandForPrint() {
  useEffect(() => {
    window.addEventListener("beforeprint", openAll);
    return () => window.removeEventListener("beforeprint", openAll);
  }, []);
  return null;
}

// CHR-36: one view per page load (and the server drops repeats from this
// browser within 30 minutes). Not counted when the agent opened it.
const counted = new Set<string>();
export function CountView({ token }: { token: string }) {
  useEffect(() => {
    const agent = markAgentFromUrl(token);
    if (agent || counted.has(token)) return;
    counted.add(token);
    countEvent(token, "view");
  }, [token]);
  return null;
}
