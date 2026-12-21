import { describe, expect, it } from "vitest";
import { daySlotsMap, hoursByCategory, loggedHours } from "@/domain/hours";
import type { Row } from "@/data/schema";

const T = "2026-12-22T00:00:00.000Z";
const slot = (hour: number, half: 0 | 1, categoryId: string): Row<"timeSlots"> => ({
  id: `ts:d:${hour}:${half}:${categoryId}`, date: "2026-12-21", hour, half, categoryId, createdAt: T, updatedAt: T,
});

describe("hours", () => {
  it("two categories in one half → 0.5 each, loggedHours 0.5", () => {
    const slots = [slot(9, 0, "a"), slot(9, 0, "b")];
    expect(hoursByCategory(slots)).toEqual(new Map([["a", 0.5], ["b", 0.5]]));
    expect(loggedHours(slots)).toBe(0.5);
  });
  it("loggedHours counts distinct halves", () => {
    expect(loggedHours([slot(9, 0, "a"), slot(9, 1, "a"), slot(10, 0, "a"), slot(10, 0, "b")])).toBe(1.5);
  });
  it("daySlotsMap groups category ids by H-h", () => {
    const m = daySlotsMap([slot(9, 0, "a"), slot(9, 0, "b"), slot(9, 1, "a")]);
    expect(m.get("9-0")).toEqual(["a", "b"]);
    expect(m.get("9-1")).toEqual(["a"]);
    expect(m.size).toBe(2);
  });
});
