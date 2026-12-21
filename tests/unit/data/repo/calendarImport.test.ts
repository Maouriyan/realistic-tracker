import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { slotId } from "@/data/ids";
import { applyCalendarImport, createImportRule } from "@/data/repo/setup";
import type { StorageAdapter } from "@/data/adapter";
import type { Row } from "@/data/schema";

const STAMP = "2026-12-01T00:00:00.000Z";
const slot = (hour: number): Row<"timeSlots"> => ({
  id: slotId("2026-12-10", hour, 0, "work"), date: "2026-12-10", hour, half: 0, categoryId: "work", createdAt: STAMP, updatedAt: STAMP,
});

let a: StorageAdapter;
beforeEach(async () => {
  a = createMemoryAdapter();
  await a.open();
});

describe("applyCalendarImport", () => {
  it("writes slots and new calendar rules together, skipping a keyword that already has a rule", async () => {
    await createImportRule(a, { source: "calendar", match: "Standup", targetId: "work" });
    const result = await applyCalendarImport(a, [slot(9), slot(10)], [
      { match: "standup", targetId: "work" },
      { match: " Dentist ", targetId: "health" },
      { match: "DENTIST", targetId: "health" },
    ]);
    expect(result).toEqual({ slots: 2, rules: 1 });
    expect(await a.list("timeSlots")).toHaveLength(2);
    expect((await a.list("importRules")).map((r) => [r.source, r.match, r.targetId]).sort()).toEqual([
      ["calendar", "Dentist", "health"],
      ["calendar", "Standup", "work"],
    ]);
  });

  it("saves nothing when a rule is invalid", async () => {
    await expect(applyCalendarImport(a, [slot(9)], [{ match: "  ", targetId: "work" }])).rejects.toThrow();
    expect(await a.list("timeSlots")).toEqual([]);
    expect(await a.list("importRules")).toEqual([]);
  });
});
