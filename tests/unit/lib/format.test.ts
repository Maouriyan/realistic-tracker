import { describe, expect, it } from "vitest";
import { makeFormatters } from "@/lib/format";
import type { Row } from "@/data/schema";

function settings(over: Partial<Row<"settings">> = {}): Row<"settings"> {
  return {
    id: "settings",
    createdAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
    appName: "Realistic Tracker",
    currency: "INR",
    locale: "en-IN",
    weightUnit: "kg",
    weekStart: "mon",
    clock: "24h",
    theme: "system",
    backupReminderDays: 7,
    lastBackupAt: null,
    onboarded: false,
    schemaVersion: 1,
    firstUsedAt: null,
    backupSnoozedUntil: null,
    ...over,
  };
}

describe("format", () => {
  it("money en-IN/INR", () => {
    expect(makeFormatters(settings()).money(1234.5)).toBe("₹1,234.50");
  });
  it("money en-US/USD", () => {
    const f = makeFormatters(settings({ locale: "en-US", currency: "USD" }));
    expect(f.money(1234.5)).toBe("$1,234.50");
  });
  it("number uses decimals", () => {
    const f = makeFormatters(settings({ locale: "en-US" }));
    expect(f.number(1234.5, 1)).toBe("1,234.5");
    expect(f.number(2, 2)).toBe("2.00");
  });
  it("time 24h and 12h", () => {
    expect(makeFormatters(settings({ clock: "24h" })).time(13, 1)).toBe("13:30");
    expect(makeFormatters(settings({ clock: "24h" })).time(0, 0)).toBe("00:00");
    expect(makeFormatters(settings({ clock: "12h", locale: "en-US" })).time(13, 1)).toBe("1:30 PM");
    expect(makeFormatters(settings({ clock: "12h", locale: "en-IN" })).time(13, 1)).toBe("1:30 PM");
    expect(makeFormatters(settings({ clock: "12h", locale: "en-US" })).time(0, 0)).toBe("12:00 AM");
  });
  it("dates", () => {
    const f = makeFormatters(settings({ locale: "en-US" }));
    expect(f.date("2026-12-21", "short")).toBe("Dec 21");
    expect(f.date("2026-12-21", "long")).toBe("December 21, 2026");
    expect(f.weekday("2026-12-21")).toBe("Monday");
    expect(f.monthYear("2026-12-21")).toBe("December 2026");
    expect(f.monthShort("2026-12-21")).toBe("Dec");
  });
});

describe("clockTime", () => {
  it("formats any moment in the 24h and 12h clock", () => {
    const d = new Date(2026, 11, 22, 14, 7);
    expect(makeFormatters(settings({ locale: "en-US", clock: "24h" })).clockTime(d)).toBe("14:07");
    expect(makeFormatters(settings({ locale: "en-US", clock: "12h" })).clockTime(d)).toBe("2:07 PM");
  });
});

describe("dateTime", () => {
  it("shows the date and time of day in the settings clock", () => {
    const d = new Date(2026, 11, 22, 14, 7);
    expect(makeFormatters(settings({ locale: "en-US", clock: "24h" })).dateTime(d)).toMatch(/^December 22, 2026.*14:07$/);
    expect(makeFormatters(settings({ locale: "en-US", clock: "12h" })).dateTime(d)).toMatch(/^December 22, 2026.*2:07 PM$/);
  });
});
