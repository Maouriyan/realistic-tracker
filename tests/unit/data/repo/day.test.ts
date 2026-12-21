import { beforeEach, describe, expect, it } from "vitest";
import type { StorageAdapter } from "@/data/adapter";
import { slotId } from "@/data/ids";
import {
  addBlock, addTask, bumpHabit, appendJournal, assignRange, clearHalves, deleteBlock, deleteTask, restoreBlock, restoreTask,
  setDailyBalance, setHabitCount, setJournal, setMetric, setMood, toggleSlot, toggleTask, updateBlock, updateTask,
} from "@/data/repo/day";
import { ADAPTERS } from "./adapters";

describe.each(ADAPTERS)("%s adapter", (_name, make) => {
  let a: StorageAdapter;
  const D = "2026-12-10";
  beforeEach(() => {
    a = make();
  });

  describe("hour slots", () => {
    it("toggleSlot on uses slotId; off removes it", async () => {
      await toggleSlot(a, D, 7, 1, "work", true);
      expect((await a.list("timeSlots")).map((s) => s.id)).toEqual([slotId(D, 7, 1, "work")]);
      await toggleSlot(a, D, 7, 1, "work", true); // idempotent
      expect(await a.list("timeSlots")).toHaveLength(1);
      await toggleSlot(a, D, 7, 1, "work", false);
      expect(await a.list("timeSlots")).toHaveLength(0);
    });

    it("assignRange keeps existing categories", async () => {
      await toggleSlot(a, D, 9, 0, "rest", true);
      await assignRange(a, D, [{ hour: 9, half: 0 }, { hour: 9, half: 1 }, { hour: 10, half: 0 }], "work");
      const slots = await a.list("timeSlots");
      expect(slots.map((s) => `${s.hour}:${s.half}:${s.categoryId}`).sort()).toEqual([
        "10:0:work", "9:0:rest", "9:0:work", "9:1:work",
      ]);
    });

    it("clearHalves removes every category from those halves only", async () => {
      await assignRange(a, D, [{ hour: 1, half: 0 }, { hour: 1, half: 1 }], "work");
      await toggleSlot(a, D, 1, 0, "rest", true);
      await toggleSlot(a, "2026-12-11", 1, 0, "work", true);
      await clearHalves(a, D, [{ hour: 1, half: 0 }]);
      expect((await a.list("timeSlots")).map((s) => s.id).sort()).toEqual(
        [slotId(D, 1, 1, "work"), slotId("2026-12-11", 1, 0, "work")].sort(),
      );
    });
  });

  describe("daily facts", () => {
    it("setHabitCount 0 deletes", async () => {
      await setHabitCount(a, D, "h1", 3);
      expect(await a.list("habitLogs")).toMatchObject([{ id: `hl:${D}:h1`, count: 3 }]);
      await setHabitCount(a, D, "h1", 4);
      expect(await a.list("habitLogs")).toMatchObject([{ count: 4 }]);
      await setHabitCount(a, D, "h1", 0);
      expect(await a.list("habitLogs")).toHaveLength(0);
    });

    it("setMood, setMetric and setDailyBalance upsert and null clears", async () => {
      await setMood(a, D, 4);
      await setMood(a, D, 2);
      expect(await a.list("moods")).toMatchObject([{ id: `mood:${D}`, score: 2 }]);
      await setMood(a, D, null);
      expect(await a.list("moods")).toHaveLength(0);

      await setMetric(a, D, "m1", 72.5);
      await setMetric(a, D, "m1", 0); // zero is a real value
      expect(await a.list("metricLogs")).toMatchObject([{ id: `ml:${D}:m1`, value: 0 }]);
      await setMetric(a, D, "m1", null);
      expect(await a.list("metricLogs")).toHaveLength(0);

      await setDailyBalance(a, D, 850);
      expect(await a.list("dailyBalances")).toMatchObject([{ id: `bal:${D}`, amount: 850 }]);
      await setDailyBalance(a, D, null);
      expect(await a.list("dailyBalances")).toHaveLength(0);
    });
  });

  describe("bumpHabit", () => {
    it("two concurrent bumps give count 2, and going below 0 deletes the log", async () => {
      await Promise.all([bumpHabit(a, D, "h1", 1), bumpHabit(a, D, "h1", 1)]);
      expect(await a.list("habitLogs")).toMatchObject([{ count: 2 }]);
      await bumpHabit(a, D, "h1", -5);
      expect(await a.list("habitLogs")).toHaveLength(0);
    });
  });

  describe("journal", () => {
    it("appendJournal adds timestamped line to existing text", async () => {
      await setJournal(a, D, "First thought");
      await appendJournal(a, D, "Second", new Date(2026, 11, 10, 9, 5));
      expect((await a.get("journal", `j:${D}`))!.text).toBe("First thought\n09:05 — Second");
    });

    it("appendJournal starts a new entry without a leading newline", async () => {
      await appendJournal(a, D, "Hello", new Date(2026, 11, 10, 23, 41));
      expect((await a.get("journal", `j:${D}`))!.text).toBe("23:41 — Hello");
    });

    it("setJournal with blank text removes the entry", async () => {
      await setJournal(a, D, "x");
      await setJournal(a, D, "  \n ");
      expect(await a.list("journal")).toHaveLength(0);
    });
  });

  describe("task blocks", () => {
    it("blocks and tasks can be added, edited and toggled", async () => {
      const b = await addBlock(a, { date: D, title: "Deep work", start: "09:00", end: "11:00" });
      await updateBlock(a, b.id, { title: "Writing", end: "11:30" });
      expect(await a.get("taskBlocks", b.id)).toMatchObject({ title: "Writing", start: "09:00", end: "11:30" });
      const t = await addTask(a, b.id, "Draft intro");
      await toggleTask(a, t.id, true);
      await updateTask(a, t.id, "Draft intro v2");
      expect(await a.get("dailyTasks", t.id)).toMatchObject({ text: "Draft intro v2", done: true });
    });

    it("deleteTask returns row and re-add restores it", async () => {
      const b = await addBlock(a, { date: D, title: "B", start: "09:00", end: "10:00" });
      const t = await addTask(a, b.id, "Call");
      const row = await deleteTask(a, t.id);
      expect(row).toEqual(t);
      expect(await a.list("dailyTasks")).toHaveLength(0);
      await restoreTask(a, row);
      expect(await a.get("dailyTasks", t.id)).toEqual(t);
    });

    it("deleteBlock removes its tasks and restoreBlock brings both back", async () => {
      const b = await addBlock(a, { date: D, title: "B", start: "09:00", end: "10:00" });
      const t1 = await addTask(a, b.id, "one");
      const t2 = await addTask(a, b.id, "two");
      const deleted = await deleteBlock(a, b.id);
      expect(deleted.block.id).toBe(b.id);
      expect(deleted.tasks.map((t) => t.id).sort()).toEqual([t1.id, t2.id].sort());
      expect(await a.list("taskBlocks")).toHaveLength(0);
      expect(await a.list("dailyTasks")).toHaveLength(0);
      await restoreBlock(a, deleted);
      expect(await a.list("taskBlocks")).toHaveLength(1);
      expect(await a.list("dailyTasks")).toHaveLength(2);
    });
  });
});
