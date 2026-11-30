"use client";

import { useEffect } from "react";

function openAll() {
  document.querySelectorAll("details.fold").forEach((d) => d.setAttribute("open", ""));
}

export function PrintButton() {
  return (
    <button
      className="btn btn-secondary"
      style={{ width: "100%" }}
      onClick={() => {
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
