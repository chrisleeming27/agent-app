// NZ mobile numbers only for v1 (the launch market is New Zealand).
// NZ mobiles start 02 (020, 021, 022, 027, 028, 029) and have 8–10 digits
// including the leading 0. Supabase wants E.164: +64 21 123 4567 → +64211234567.

export function toNzE164(input: string): string | null {
  let digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+64")) digits = digits.slice(3);
  else if (digits.startsWith("0064")) digits = digits.slice(4);
  else if (digits.startsWith("64") && digits.length >= 10) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  else if (digits.startsWith("+")) return null; // another country's number

  if (!/^2\d{7,9}$/.test(digits)) return null;
  return `+64${digits}`;
}

// +64211234567 → 021 123 4567, for showing the number back to the agent.
export function formatNz(e164: string): string {
  const local = "0" + e164.replace(/^\+64/, "");
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`.trim();
}
