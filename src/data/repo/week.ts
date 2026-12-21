import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { Row } from "../schema";
import { addDays, type DateStr } from "@/lib/dates";

const now = () => new Date().toISOString();

/**
 * Tasks whose stored weekStart falls inside the displayed week, so a task made under one
 * week-start setting still shows in the week that contains it after the setting changes.
 * Ordered by group sortOrder, then task sortOrder.
 */
export async function listWeekTasks(a: StorageAdapter, displayedWeekStart: DateStr): Promise<Row<"weeklyTasks">[]> {
  const [tasks, groups] = await Promise.all([
    a.list("weeklyTasks", { range: { field: "weekStart", from: displayedWeekStart, to: addDays(displayedWeekStart, 6) } }),
    a.list("weeklyTaskGroups"),
  ]);
  const order = new Map(groups.map((g) => [g.id, g.sortOrder]));
  const rank = (t: Row<"weeklyTasks">) => order.get(t.groupId) ?? Number.MAX_SAFE_INTEGER;
  return [...tasks].sort((x, y) => rank(x) - rank(y) || x.sortOrder - y.sortOrder);
}

export async function addWeekTask(
  a: StorageAdapter, weekStart: DateStr, groupId: string, text: string,
): Promise<Row<"weeklyTasks">> {
  return a.transaction(["weeklyTasks"], async (tx) => {
    const at = now();
    const siblings = await tx.list("weeklyTasks", { eq: { weekStart, groupId } });
    const row = {
      id: uuid(), weekStart, groupId, text: text.trim(), done: false,
      sortOrder: siblings.reduce((m, t) => Math.max(m, t.sortOrder + 1), 0), createdAt: at, updatedAt: at,
    };
    await tx.put("weeklyTasks", row);
    return row;
  });
}

async function patch(a: StorageAdapter, id: string, p: Partial<Pick<Row<"weeklyTasks">, "text" | "done">>) {
  await a.transaction(["weeklyTasks"], async (tx) => {
    const old = await tx.get("weeklyTasks", id);
    if (old) await tx.put("weeklyTasks", { ...old, ...p, updatedAt: now() });
  });
}

export const toggleWeekTask = (a: StorageAdapter, id: string, done: boolean) => patch(a, id, { done });
export const updateWeekTask = (a: StorageAdapter, id: string, text: string) => patch(a, id, { text: text.trim() });

export async function deleteWeekTask(a: StorageAdapter, id: string): Promise<Row<"weeklyTasks">> {
  return a.transaction(["weeklyTasks"], async (tx) => {
    const row = await tx.get("weeklyTasks", id);
    if (!row) throw new Error("That task no longer exists");
    await tx.delete("weeklyTasks", id);
    return row;
  });
}

/** Undo of deleteWeekTask: same id. */
export async function restoreWeekTask(a: StorageAdapter, row: Row<"weeklyTasks">): Promise<void> {
  await a.put("weeklyTasks", row);
}
