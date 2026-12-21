// Must be set before any Date is created in this worker.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import {
  addDays,
  datesBetween,
  halfLabel,
  isValidDateStr,
  parseDateStr,
  toDateStr,
  weekStartOf,
} from "@/lib/dates";

describe("dates", () => {
  it("runs in America/New_York with a DST change on 2026-03-08", () => {
    expect(parseDateStr("2026-03-07").getTimezoneOffset()).toBe(300);
    expect(parseDateStr("2026-03-09").getTimezoneOffset()).toBe(240);
  });

  it("addDays crosses the DST change", () => {
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addDays("2026-03-09", -1)).toBe("2026-03-08");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("round-trips toDateStr/parseDateStr", () => {
    expect(toDateStr(parseDateStr("2026-11-01"))).toBe("2026-11-01");
    expect(toDateStr(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("weekStartOf honours mon/sun", () => {
    expect(weekStartOf("2026-12-24", "mon")).toBe("2026-12-21");
    expect(weekStartOf("2026-12-24", "sun")).toBe("2026-12-20");
    expect(weekStartOf("2026-12-20", "mon")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-20", "sun")).toBe("2026-12-20");
    expect(weekStartOf("2026-12-21", "mon")).toBe("2026-12-21");
  });

  it("isValidDateStr rejects impossible dates", () => {
    expect(isValidDateStr("2026-02-31")).toBe(false);
    expect(isValidDateStr("2026-2-1")).toBe(false);
    expect(isValidDateStr("nope")).toBe(false);
    expect(isValidDateStr("2026-12-21")).toBe(true);
    expect(isValidDateStr("2028-02-29")).toBe(true);
    expect(isValidDateStr("2027-02-29")).toBe(false);
  });

  it("datesBetween is inclusive", () => {
    expect(datesBetween("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(datesBetween("2026-12-02", "2026-12-01")).toEqual([]);
  });

  it("halfLabel", () => {
    expect(halfLabel(7, 1)).toBe("07:30");
    expect(halfLabel(0, 0)).toBe("00:00");
    expect(halfLabel(23, 1)).toBe("23:30");
  });
});
