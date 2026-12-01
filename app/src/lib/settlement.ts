// CHR-40: settlement and the 12-month retention rule. Dates the agent picks
// are calendar days ("YYYY-MM-DD", NZ), not instants, so they're formatted
// without any time-zone shift.

export const RETENTION_MONTHS = 12;

export type Settlement = {
  settled_on: string | null;
  personal_data_deleted_at: string | null;
};

/** Today's date in New Zealand, as YYYY-MM-DD. */
export function todayNz(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return now.toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
}

const parseDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const isValidDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(parseDay(day).getTime()) && parseDay(day).toISOString().slice(0, 10) === day;

/** "3 March 2026" for a YYYY-MM-DD calendar day. */
export const formatDay = (day: string) =>
  parseDay(day).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "3 March 2026" for a timestamp, as the date in New Zealand. */
export const formatNzDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "Pacific/Auckland" });

/** The day the retention job deletes the personal data (same rule as run_settlement_retention). */
export function deletionDay(settledOn: string): string {
  const d = parseDay(settledOn);
  const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + RETENTION_MONTHS) / 12);
  const m = (d.getUTCMonth() + RETENTION_MONTHS) % 12;
  // Postgres clamps to the month's last day (29 Feb + 12 months = 28 Feb).
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))).toISOString().slice(0, 10);
}

/** Server errors from agent_mark_settled, in words an agent can act on. */
export function settlementError(message: string | undefined): string {
  if (message?.includes("settlement_date_in_future")) return "The settlement date can't be in the future.";
  if (message?.includes("settlement_date_too_early")) return "Check the year: that date is too early.";
  if (message?.includes("personal_data_already_deleted")) return "The vendor's personal data has already been deleted, so the settlement date can't be changed.";
  return "We couldn't save the settlement date. Check your connection and try again.";
}
