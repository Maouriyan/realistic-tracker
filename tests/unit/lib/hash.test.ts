import { describe, expect, it } from "vitest";
import { fnv1a, fnv1a64 } from "@/lib/hash";

describe("fnv1a", () => {
  it("is stable, 8 hex chars, and known for 'abc'", () => {
    expect(fnv1a("abc")).toBe(fnv1a("abc"));
    expect(fnv1a("abc")).toMatch(/^[0-9a-f]{8}$/);
    expect(fnv1a("abc")).toBe("1A47E90B".toLowerCase());
  });
  it("differs for different input", () => {
    expect(fnv1a("abc")).not.toBe(fnv1a("abd"));
  });
});

describe("fnv1a64", () => {
  it("matches the published 64-bit FNV-1a test vectors", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("abc")).toBe("e71fa2190541574b");
    expect(fnv1a64("foobar")).toBe("85944171f73967e8");
  });
  it("is always 16 lowercase hex chars, padded", () => {
    for (const s of ["x", "2026-12-01|3.50|coffee bar|0", "é ü ✓", "a".repeat(500)]) {
      expect(fnv1a64(s)).toMatch(/^[0-9a-f]{16}$/);
    }
  });
  it("tells apart inputs that 32 bits can't keep apart", () => {
    // A known 32-bit FNV-1a collision pair.
    expect(fnv1a("costarring")).toBe(fnv1a("liquid"));
    expect(fnv1a64("costarring")).not.toBe(fnv1a64("liquid"));
  });
});
