import { describe, expect, it } from "vitest";
import { QUOTES, dayOfYear, quoteForDay } from "@/quotes";

describe("quotes", () => {
  it("has at least 60 quotes, each with text and an author, none repeated", () => {
    expect(QUOTES.length).toBeGreaterThanOrEqual(60);
    expect(QUOTES.every((q) => q.text.trim() && q.author.trim())).toBe(true);
    expect(new Set(QUOTES.map((q) => q.text)).size).toBe(QUOTES.length);
  });

  it("day of year counts calendar days", () => {
    expect(dayOfYear("2026-01-01")).toBe(1);
    expect(dayOfYear("2026-12-31")).toBe(365);
    expect(dayOfYear("2028-12-31")).toBe(366);
    expect(dayOfYear("2026-03-29")).toBe(88); // a DST change in many places
  });

  it("is the same all day, changes tomorrow, and skip steps along", () => {
    expect(quoteForDay("2026-12-22")).toBe(quoteForDay("2026-12-22"));
    expect(quoteForDay("2026-12-23")).toBe(quoteForDay("2026-12-22", 1));
    expect(quoteForDay("2026-12-22", QUOTES.length)).toBe(quoteForDay("2026-12-22"));
    expect(quoteForDay("2026-12-22", -1)).toBe(quoteForDay("2026-12-21"));
  });
});
