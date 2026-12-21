import { beforeEach, describe, expect, it } from "vitest";
import type { StorageAdapter } from "@/data/adapter";
import {
  addWeekTask, deleteWeekTask, listWeekTasks, restoreWeekTask, toggleWeekTask, updateWeekTask,
} from "@/data/repo/week";
import { createItem } from "@/data/repo/setup";
import { weekStartOf } from "@/lib/dates";
import { ADAPTERS } from "./adapters";

describe.each(ADAPTERS)("%s adapter", (_name, make) => {
  let a: StorageAdapter;
  beforeEach(() => {
    a = make();
  });

  // 2026-12-21 is a Monday; Sunday-start week containing it starts 2026-12-20.
  const MON = "2026-12-21";
  const texts = async (ws: string) => (await listWeekTasks(a, ws)).map((t) => t.text);

  describe("weekly tasks across week-start changes", () => {
    it("task stored with Monday weekStart shows in Sunday-start week containing it", async () => {
      await addWeekTask(a, MON, "g", "plan");
      expect(weekStartOf(MON, "sun")).toBe("2026-12-20");
      expect(await texts("2026-12-20")).toEqual(["plan"]);
    });
    it("and in Monday-start week", async () => {
      await addWeekTask(a, MON, "g", "plan");
      expect(await texts(weekStartOf("2026-12-24", "mon"))).toEqual(["plan"]);
    });
    it("not in the following week", async () => {
      await addWeekTask(a, MON, "g", "plan");
      expect(await texts("2026-12-27")).toEqual([]);
      expect(await texts("2026-12-28")).toEqual([]);
    });
  });

  describe("weekly task writes", () => {
    it("orders by group sortOrder then task order", async () => {
      const g1 = await createItem(a, "weeklyTaskGroups", { label: "Home", color: "#fff" });
      const g2 = await createItem(a, "weeklyTaskGroups", { label: "Work", color: "#fff" });
      await addWeekTask(a, MON, g2.id, "w1");
      await addWeekTask(a, MON, g1.id, "h1");
      await addWeekTask(a, MON, g1.id, "h2");
      expect(await texts(MON)).toEqual(["h1", "h2", "w1"]);
    });
    it("toggle, update, delete and restore with the same id", async () => {
      const t = await addWeekTask(a, MON, "g", " x ");
      expect(t.text).toBe("x");
      await toggleWeekTask(a, t.id, true);
      await updateWeekTask(a, t.id, " y ");
      const row = await deleteWeekTask(a, t.id);
      expect(row).toMatchObject({ id: t.id, text: "y", done: true });
      expect(await texts(MON)).toEqual([]);
      await restoreWeekTask(a, row);
      expect((await listWeekTasks(a, MON))[0]).toMatchObject({ id: t.id, text: "y", done: true });
    });
  });
});
