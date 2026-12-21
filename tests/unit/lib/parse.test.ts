import { describe, expect, it } from "vitest";
import { makeNumberParser } from "@/lib/parse";

const cases: Record<string, [string, number | null | undefined][]> = {
  "en-US": [
    ["1,234.56", 1234.56], ["1234.56", 1234.56], ["12,345", 12345], ["-12.5", -12.5], ["\u221212.5", -12.5],
    ["$1,200", 1200], ["(45.00)", -45], ["USD 7", 7], [" 7 ", 7], [".5", 0.5], ["", null], ["  ", null],
    // a mark that could be either is never guessed: wrong for this locale means "not a number"
    ["1,5", undefined], ["1.234,56", undefined], ["12,34", undefined], ["1,2,3", undefined], ["12a", undefined], ["--1", undefined],
  ],
  "de-DE": [
    ["1.234,56", 1234.56], ["1234,56", 1234.56], ["12,345", 12.345], ["1.500", 1500], ["1,5", 1.5], ["-3,25 €", -3.25],
    ["1.5", undefined], ["1234.56", undefined], ["1,234.56", undefined], ["12.34", undefined],
  ],
  "en-IN": [
    ["1,23,456.78", 123456.78], ["12,34,567", 1234567], ["123,456", 123456], ["₹ 2,500", 2500],
    ["1,2,3", undefined], ["12,3456", undefined],
  ],
  "fr-FR": [
    ["1 234,56", 1234.56], ["1\u202f234,56", 1234.56], ["1\u00a0234", 1234], ["1234,5", 1234.5],
    ["1.234,56", undefined], ["1 23", undefined], ["1234.5", undefined],
  ],
};

describe("makeNumberParser", () => {
  for (const [locale, rows] of Object.entries(cases)) {
    it.each(rows)(`${locale}: %j → %s`, (raw, want) => {
      expect(makeNumberParser(locale).parse(raw)).toBe(want);
    });
  }

  it("the same text means what the chosen locale says, never a guess", () => {
    expect(makeNumberParser("en-US").parse("1.234")).toBe(1.234);
    expect(makeNumberParser("de-DE").parse("1.234")).toBe(1234);
    expect(makeNumberParser("en-US").parse("1,234")).toBe(1234);
    expect(makeNumberParser("de-DE").parse("1,234")).toBe(1.234);
  });

  it("toInput writes a number the same parser reads back exactly", () => {
    for (const locale of ["en-US", "de-DE", "en-IN", "fr-FR", "ar-EG", "not a locale"]) {
      const p = makeNumberParser(locale);
      for (const n of [0, 7, 1234.5, -1234.5, 0.125, 1234567.89, 0.000001]) {
        expect(p.parse(p.toInput(n)), `${locale} ${n}`).toBe(n);
      }
    }
    expect(makeNumberParser("de-DE").toInput(1234.5)).toBe("1234,5");
    expect(makeNumberParser("de-DE").example).toBe("1234,5");
    expect(makeNumberParser("en-US").example).toBe("1234.5");
  });
});
