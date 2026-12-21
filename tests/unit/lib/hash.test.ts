import { describe, expect, it } from "vitest";
import { fnv1a } from "@/lib/hash";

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
