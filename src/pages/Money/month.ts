import type { DateStr } from "@/lib/dates";

/** First and last day of a "YYYY-MM" month, as inclusive range bounds. */
export function monthRange(month: string): { from: DateStr; to: DateStr } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}
