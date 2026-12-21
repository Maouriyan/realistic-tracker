import type { StorageAdapter } from "../adapter";
import { balanceId, habitLogId, journalId, metricLogId, moodId, slotId, uuid } from "../ids";
import type { Row } from "../schema";
import type { DateStr } from "@/lib/dates";
import { minorDigits, roundToMinor } from "@/domain/money";

export type Half = { hour: number; half: 0 | 1 };

const now = () => new Date().toISOString();

/** Put a per-day fact under its natural-key id, keeping the original createdAt on update. */
async function upsert<T extends "habitLogs" | "moods" | "metricLogs" | "dailyBalances" | "journal">(
  a: StorageAdapter,
  table: T,
  id: string,
  fields: Omit<Row<T>, "id" | "createdAt" | "updatedAt">,
) {
  const at = now();
  const old = await a.get(table, id);
  await a.put(table, { ...fields, id, createdAt: old?.createdAt ?? at, updatedAt: at } as unknown as Row<T>);
}

// ---- hours ----

const slotRow = (date: DateStr, h: Half, categoryId: string): Row<"timeSlots"> => {
  const at = now();
  return { id: slotId(date, h.hour, h.half, categoryId), date, hour: h.hour, half: h.half, categoryId, createdAt: at, updatedAt: at };
};

export async function toggleSlot(
  a: StorageAdapter, date: DateStr, hour: number, half: 0 | 1, categoryId: string, on: boolean,
): Promise<void> {
  if (on) await assignRange(a, date, [{ hour, half }], categoryId);
  else await a.delete("timeSlots", slotId(date, hour, half, categoryId));
}

/** Adds the category to every half; categories already there stay. */
export async function assignRange(a: StorageAdapter, date: DateStr, halves: Half[], categoryId: string): Promise<void> {
  await a.transaction(["timeSlots"], async (tx) => {
    const existing = new Set((await tx.list("timeSlots", { eq: { date } })).map((s) => s.id));
    await tx.putMany(
      "timeSlots",
      halves.filter((h) => !existing.has(slotId(date, h.hour, h.half, categoryId))).map((h) => slotRow(date, h, categoryId)),
    );
  });
}

/** Removes every category from the given halves. */
export async function clearHalves(a: StorageAdapter, date: DateStr, halves: Half[]): Promise<void> {
  const keys = new Set(halves.map((h) => `${h.hour}-${h.half}`));
  await a.transaction(["timeSlots"], async (tx) => {
    const rows = await tx.list("timeSlots", { eq: { date } });
    await tx.deleteMany("timeSlots", rows.filter((s) => keys.has(`${s.hour}-${s.half}`)).map((s) => s.id));
  });
}

// ---- habits, mood, numbers, balance ----

export async function setHabitCount(a: StorageAdapter, date: DateStr, habitId: string, count: number): Promise<void> {
  const id = habitLogId(date, habitId);
  if (count <= 0) await a.delete("habitLogs", id);
  else await upsert(a, "habitLogs", id, { date, habitId, count });
}

/** Adds `delta` to the habit's count inside one transaction, so quick taps never lose one. Floors at 0. */
export async function bumpHabit(a: StorageAdapter, date: DateStr, habitId: string, delta: number): Promise<void> {
  await a.transaction(["habitLogs"], async (tx) => {
    const old = (await tx.get("habitLogs", habitLogId(date, habitId)))?.count ?? 0;
    await setHabitCount(tx, date, habitId, Math.max(0, old + delta));
  });
}

export async function setMood(a: StorageAdapter, date: DateStr, score: number | null): Promise<void> {
  if (score === null) await a.delete("moods", moodId(date));
  else await upsert(a, "moods", moodId(date), { date, score });
}

export async function setMetric(a: StorageAdapter, date: DateStr, metricId: string, value: number | null): Promise<void> {
  const id = metricLogId(date, metricId);
  if (value === null) await a.delete("metricLogs", id);
  else await upsert(a, "metricLogs", id, { date, metricId, value });
}

/** Sets (or, with null, clears) the day's balance, rounded to the currency's minor units. */
export async function setDailyBalance(a: StorageAdapter, date: DateStr, amount: number | null): Promise<void> {
  if (amount === null) await a.delete("dailyBalances", balanceId(date));
  else {
    const digits = minorDigits((await a.get("settings", "settings"))?.currency);
    await upsert(a, "dailyBalances", balanceId(date), { date, amount: roundToMinor(amount, digits) });
  }
}

// ---- task blocks ----

export type BlockInput = { date: DateStr; title: string; start: string; end: string };
export type DeletedBlock = { block: Row<"taskBlocks">; tasks: Row<"dailyTasks">[] };

export async function addBlock(a: StorageAdapter, input: BlockInput): Promise<Row<"taskBlocks">> {
  return a.transaction(["taskBlocks"], async (tx) => {
    const at = now();
    const row = {
      id: uuid(), ...input, title: input.title.trim(),
      sortOrder: (await tx.list("taskBlocks", { eq: { date: input.date } })).length, createdAt: at, updatedAt: at,
    };
    await tx.put("taskBlocks", row);
    return row;
  });
}

export async function updateBlock(
  a: StorageAdapter, id: string, patch: Partial<Pick<BlockInput, "title" | "start" | "end">>,
): Promise<void> {
  await a.transaction(["taskBlocks"], async (tx) => {
    const old = await tx.get("taskBlocks", id);
    if (!old) return;
    await tx.put("taskBlocks", {
      ...old, ...patch, title: (patch.title ?? old.title).trim(), updatedAt: now(),
    });
  });
}

export async function deleteBlock(a: StorageAdapter, id: string): Promise<DeletedBlock> {
  return a.transaction(["taskBlocks", "dailyTasks"], async (tx) => {
    const block = await tx.get("taskBlocks", id);
    if (!block) throw new Error("That block no longer exists");
    const tasks = await tx.list("dailyTasks", { eq: { blockId: id } });
    await tx.deleteMany("dailyTasks", tasks.map((t) => t.id));
    await tx.delete("taskBlocks", id);
    return { block, tasks };
  });
}

/** Undo of deleteBlock: same ids. */
export async function restoreBlock(a: StorageAdapter, deleted: DeletedBlock): Promise<void> {
  await a.transaction(["taskBlocks", "dailyTasks"], async (tx) => {
    await tx.put("taskBlocks", deleted.block);
    await tx.putMany("dailyTasks", deleted.tasks);
  });
}

export async function addTask(a: StorageAdapter, blockId: string, text: string): Promise<Row<"dailyTasks">> {
  return a.transaction(["dailyTasks"], async (tx) => {
    const at = now();
    const siblings = await tx.list("dailyTasks", { eq: { blockId } });
    const row = {
      id: uuid(), blockId, text: text.trim(), done: false,
      sortOrder: siblings.reduce((m, t) => Math.max(m, t.sortOrder + 1), 0), createdAt: at, updatedAt: at,
    };
    await tx.put("dailyTasks", row);
    return row;
  });
}

async function patchTask(a: StorageAdapter, id: string, patch: Partial<Pick<Row<"dailyTasks">, "text" | "done">>) {
  await a.transaction(["dailyTasks"], async (tx) => {
    const old = await tx.get("dailyTasks", id);
    if (old) await tx.put("dailyTasks", { ...old, ...patch, updatedAt: now() });
  });
}

export const toggleTask = (a: StorageAdapter, id: string, done: boolean) => patchTask(a, id, { done });
export const updateTask = (a: StorageAdapter, id: string, text: string) => patchTask(a, id, { text: text.trim() });

export async function deleteTask(a: StorageAdapter, id: string): Promise<Row<"dailyTasks">> {
  return a.transaction(["dailyTasks"], async (tx) => {
    const row = await tx.get("dailyTasks", id);
    if (!row) throw new Error("That task no longer exists");
    await tx.delete("dailyTasks", id);
    return row;
  });
}

/** Undo of deleteTask: same id. */
export async function restoreTask(a: StorageAdapter, row: Row<"dailyTasks">): Promise<void> {
  await a.put("dailyTasks", row);
}

// ---- journal ----

/** Saves the day's text; blank text removes the entry. */
export async function setJournal(a: StorageAdapter, date: DateStr, text: string): Promise<void> {
  if (text.trim() === "") await a.delete("journal", journalId(date));
  else await upsert(a, "journal", journalId(date), { date, text });
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Appends "HH:mm — line" on a new line (24 h, as stored text). */
export async function appendJournal(a: StorageAdapter, date: DateStr, line: string, at: Date = new Date()): Promise<void> {
  await a.transaction(["journal"], async (tx) => {
    const old = (await tx.get("journal", journalId(date)))?.text ?? "";
    const entry = `${pad(at.getHours())}:${pad(at.getMinutes())} — ${line}`;
    await setJournal(tx, date, old ? `${old}\n${entry}` : entry);
  });
}
