import { describe, expect, it } from "vitest";
import { STARTER_SETS, type StarterSetKey } from "@/data/starterSets";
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

  const GROUPS: Record<StarterSetKey, string[]> = {
    professional: ["Big tasks", "Small tasks", "Admin", "Personal"],
    student: ["Assignments", "Exams", "Reading", "Personal"],
    freelancer: ["Client work", "Side project", "Admin", "Personal"],
    parent: ["Family", "Home", "Errands", "Personal"],
    blank: ["Tasks"],
  };

  it.each(Object.keys(STARTER_SETS) as StarterSetKey[])("seeds %s completely with weightUnit lb", async (key) => {
    const a = createMemoryAdapter();
    await a.open();
    await seedStarterSet(a, key, { ...guessDefaults("en-US"), weightUnit: "lb" });
    expect((await a.list("categories")).map((c) => c.label).sort()).toEqual(
      STARTER_SETS[key].categories.map((c) => c.label).sort(),
    );
    const metrics = await a.list("metrics");
    expect(metrics.some((m) => m.unit === "$weight")).toBe(false);
    expect(metrics.find((m) => m.label === "Weight")).toMatchObject({ unit: "lb", decimals: 1 });
    const habits = await a.list("habits");
    if (key === "blank") {
      expect(metrics.some((m) => m.label === "Steps")).toBe(false);
      expect(habits).toHaveLength(0);
    } else {
      expect(metrics.find((m) => m.label === "Steps")).toMatchObject({ unit: "steps", decimals: 0 });
      expect(habits.find((h) => h.label === "Drink water")).toMatchObject({ target: 8, unit: "glasses" });
      expect(habits.find((h) => h.label === "Junk food")?.kind).toBe("avoid");
    }
    const money = await a.list("moneyCategories");
    expect(money.filter((m) => m.kind === "expense")).toHaveLength(8);
    expect(money.filter((m) => m.kind === "income")).toHaveLength(2);
    const groups = (await a.list("weeklyTaskGroups")).sort((x, y) => x.sortOrder - y.sortOrder);
    expect(groups.map((g) => g.label)).toEqual(GROUPS[key]);
    expect(await a.list("dashboardLayout")).toHaveLength(0);
  });
});
