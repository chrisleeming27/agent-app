// Agency branding rules (CHR-32), shared by the agent app (Branding screen)
// and the public fact sheet.
//
// Source of truth: this file. `npm run sync-shared` (repo root) copies it to
// app/src/shared/ and web/lib/shared/; don't edit those copies.
//
// The same contrast rule is enforced in the database (agent_save_branding),
// and the bucket enforces the type and size limits.

/** The fact sheet's page background, design token `surface`. */
export const PAGE_BACKGROUND = "#edeee7";
export const MIN_CONTRAST = 3;
export const LOGO_BUCKET = "agency-logos";
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
} as const;
export type LogoType = keyof typeof LOGO_TYPES;

/** "#2F4A3C", "2f4a3c" or "#2f4" → "#2f4a3c". Anything else → null. */
export function normaliseHex(input: string | null | undefined): string | null {
  const s = (input ?? "").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{3}$/.test(s)) return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  return null;
}

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG contrast ratio of a normalised hex colour against the page background. */
export function contrastWithPage(hex: string): number {
  const a = luminance(hex);
  const b = luminance(PAGE_BACKGROUND);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** A colour that is safe to draw on the fact sheet, or null (draw nothing). */
export function usableBrandColor(input: string | null | undefined): string | null {
  const hex = normaliseHex(input);
  return hex && contrastWithPage(hex) >= MIN_CONTRAST ? hex : null;
}

/** Storage object paths look like "<agency uuid>/<file name>". */
export function isLogoPath(path: string | null | undefined): path is string {
  return !!path && /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(path);
}

// Byte-wise decode is enough to scan SVG markup, and avoids relying on
// TextDecoder, which not every React Native engine has.
function asciiText(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

export function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Checks a picked logo file. `bytes` is the file content. Returns the
 * detected type, or a message for the agent saying what's wrong.
 *
 * SVGs are only ever shown through <img> (never inlined), which stops any
 * script in them running; we still refuse SVGs that carry scripts, event
 * handlers or external references, so a bad file never reaches the bucket.
 */
export function checkLogo(
  bytes: Uint8Array,
  name: string,
  mimeType?: string | null
): { ok: true; type: LogoType } | { ok: false; message: string } {
  if (bytes.length > LOGO_MAX_BYTES) {
    return { ok: false, message: `This logo is ${formatMB(bytes.length)}. Logos can be up to 2 MB.` };
  }
  if (bytes.length === 0) return { ok: false, message: "This file is empty. Choose your logo file again." };
  const ext = name.toLowerCase().split(".").pop() ?? "";
  let type: LogoType | null = null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) type = "image/png";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) type = "image/jpeg";
  else if (ext === "svg" || mimeType === "image/svg+xml") {
    const text = asciiText(bytes);
    if (/<svg[\s>]/i.test(text)) {
      if (/<script|<foreignobject|\son[a-z]+\s*=|javascript:|<iframe|<embed|<object|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|data:(?!image\/(?:png|jpe?g|gif|webp)[;,]))/i.test(text)) {
        return {
          ok: false,
          message: "This SVG contains scripts or links to other files, so it can't go on a fact sheet. Export it again as a plain SVG, or use a PNG.",
        };
      }
      type = "image/svg+xml";
    }
  }
  if (!type) return { ok: false, message: "Logos need to be a PNG, JPG or SVG file." };
  return { ok: true, type };
}
