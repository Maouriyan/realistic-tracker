import { addDays, parseDateStr, toDateStr, type DateStr } from "@/lib/dates";

export interface DateRange {
  from: DateStr;
  to: DateStr;
}

/** The default range: the 30 days ending today (today included). */
export const lastDays = (today: DateStr, days = 30): DateRange => ({ from: addDays(today, 1 - days), to: today });

/** "YYYY-MM" moved by `n` months. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return toDateStr(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

export const TICK = { fontSize: 12, fill: "var(--muted-foreground)" };
export const GRID_STROKE = "var(--border)";
export const LINE_COLOR = "var(--primary)";


/** Chip text is always dark: category colours are pastel in both themes. */
export const CHIP_TEXT = "text-[#1f2937]";

/** Log times are UTC instants, so the range's local-day edges are converted to instants too. */
export const instantRange = (r: DateRange) => ({
  from: parseDateStr(r.from).toISOString(),
  to: new Date(parseDateStr(addDays(r.to, 1)).getTime() - 1).toISOString(),
});
