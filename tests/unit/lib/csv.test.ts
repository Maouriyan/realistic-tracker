import { describe, expect, it } from "vitest";
import { toCSV } from "@/lib/csv";

describe("toCSV", () => {
  it("quotes commas and newlines", () => {
    const out = toCSV([{ a: "x,y", b: 'say "hi"', c: "line1\nline2", d: 3 }]);
    expect(out).toBe('a,b,c,d\r\n"x,y","say ""hi""","line1\nline2",3');
  });

  it("prefixes =SUM( with '", () => {
    const out = toCSV([{ a: "=SUM(A1:A2)", b: "+1", c: "-1", d: "@x", e: "safe" }]);
    expect(out).toBe("a,b,c,d,e\r\n'=SUM(A1:A2),'+1,'-1,'@x,safe");
  });

  it("keeps negative numbers as numbers and leaves nulls empty", () => {
    expect(toCSV([{ a: -5, b: null, c: undefined, d: true }])).toBe("a,b,c,d\r\n-5,,,true");
  });

  it("uses the union of keys in first-seen order and is empty for no rows", () => {
    expect(toCSV([{ a: 1 }, { b: 2, a: 3 }])).toBe("a,b\r\n1,\r\n3,2");
    expect(toCSV([])).toBe("");
  });
});
