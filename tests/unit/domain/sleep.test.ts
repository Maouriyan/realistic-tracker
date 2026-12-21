import { describe, expect, it } from "vitest";
import { formatDuration, sleepMinutes } from "@/domain/sleep";
import type { Row } from "@/data/schema";

const T = "2026-12-22T00:00:00.000Z";
const slot = (date: string, hour: number, half: 0 | 1, categoryId = "sleep"): Row<"timeSlots"> => ({
  id: `ts:${date}:${hour}:${half}:${categoryId}`, date, hour, half, categoryId, createdAt: T, updatedAt: T,
});
const ids = new Set(["sleep"]);

describe("sleepMinutes", () => {
  it("23:00–07:00 sleep on night before 2026-12-21 → 480 for 2026-12-21", () => {
    const slots: Row<"timeSlots">[] = [];
    for (const h of [23]) for (const f of [0, 1] as const) slots.push(slot("2026-12-20", h, f));
    for (let h = 0; h < 7; h++) for (const f of [0, 1] as const) slots.push(slot("2026-12-21", h, f));
    expect(sleepMinutes("2026-12-21", slots, ids)).toBe(480);
  });
  it("afternoon nap 14:00–15:00 counts toward same day", () => {
    const slots = [slot("2026-12-21", 14, 0), slot("2026-12-21", 14, 1)];
    expect(sleepMinutes("2026-12-21", slots, ids)).toBe(60);
  });
  it("17:30 slot counts toward same day; 18:00 counts toward next day", () => {
    const slots = [slot("2026-12-21", 17, 1), slot("2026-12-21", 18, 0)];
    expect(sleepMinutes("2026-12-21", slots, ids)).toBe(30);
    expect(sleepMinutes("2026-12-22", slots, ids)).toBe(30);
  });
  it("half with Sleep + Rest counts 30 once", () => {
    const slots = [slot("2026-12-21", 3, 0, "sleep"), slot("2026-12-21", 3, 0, "rest")];
    expect(sleepMinutes("2026-12-21", slots, new Set(["sleep", "rest"]))).toBe(30);
  });
  it("ignores non-sleep categories and outside the window", () => {
    const slots = [slot("2026-12-21", 3, 0, "work"), slot("2026-12-19", 23, 0), slot("2026-12-22", 3, 0)];
    expect(sleepMinutes("2026-12-21", slots, ids)).toBe(0);
  });
});

describe("formatDuration", () => {
  it("writes hours and minutes", () => {
    expect(formatDuration(450)).toBe("7 h 30 m");
    expect(formatDuration(0)).toBe("0 h 0 m");
  });
});
