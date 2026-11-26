"use client";

export function PrintButton() {
  return (
    <button className="btn btn-secondary" style={{ width: "100%" }} onClick={() => window.print()}>
      Download PDF
    </button>
  );
}
