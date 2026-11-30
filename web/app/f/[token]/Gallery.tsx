"use client";

// Photos and plans on the public fact sheet (CHR-47). Only what the agent chose
// at sign-off reaches this component. Tap opens full screen; swipe, arrow keys
// or the buttons move between images; Escape or Close shuts it. Plans can be
// zoomed (pinch on a phone, or the Zoom button).

import { useCallback, useEffect, useRef, useState } from "react";

export type GalleryImage = { id: string; thumb: string; full: string; name: string };

export function Gallery({ title, images, kind }: { title: string; images: GalleryImage[]; kind: "photo" | "plans" }) {
  const [open, setOpen] = useState<number | null>(null);
  if (images.length === 0) return null;
  const label = kind === "plans" ? "plan" : "photo";
  return (
    <section className={`gallery-section ${kind === "plans" ? "plans" : ""}`} aria-label={title}>
      <div className="section-note">
        <h2 className="section-title">{title}</h2>
        <span className="tag" style={{ marginTop: 32 }}><i />From vendor upload</span>
      </div>
      <div className="gallery">
        {images.map((img, i) => (
          <button key={img.id} type="button" onClick={() => setOpen(i)} aria-label={`Open ${label} ${i + 1} of ${images.length}`}>
            {/* Phone-sized preview first; the full file only loads in the viewer. */}
            {img.thumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={img.thumb} alt={`${title}: ${label} ${i + 1}`} loading={i < 3 ? "eager" : "lazy"} decoding="async" />
            ) : (
              <span className="pdf-plan">{img.name} (PDF)</span>
            )}
          </button>
        ))}
      </div>
      {open !== null && (
        <Lightbox images={images} start={open} zoomable={kind === "plans"} label={label} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

function Lightbox(props: { images: GalleryImage[]; start: number; zoomable: boolean; label: string; onClose: () => void }) {
  const { images, onClose } = props;
  const [i, setI] = useState(props.start);
  const [zoomed, setZoomed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const startX = useRef<number | null>(null);

  const go = useCallback(
    (d: number) => {
      setZoomed(false);
      setI((cur) => (cur + d + images.length) % images.length);
    },
    [images.length]
  );

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus();
    };
  }, [go, onClose]);

  const img = images[i];
  const many = images.length > 1;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`${props.label} ${i + 1} of ${images.length}`}>
      <div className="lightbox-top">
        <span aria-live="polite">
          {i + 1} of {images.length}
        </span>
        <span style={{ display: "flex", gap: 8 }}>
          {props.zoomable && (
            <button type="button" onClick={() => setZoomed((z) => !z)} aria-pressed={zoomed}>
              {zoomed ? "Fit" : "Zoom"}
            </button>
          )}
          <button ref={closeRef} type="button" onClick={onClose}>
            Close
          </button>
        </span>
      </div>
      <div
        className={`lightbox-stage ${zoomed ? "zoomed" : ""}`}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" && e.isPrimary) startX.current = e.clientX;
        }}
        onPointerUp={(e) => {
          // A swipe only when not zoomed and with one finger, so pinch-zoom still works.
          if (startX.current === null || zoomed || !many) return;
          const dx = e.clientX - startX.current;
          startX.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
        onPointerCancel={() => (startX.current = null)}
      >
        {img.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={img.id} src={img.full} alt={`${props.label} ${i + 1} of ${images.length}`} />
        ) : (
          <iframe key={img.id} src={img.full} title={img.name} style={{ width: "100%", height: "100%", border: 0, background: "#fff" }} />
        )}
      </div>
      {many && (
        <div className="lightbox-nav">
          <button type="button" onClick={() => go(-1)} aria-label={`Previous ${props.label}`}>
            ← Previous
          </button>
          <button type="button" onClick={() => go(1)} aria-label={`Next ${props.label}`}>
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
