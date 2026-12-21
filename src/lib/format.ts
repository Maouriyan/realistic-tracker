import type { Row } from "@/data/schema";
import { parseDateStr, type DateStr } from "@/lib/dates";

/** Intl may use U+202F/U+00A0 before the day period and lowercase it (en-IN). */
const tidyTime = (out: string) =>
  out.replace(/[\u202f\u00a0]/g, " ").replace(/\b([ap])\.?m\.?$/i, (_, c: string) => `${c.toUpperCase()}M`);

/** All money/date/time display goes through here. */
export function makeFormatters(
  settings: Pick<Row<"settings">, "locale" | "currency" | "clock">,
) {
  const { locale, currency, clock } = settings;
  const moneyFmt = new Intl.NumberFormat(locale, { style: "currency", currency });
  const shortFmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const longFmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" });
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const weekdayShortFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const dayFmt = new Intl.DateTimeFormat(locale, { day: "numeric" });
  const monthShortFmt = new Intl.DateTimeFormat(locale, { month: "short" });
  const monthYearFmt = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: clock === "12h" ? "numeric" : "2-digit",
    minute: "2-digit",
    hourCycle: clock === "12h" ? "h12" : "h23",
  });
  const dateTimeFmt = new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
    timeStyle: "short",
    hourCycle: clock === "12h" ? "h12" : "h23",
  });
  const numberFmts = new Map<number, Intl.NumberFormat>();

  return {
    money: (n: number) => moneyFmt.format(n),
    number(n: number, decimals: number) {
      let f = numberFmts.get(decimals);
      if (!f) {
        f = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
        numberFmts.set(decimals, f);
      }
      return f.format(n);
    },
    date: (s: DateStr, style: "short" | "long") =>
      (style === "short" ? shortFmt : longFmt).format(parseDateStr(s)),
    weekday: (s: DateStr) => weekdayFmt.format(parseDateStr(s)),
    weekdayShort: (s: DateStr) => weekdayShortFmt.format(parseDateStr(s)),
    dayOfMonth: (s: DateStr) => dayFmt.format(parseDateStr(s)),
    monthShort: (s: DateStr) => monthShortFmt.format(parseDateStr(s)),
    monthYear: (s: DateStr) => monthYearFmt.format(parseDateStr(s)),
    time: (hour: number, half: number) => tidyTime(timeFmt.format(new Date(2000, 0, 1, hour, half ? 30 : 0))),
    /** Any moment's time of day, in the settings clock (e.g. "14:07" or "2:07 PM"). */
    dateTime: (d: Date) => tidyTime(dateTimeFmt.format(d)),
    clockTime: (d: Date) => tidyTime(timeFmt.format(d)),
  };
}

export type Formatters = ReturnType<typeof makeFormatters>;
