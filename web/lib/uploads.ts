// Shared rules for vendor uploads (CHR-29). The database enforces the same
// limits; these give the vendor a plain message before anything is sent.

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const DOC_TYPES: { value: string; label: string }[] = [
  { value: "photo", label: "Photo of the house" },
  { value: "plans", label: "Floor plan or house plans" },
  { value: "consent", label: "Building consent or code compliance certificate" },
  { value: "builders_report", label: "Builder's report" },
  { value: "lim", label: "LIM report" },
  { value: "warranty", label: "Warranty or guarantee" },
  { value: "other", label: "Something else" },
];

export const DOC_TYPE_LABEL: Record<string, string> = {
  photo: "Photo",
  plans: "Plans",
  consent: "Consent",
  builders_report: "Builder's report",
  lim: "LIM",
  warranty: "Warranty",
  other: "Other",
};

const BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
};

/** The file's type, falling back to its extension (some browsers report HEIC as ""). */
export function mimeOf(file: File): string | null {
  const t = file.type.toLowerCase();
  if (Object.values(BY_EXT).includes(t)) return t;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXT[ext] ?? null;
}

export function uploadProblem(file: File): string | null {
  if (!mimeOf(file)) return `"${file.name}" isn't a photo or PDF. Upload a JPG, PNG, HEIC or PDF.`;
  if (file.size > MAX_UPLOAD_BYTES) return `"${file.name}" is over 20 MB. Try a smaller photo, or a PDF with fewer pages.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  return null;
}

/** A phone-sized JPEG preview of a photo, so fact sheets load quickly. Null if the browser can't read it (e.g. HEIC on Chrome). */
export async function makeThumbnail(file: File, maxSide = 720): Promise<Blob | null> {
  const mime = mimeOf(file);
  if (mime !== "image/jpeg" && mime !== "image/png") return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.8));
  } catch {
    return null;
  }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
