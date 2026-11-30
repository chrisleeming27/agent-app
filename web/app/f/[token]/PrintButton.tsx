"use client";

import { useEffect } from "react";

import { recordPdfDownload } from "./FactSheetEvents";

function openAll() {
  document.querySelectorAll("details.fold").forEach((d) => d.setAttribute("open", ""));
}

export function PrintButton({ token }: { token: string }) {
  return (
    <button
      className="btn btn-secondary"
      style={{ width: "100%" }}
      onClick={() => {
        openAll();
        recordPdfDownload(token);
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
