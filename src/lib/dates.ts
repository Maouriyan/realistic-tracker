/** Local calendar date as "YYYY-MM-DD". */
export type DateStr = string;

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateStr(d: Date): DateStr {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of the given date string. */
export function parseDateStr(s: DateStr): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function isValidDateStr(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setFullYear(y); // years < 100 would otherwise map to 19xx
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function addDays(s: DateStr, n: number): DateStr {
  const d = parseDateStr(s);
  d.setDate(d.getDate() + n); // calendar arithmetic, immune to DST
  return toDateStr(d);
}

export function weekStartOf(s: DateStr, weekStart: "mon" | "sun"): DateStr {
  const dow = parseDateStr(s).getDay(); // 0 = Sunday
  const back = weekStart === "mon" ? (dow + 6) % 7 : dow;
  return addDays(s, -back);
}

/** Inclusive range; empty if `to` is before `from`. */
export function datesBetween(from: DateStr, to: DateStr): DateStr[] {
  const out: DateStr[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "07:30" for hour 7, half 1. */
export function halfLabel(hour: number, half: number): string {
  return `${pad(hour)}:${half ? "30" : "00"}`;
}
