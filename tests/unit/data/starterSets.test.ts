import { describe, expect, it } from "vitest";
import { STARTER_SETS } from "@/data/starterSets";
import { seedStarterSet } from "@/data/repo/setup";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";

const sets = Object.entries(STARTER_SETS);
const dupes = (l: string[]) => l.filter((x, i) => l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) !== i);

describe("starter sets", () => {
  it("no set contains forbidden words", () => {
    const text = JSON.stringify(STARTER_SETS);
    expect(text).not.toMatch(/nyx|digitech|clever|lifetrack/i);
  });

  it("labels unique within each type", () => {
    for (const [, s] of sets) {
      expect(dupes(s.categories.map((c) => c.label))).toEqual([]);
      expect(dupes(s.habits.map((c) => c.label))).toEqual([]);
      expect(dupes(s.metrics.map((c) => c.label))).toEqual([]);
      expect(dupes(s.moneyCategories.map((c) => c.label))).toEqual([]);
      expect(dupes(s.weeklyGroups)).toEqual([]);
    }
  });

  it("exactly one countsAsSleep per non-blank set", () => {
    for (const [, s] of sets) expect(s.categories.filter((c) => c.countsAsSleep)).toHaveLength(1);
  });

  it("seeds settings, rows and the chosen weight unit in one go", async () => {
    const a = createMemoryAdapter();
    await a.open();
    await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), weightUnit: "lb" });
    const settings = await a.get("settings", "settings");
    expect(settings).toMatchObject({ onboarded: true, appName: "Realistic Tracker", weightUnit: "lb", schemaVersion: 1 });
    expect(settings?.firstUsedAt).toBeTruthy();
    expect((await a.list("categories")).map((c) => c.label)).toEqual(["Sleep"]);
    expect((await a.list("metrics")).map((m) => [m.label, m.unit])).toEqual([["Weight", "lb"]]);
    expect(await a.list("weeklyTaskGroups")).toHaveLength(1);
    await expect(seedStarterSet(a, "blank", guessDefaults("en-US"))).rejects.toThrow();
  });
});
