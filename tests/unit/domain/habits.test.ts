import { describe, expect, it } from "vitest";
import { isDone, monthGrid, streaks } from "@/domain/habits";
import type { Row } from "@/data/schema";

const T = "2026-12-22T00:00:00.000Z";
const habit = (over: Partial<Row<"habits">> = {}): Row<"habits"> => ({
  id: "h1", label: "H", kind: "build", target: 1, unit: null, sortOrder: 0, archived: false,
  createdAt: "2026-12-01T12:00:00", updatedAt: T, ...over,
});
const counts = (o: Record<string, number>) => new Map(Object.entries(o));

describe("isDone", () => {
  it("target 8 glasses: 7 not done, 8 done", () => {
    const h = habit({ target: 8 });
    expect(isDone(h, 7)).toBe(false);
    expect(isDone(h, 8)).toBe(true);
  });
  it("avoid is done only at zero", () => {
    expect(isDone(habit({ kind: "avoid" }), 0)).toBe(true);
    expect(isDone(habit({ kind: "avoid" }), 1)).toBe(false);
  });
});

describe("streaks", () => {
  it("avoid habit with no logs since creation has streak = days since creation", () => {
    const h = habit({ kind: "avoid", createdAt: "2026-12-17T09:00:00" });
    expect(streaks(h, new Map(), "2026-12-22")).toEqual({ current: 6, best: 6 });
  });
  it("avoid slip today breaks the streak", () => {
    const h = habit({ kind: "avoid", createdAt: "2026-12-17T09:00:00" });
    expect(streaks(h, counts({ "2026-12-22": 2 }), "2026-12-22")).toEqual({ current: 0, best: 5 });
  });
  it("build streak survives unfinished today", () => {
    const c = counts({ "2026-12-19": 1, "2026-12-20": 1, "2026-12-21": 1 });
    expect(streaks(habit(), c, "2026-12-22")).toEqual({ current: 3, best: 3 });
  });
  it("build streak counts today when done", () => {
    const c = counts({ "2026-12-21": 1, "2026-12-22": 1 });
    expect(streaks(habit(), c, "2026-12-22").current).toBe(2);
  });
  it("best streak across a gap", () => {
    const c = counts({
      "2026-12-01": 1, "2026-12-02": 1, "2026-12-03": 1, "2026-12-04": 1,
      "2026-12-08": 1, "2026-12-09": 1,
    });
    expect(streaks(habit(), c, "2026-12-09")).toEqual({ current: 2, best: 4 });
  });
  it("days before creation never count", () => {
    const c = counts({ "2026-11-30": 1, "2026-12-01": 1 });
    expect(streaks(habit(), c, "2026-12-01")).toEqual({ current: 1, best: 1 });
  });
  it("today before creation gives zeros", () => {
    expect(streaks(habit(), new Map(), "2026-11-20")).toEqual({ current: 0, best: 0 });
  });
});

describe("monthGrid", () => {
  it("nulls before start and after today", () => {
    const h = habit({ createdAt: "2026-12-10T09:00:00" });
    const logs = [{ date: "2026-12-11", habitId: "h1", count: 1 }] as Row<"habitLogs">[];
    const grid = monthGrid([h], logs, "2026-12", "2026-12-12");
    expect(grid).toHaveLength(31);
    expect(grid[8].byHabit.h1).toBeNull(); // 12-09
    expect(grid[9].byHabit.h1).toBe(false); // 12-10
    expect(grid[10].byHabit.h1).toBe(true); // 12-11
    expect(grid[12].byHabit.h1).toBeNull(); // 12-13
    expect(grid[0].date).toBe("2026-12-01");
  });
});
