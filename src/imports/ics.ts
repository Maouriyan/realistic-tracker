import { slotId } from "@/data/ids";
import type { Row } from "@/data/schema";
import { addDays, datesBetween, parseDateStr, toDateStr, type DateStr } from "@/lib/dates";
import { matchRule } from "./rules";
import { loadChunk } from "@/lib/chunks";

export type CalEvent = { uid: string; title: string; start: Date; end: Date; allDay: boolean };

export class IcsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IcsError";
  }
}

type IcalModule = typeof import("ical.js").default;
type IcalTime = InstanceType<IcalModule["Time"]>;
type IcalComponent = InstanceType<IcalModule["Component"]>;

/** A runaway RRULE (no UNTIL/COUNT, start decades back) must never hang the tab. */
const MAX_OCCURRENCES = 20_000;
const HALF_MS = 30 * 60_000;
/** A half-hour counts for an event when they overlap by at least this long. */
const MIN_OVERLAP_MS = 15 * 60_000;

/** A zone with no VTIMEZONE in the file but a name the browser knows (TZID=Asia/Kolkata). */
function intlZoneClass(ICAL: IcalModule) {
  return class IntlZone extends ICAL.Timezone {
    private readonly fmt: Intl.DateTimeFormat;
    constructor(tzid: string) {
      super({ tzid });
      this.fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tzid, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
        hour: "numeric", minute: "numeric", second: "numeric",
      });
    }
    /** Offset from UTC, in seconds, at the given instant. */
    private offsetAt(ms: number): number {
      const p = Object.fromEntries(this.fmt.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
      return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 1000;
    }
    utcOffset(t: IcalTime): number {
      const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
      // Guess with the offset at the wall time read as UTC, then correct it near a clock change.
      return this.offsetAt(wall - this.offsetAt(wall) * 1000);
    }
  };
}

/** A wall-clock date or date-time as a JS Date. Floating times mean the viewer's own zone. */
function toDate(t: IcalTime): Date {
  if (t.isDate) return new Date(t.year, t.month - 1, t.day);
  if (t.zone.tzid === "floating") return new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  return t.toJSDate();
}

/**
 * Reads an .ics file into events inside `range` (inclusive local dates): recurrences expanded,
 * EXDATEs dropped, RECURRENCE-ID overrides applied, every time converted to a local instant.
 * ical.js is loaded here, on first use, so it stays out of the main bundle.
 */
export async function parseIcs(text: string, range: { from: DateStr; to: DateStr }): Promise<CalEvent[]> {
  const ICAL = (await loadChunk(() => import("ical.js"))).default;

  let root: IcalComponent;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new IcsError("That doesn't look like a calendar file.");
  }
  if (root.name !== "vcalendar") throw new IcsError("That doesn't look like a calendar file.");

  // Zones named in the file (TZID=India Standard Time…) resolve through its own VTIMEZONE blocks.
  ICAL.TimezoneService.reset();
  for (const vtz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(vtz);
  const IntlZone = intlZoneClass(ICAL);
  for (const [, quoted, bare] of text.matchAll(/TZID=(?:"([^"]+)"|([^:;"\r\n]+))/gi)) {
    const tzid = quoted ?? bare;
    if (ICAL.TimezoneService.has(tzid)) continue;
    try {
      ICAL.TimezoneService.register(new IntlZone(tzid), tzid);
    } catch {
      // Not a name the browser knows either: ical.js reads those times as local.
    }
  }

  const rangeStart = parseDateStr(range.from);
  const rangeEnd = parseDateStr(addDays(range.to, 1));
  const stopAfter = new Date(rangeEnd.getTime() + 2 * 86_400_000); // slack for zone offsets
  const out: CalEvent[] = [];

  const emit = (uid: string, title: string, startT: IcalTime, endT: IcalTime) => {
    const start = toDate(startT);
    const end = toDate(endT);
    if (end <= rangeStart || start >= rangeEnd) return;
    out.push({
      uid,
      title: title.trim() || "(No title)",
      start: start < rangeStart ? rangeStart : start,
      end: end > rangeEnd ? rangeEnd : end,
      allDay: startT.isDate,
    });
  };

  const masters = new Map<string, IcalComponent>();
  const overrides = new Map<string, IcalComponent[]>();
  const standalone: IcalComponent[] = [];
  for (const vevent of root.getAllSubcomponents("vevent")) {
    if (vevent.getFirstPropertyValue("status") === "CANCELLED") continue;
    const uid = String(vevent.getFirstPropertyValue("uid") ?? "");
    if (uid === "") standalone.push(vevent);
    else if (vevent.hasProperty("recurrence-id")) overrides.set(uid, [...(overrides.get(uid) ?? []), vevent]);
    else if (!masters.has(uid)) masters.set(uid, vevent);
  }
  // An override whose series is not in the file (a single invited occurrence) is just an event.
  for (const [uid, list] of overrides) if (!masters.has(uid)) standalone.push(...list);

  standalone.forEach((vevent, i) => {
    const e = new ICAL.Event(vevent);
    emit(e.uid || `no-uid-${i}`, e.summary ?? "", e.startDate, e.endDate);
  });

  for (const [uid, vevent] of masters) {
    const e = new ICAL.Event(vevent);
    for (const o of overrides.get(uid) ?? []) e.relateException(o);
    if (!e.isRecurring()) {
      emit(uid, e.summary ?? "", e.startDate, e.endDate);
      continue;
    }
    const it = e.iterator();
    for (let n = 0; n < MAX_OCCURRENCES; n++) {
      const next = it.next();
      if (!next || toDate(next) > stopAfter) break;
      const d = e.getOccurrenceDetails(next);
      if (d.item.component.getFirstPropertyValue("status") === "CANCELLED") continue;
      emit(uid, d.item.summary ?? "", d.startDate, d.endDate);
    }
  }

  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * Key for per-title picks: trimmed, case-insensitive. Not the uid, because every occurrence of a
 * series (and its RECURRENCE-ID overrides) shares one uid but can carry its own title.
 */
export const titleKey = (title: string): string => title.trim().toLowerCase();

export type CalendarImportOptions = {
  rules: Row<"importRules">[];
  existing: Row<"timeSlots">[];
  overwrite: boolean;
  includeAllDay: boolean;
  /** Category chosen by hand, keyed by `titleKey(title)`. Wins over rules. */
  manual: Record<string, string>;
};

export type CalendarImportPlan = {
  slots: Row<"timeSlots">[];
  unmatched: CalEvent[];
  skippedFilled: number;
};

/** Every (date, hour, half) an event overlaps by at least 15 minutes. */
function* coveredHalves(e: CalEvent): Generator<{ date: DateStr; hour: number; half: 0 | 1 }> {
  if (e.end <= e.start) return;
  const last = toDateStr(new Date(e.end.getTime() - 1));
  for (const date of datesBetween(toDateStr(e.start), last)) {
    const [y, m, d] = date.split("-").map(Number);
    for (let hour = 0; hour < 24; hour++) {
      for (const half of [0, 1] as const) {
        const from = new Date(y, m - 1, d, hour, half * 30).getTime();
        const overlap = Math.min(e.end.getTime(), from + HALF_MS) - Math.max(e.start.getTime(), from);
        if (overlap >= MIN_OVERLAP_MS) yield { date, hour, half };
      }
    }
  }
}

/**
 * Turns events into time slots. Never deletes: with `overwrite` the imported category is added
 * beside what a half-hour already has; without it, any half that has a slot is left alone.
 */
export function planCalendarImport(events: CalEvent[], opts: CalendarImportOptions): CalendarImportPlan {
  const filled = new Set(opts.existing.map((s) => `${s.date}:${s.hour}:${s.half}`));
  const existingIds = new Set(opts.existing.map((s) => s.id));
  const planned = new Map<string, Row<"timeSlots">>();
  const skipped = new Set<string>();
  const unmatched: CalEvent[] = [];
  const at = new Date().toISOString();

  for (const e of events) {
    if (e.allDay && !opts.includeAllDay) continue;
    const categoryId = opts.manual[titleKey(e.title)] ?? matchRule(e.title, opts.rules, "calendar");
    if (!categoryId) {
      unmatched.push(e);
      continue;
    }
    for (const { date, hour, half } of coveredHalves(e)) {
      const key = `${date}:${hour}:${half}`;
      if (!opts.overwrite && filled.has(key)) {
        skipped.add(key);
        continue;
      }
      const id = slotId(date, hour, half, categoryId);
      if (existingIds.has(id) || planned.has(id)) continue;
      planned.set(id, { id, date, hour, half, categoryId, createdAt: at, updatedAt: at });
    }
  }
  return { slots: [...planned.values()], unmatched, skippedFilled: skipped.size };
}
