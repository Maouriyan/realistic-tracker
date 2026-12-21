import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { slotId } from "@/data/ids";
import type { Row } from "@/data/schema";
import { parseIcs, planCalendarImport, titleKey, type CalEvent } from "@/imports/ics";

const fixture = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, "../../fixtures/ics", name), "utf8");

const STAMP = "2026-12-01T00:00:00.000Z";
const rule = (id: string, match: string, targetId: string): Row<"importRules"> => ({
  id, source: "calendar", match, targetId, createdAt: STAMP, updatedAt: STAMP,
});
const slot = (date: string, hour: number, half: 0 | 1, categoryId: string): Row<"timeSlots"> => ({
  id: slotId(date, hour, half, categoryId), date, hour, half, categoryId, createdAt: STAMP, updatedAt: STAMP,
});
const ev = (uid: string, title: string, start: Date, end: Date, allDay = false): CalEvent => ({ uid, title, start, end, allDay });
const base = { rules: [] as Row<"importRules">[], existing: [] as Row<"timeSlots">[], overwrite: false, includeAllDay: false, manual: {} };
const halvesOf = (slots: Row<"timeSlots">[]) => slots.map((s) => `${s.date} ${s.hour}:${s.half}`).sort();

const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const RANGE = { from: "2026-12-01", to: "2026-12-31" };

describe.each(["UTC", "America/Los_Angeles"])("calendar import with TZ=%s", (zone) => {
  beforeEach(() => {
    process.env.TZ = zone;
  });
  const utc = zone === "UTC";

  it("google weekly RRULE with EXDATE expands 3 of 4 weeks", async () => {
    const events = await parseIcs(fixture("google.ics"), RANGE);
    const sync = events.filter((e) => e.uid.startsWith("3q8h5k2v1a9d7m4n6b0c")).sort((a, b) => +a.start - +b.start);
    expect(sync.map((e) => e.start.toISOString())).toEqual([
      "2026-12-07T09:00:00.000Z",
      "2026-12-21T11:00:00.000Z", // the RECURRENCE-ID override moved this one
      "2026-12-28T09:00:00.000Z",
    ]);
    expect(sync.map((e) => e.title)).toEqual(["Team sync", "Team sync (moved)", "Team sync"]);
    expect(sync[0].end.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    expect(events.map((e) => e.title)).toContain("Gym session");
    expect(events).toHaveLength(4);
  });

  it("clips events to the range", async () => {
    const events = await parseIcs(fixture("google.ics"), { from: "2026-12-20", to: "2026-12-22" });
    expect(events.map((e) => e.title)).toEqual(["Team sync (moved)"]);
  });

  it("outlook TZID Asia/Kolkata event 09:00–10:00 maps to local halves", async () => {
    const events = await parseIcs(fixture("outlook.ics"), RANGE);
    const review = events.find((e) => e.title === "Design review")!;
    expect(review.start.toISOString()).toBe("2026-12-09T03:30:00.000Z");
    expect(review.end.toISOString()).toBe("2026-12-09T04:30:00.000Z");
    const { slots } = planCalendarImport([review], { ...base, rules: [rule("r", "design", "work")] });
    expect(halvesOf(slots)).toEqual(utc ? ["2026-12-09 3:1", "2026-12-09 4:0"] : ["2026-12-08 19:1", "2026-12-08 20:0"]);
  });

  it("outlook 'India Standard Time' zone names resolve through the file's VTIMEZONE", async () => {
    const events = await parseIcs(fixture("outlook.ics"), RANGE);
    const lunch = events.find((e) => e.title === "Lunch with Priya")!;
    expect(lunch.start.toISOString()).toBe("2026-12-10T07:30:00.000Z");
    expect(lunch.end.toISOString()).toBe("2026-12-10T08:00:00.000Z");
  });

  it("apple all-day event skipped by default", async () => {
    const events = await parseIcs(fixture("apple.ics"), RANGE);
    const xmas = events.find((e) => e.title === "Christmas")!;
    expect(xmas.allDay).toBe(true);
    expect(xmas.start).toEqual(new Date(2026, 11, 25));
    expect(xmas.end).toEqual(new Date(2026, 11, 26));

    const skipped = planCalendarImport([xmas], { ...base, manual: { christmas: "home" } });
    expect(skipped).toEqual({ slots: [], unmatched: [], skippedFilled: 0 });

    const included = planCalendarImport([xmas], { ...base, includeAllDay: true, manual: { christmas: "home" } });
    expect(included.slots).toHaveLength(48);
    expect(new Set(included.slots.map((s) => s.date))).toEqual(new Set(["2026-12-25"]));
  });

  it("apple timed event with a VTIMEZONE that has daylight rules converts to the right instant", async () => {
    const events = await parseIcs(fixture("apple.ics"), RANGE);
    const piano = events.find((e) => e.title === "Piano lesson")!;
    expect(piano.start.toISOString()).toBe("2026-12-16T02:00:00.000Z"); // 18:00 PST
  });

  it("23:30–00:30 event fills 23:30 on day 1 and 00:00 on day 2", () => {
    const e = ev("u1", "Night shift", new Date(2026, 11, 10, 23, 30), new Date(2026, 11, 11, 0, 30));
    const { slots } = planCalendarImport([e], { ...base, manual: { "night shift": "work" } });
    expect(halvesOf(slots)).toEqual(["2026-12-10 23:1", "2026-12-11 0:0"]);
  });

  it("10-minute event covers no half; 20-minute event covers one", () => {
    const short = ev("s", "Quick call", new Date(2026, 11, 10, 9, 0), new Date(2026, 11, 10, 9, 10));
    const long = ev("l", "Call", new Date(2026, 11, 10, 9, 0), new Date(2026, 11, 10, 9, 20));
    expect(planCalendarImport([short], { ...base, manual: { "quick call": "work" } }).slots).toEqual([]);
    expect(halvesOf(planCalendarImport([long], { ...base, manual: { call: "work" } }).slots)).toEqual(["2026-12-10 9:0"]);
    // 15 minutes is the threshold, from either side of the half-hour.
    const late = ev("x", "Late start", new Date(2026, 11, 10, 9, 15), new Date(2026, 11, 10, 9, 45));
    expect(halvesOf(planCalendarImport([late], { ...base, manual: { "late start": "work" } }).slots)).toEqual(["2026-12-10 9:0", "2026-12-10 9:1"]);
  });

  it("existing filled half skipped unless overwrite", () => {
    const e = ev("u", "Study", new Date(2026, 11, 10, 9, 0), new Date(2026, 11, 10, 10, 0));
    const opts = { ...base, manual: { study: "study" }, existing: [slot("2026-12-10", 9, 0, "sleep")] };

    const kept = planCalendarImport([e], opts);
    expect(halvesOf(kept.slots)).toEqual(["2026-12-10 9:1"]);
    expect(kept.skippedFilled).toBe(1);

    // overwrite adds beside what is there and never deletes or re-plans an existing slot
    const over = planCalendarImport([e], { ...opts, overwrite: true });
    expect(halvesOf(over.slots)).toEqual(["2026-12-10 9:0", "2026-12-10 9:1"]);
    expect(over.skippedFilled).toBe(0);
    const same = planCalendarImport([e], { ...opts, overwrite: true, existing: [slot("2026-12-10", 9, 0, "study")] });
    expect(halvesOf(same.slots)).toEqual(["2026-12-10 9:1"]);
  });

  it("matches by rule, lets a manual pick win, and lists the rest as unmatched", () => {
    const a = ev("a", "Team sync", new Date(2026, 11, 10, 9, 0), new Date(2026, 11, 10, 9, 30));
    const b = ev("b", "Dentist", new Date(2026, 11, 10, 11, 0), new Date(2026, 11, 10, 11, 30));
    const c = ev("c", "Dentist", new Date(2026, 11, 11, 11, 0), new Date(2026, 11, 11, 11, 30));
    const plan = planCalendarImport([a, b, c], { ...base, rules: [rule("r", "sync", "work")], manual: { dentist: "health" } });
    expect(plan.slots.map((s) => s.categoryId).sort()).toEqual(["health", "health", "work"]);
    expect(plan.unmatched).toEqual([]);
  });

  it("picks are per title: two titles sharing a uid resolve independently, ignoring case and padding", () => {
    const a = ev("series", "Team sync", new Date(2026, 11, 10, 9, 0), new Date(2026, 11, 10, 9, 30));
    const b = ev("series", "Team sync (moved)", new Date(2026, 11, 11, 11, 0), new Date(2026, 11, 11, 11, 30));
    const c = ev("series", "  TEAM SYNC ", new Date(2026, 11, 12, 9, 0), new Date(2026, 11, 12, 9, 30));
    const plan = planCalendarImport([a, b, c], { ...base, manual: { [titleKey("Team sync")]: "work" } });
    expect(halvesOf(plan.slots)).toEqual(["2026-12-10 9:0", "2026-12-12 9:0"]);
    expect(plan.unmatched.map((e) => e.title)).toEqual(["Team sync (moved)"]);
  });

  it("an infinite RRULE stops at the end of the range", async () => {
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN",
      "BEGIN:VEVENT", "UID:daily@x", "DTSTAMP:20261201T000000Z",
      "DTSTART:20200101T060000Z", "DTEND:20200101T063000Z", "RRULE:FREQ=DAILY", "SUMMARY:Run",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const events = await parseIcs(ics, { from: "2026-12-10", to: "2026-12-12" });
    expect(events).toHaveLength(3);
  });

  it("a TZID the file never defines still converts, DST included", async () => {
    const wrap = (body: string[]) =>
      ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN", "BEGIN:VEVENT", "DTSTAMP:20261001T000000Z", ...body, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const kolkata = await parseIcs(
      wrap(["UID:k@x", "SUMMARY:K", "DTSTART;TZID=Asia/Kolkata:20261209T090000", "DTEND;TZID=Asia/Kolkata:20261209T100000"]), RANGE);
    expect(kolkata[0].start.toISOString()).toBe("2026-12-09T03:30:00.000Z");
    // Weekly 09:00 in New York across the 1 Nov 2026 clock change: 13:00Z before, 14:00Z after.
    const weekly = await parseIcs(
      wrap(["UID:n@x", "SUMMARY:N", "DTSTART;TZID=America/New_York:20261026T090000", "DTEND;TZID=America/New_York:20261026T093000", "RRULE:FREQ=WEEKLY;COUNT=2"]),
      { from: "2026-10-01", to: "2026-11-30" });
    expect(weekly.map((e) => e.start.toISOString())).toEqual(["2026-10-26T13:00:00.000Z", "2026-11-02T14:00:00.000Z"]);
  });

  it("floating times are local wall-clock time", async () => {
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN", "BEGIN:VEVENT", "UID:f@x", "DTSTAMP:20261201T000000Z",
      "DTSTART:20261209T090000", "DTEND:20261209T100000", "SUMMARY:F", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const [e] = await parseIcs(ics, RANGE);
    expect(e.start).toEqual(new Date(2026, 11, 9, 9, 0));
    expect(e.end).toEqual(new Date(2026, 11, 9, 10, 0));
  });

  it("rejects text that is not a calendar", async () => {
    await expect(parseIcs("hello, not a calendar", RANGE)).rejects.toThrow(/calendar/i);
  });
});
