import { describe, expect, it } from "vitest";
import { matchRule } from "@/imports/rules";
import type { Row } from "@/data/schema";

const rule = (id: string, match: string, targetId: string, createdAt = "2026-12-01T00:00:00.000Z", source: "calendar" | "bank" = "calendar"): Row<"importRules"> => ({
  id, source, match, targetId, createdAt, updatedAt: createdAt,
});

describe("matchRule", () => {
  it("case-insensitive", () => {
    const rules = [rule("r1", "STANDUP", "work")];
    expect(matchRule("Daily standup with team", rules, "calendar")).toBe("work");
    expect(matchRule("daily StandUp", [rule("r2", "standup", "work")], "calendar")).toBe("work");
    expect(matchRule("Lunch", rules, "calendar")).toBeUndefined();
  });

  it("first by sortOrder wins", () => {
    // The app has no sortOrder column: rule order is createdAt, then id (the order backups use).
    const older = rule("b", "sync", "work", "2026-12-01T08:00:00.000Z");
    const newer = rule("a", "team", "social", "2026-12-02T08:00:00.000Z");
    expect(matchRule("Team sync", [newer, older], "calendar")).toBe("work");
    expect(matchRule("Team sync", [older, newer], "calendar")).toBe("work");
    // Same createdAt: the lower id wins, whatever the array order.
    const x = rule("x", "sync", "one");
    const y = rule("y", "team", "two");
    expect(matchRule("Team sync", [y, x], "calendar")).toBe("one");
  });

  it("only uses rules for the asked source and ignores blank keywords", () => {
    const rules = [rule("r1", "gym", "bankCat", undefined, "bank"), rule("r2", "  ", "blank")];
    expect(matchRule("Gym", rules, "calendar")).toBeUndefined();
    expect(matchRule("Gym", rules, "bank")).toBe("bankCat");
  });
});
