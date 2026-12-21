import * as XLSX from "xlsx";
import type { StorageAdapter } from "@/data/adapter";
import { updateSettings } from "@/data/repo/setup";
import type { Row, Snapshot } from "@/data/schema";
import { toDateStr } from "@/lib/dates";
import {
  APP_VERSION, HALF_HOUR_COLUMNS, LABEL_JOINER, SCHEMA_VERSION, SHEETS, YES,
  habitHeaders, metricHeader, metricHeaders, type SheetName,
} from "./layout";

/** A calendar day (YYYY-MM-DD), written as an Excel date cell with no time of day and no time zone. */
type Day = { day: string };
type Cell = string | number | Day | null;
type Line = Cell[];

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ---- cell helpers ----
const yes = (b: boolean): Cell => (b ? YES : null);
const dateCell = (s: string): Day => ({ day: s });
const dateOrNull = (s: string | null): Cell => (s ? dateCell(s) : null);
/** A moment is exported as its stored ISO 8601 UTC string, so it survives any zone exactly. */
const momentCell = (iso: string): string => iso;
/** The local calendar day of a timestamp, as a date cell. */
const dayOf = (iso: string | null): Cell => (iso ? dateCell(toDateStr(new Date(iso))) : null);
const text = (s: string | null | undefined): Cell => (s ? s : null);

const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const bySort = (a: { sortOrder: number; id: string }, b: { sortOrder: number; id: string }) =>
  cmp(a.sortOrder, b.sortOrder) || cmp(a.id, b.id);
const byDate = <T extends { date: string; id: string }>(a: T, b: T) => cmp(a.date, b.date) || cmp(a.id, b.id);

function labelMap<T extends { id: string }>(rows: T[], key: (r: T) => string): Map<string, string> {
  return new Map(rows.map((r) => [r.id, key(r)]));
}

/** Rows grouped by date, dates ascending. */
function groupByDate<T extends { date: string }>(rows: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.date);
    if (list) list.push(r);
    else map.set(r.date, [r]);
  }
  return [...map.entries()].sort(([a], [b]) => cmp(a, b));
}

// ---- sheet builders; each returns the data rows (the header row is added by `build`) ----

function preferences(s: Snapshot): Line[] {
  const settings = s.settings[0];
  if (!settings) return [];
  return Object.entries(settings)
    .filter(([key]) => key !== "id")
    .map(([key, v]): Line => [key, typeof v === "boolean" ? yes(v) : (v as string | number | null)]);
}

function setup(s: Snapshot): Line[] {
  const rows: Line[] = [];
  // Type, Label, Color, Kind, Target, Unit, Decimals, Monthly budget, Counts as sleep, Archived, Order, Created, id, updatedAt
  for (const c of [...s.categories].sort(bySort)) {
    rows.push(["Time category", c.label, c.color, null, null, null, null, null, yes(c.countsAsSleep), yes(c.archived), c.sortOrder, c.createdAt, c.id, momentCell(c.updatedAt)]);
  }
  for (const h of [...s.habits].sort(bySort)) {
    rows.push(["Habit", h.label, null, h.kind, h.target, text(h.unit), null, null, null, yes(h.archived), h.sortOrder, h.createdAt, h.id, momentCell(h.updatedAt)]);
  }
  for (const m of [...s.metrics].sort(bySort)) {
    rows.push(["Metric", m.label, null, null, null, text(m.unit), m.decimals, null, null, yes(m.archived), m.sortOrder, m.createdAt, m.id, momentCell(m.updatedAt)]);
  }
  for (const m of [...s.moneyCategories].sort(bySort)) {
    rows.push(["Money category", m.label, m.color, m.kind, null, null, null, m.monthlyBudget, null, yes(m.archived), m.sortOrder, m.createdAt, m.id, momentCell(m.updatedAt)]);
  }
  for (const g of [...s.weeklyTaskGroups].sort(bySort)) {
    rows.push(["Weekly group", g.label, g.color, null, null, null, null, null, null, yes(g.archived), g.sortOrder, g.createdAt, g.id, momentCell(g.updatedAt)]);
  }
  return rows;
}

function accounts(s: Snapshot): Line[] {
  return [...s.accounts].sort(bySort).map((a) => [a.name, a.kind, a.balance, yes(a.archived), a.sortOrder, a.id, momentCell(a.updatedAt)]);
}

function hours(s: Snapshot): Line[] {
  const rank = new Map(
    [...s.categories].sort(bySort).map((c, i) => [c.id, { i, label: c.label }] as const),
  );
  return groupByDate(s.timeSlots).map(([date, slots]) => {
    const cells: { rank: number; label: string }[][] = HALF_HOUR_COLUMNS.map(() => []);
    for (const slot of slots) {
      const cat = rank.get(slot.categoryId);
      if (cat) cells[slot.hour * 2 + slot.half].push({ rank: cat.i, label: cat.label });
    }
    return [
      dateCell(date),
      ...cells.map((c) => (c.length ? c.sort((a, b) => a.rank - b.rank).map((x) => x.label).join(LABEL_JOINER) : null)),
    ];
  });
}

function habitGrid(s: Snapshot): { header: string[]; rows: Line[] } {
  const habits = [...s.habits].sort(bySort);
  const column = new Map(habits.map((h, i) => [h.id, i] as const));
  const rows = groupByDate(s.habitLogs).map(([date, logs]): Line => {
    const cells: Cell[] = habits.map(() => null);
    for (const log of logs) {
      const i = column.get(log.habitId);
      if (i !== undefined) cells[i] = log.count;
    }
    return [dateCell(date), ...cells];
  });
  return { header: habitHeaders(habits.map((h) => h.label)), rows };
}

function dailyGrid(s: Snapshot): { header: string[]; rows: Line[] } {
  const metrics = [...s.metrics].sort(bySort);
  const column = new Map(metrics.map((m, i) => [m.id, i] as const));
  const mood = new Map(s.moods.map((m) => [m.date, m.score]));
  const balance = new Map(s.dailyBalances.map((b) => [b.date, b.amount]));
  const values = new Map<string, Map<number, number>>();
  for (const log of s.metricLogs) {
    const i = column.get(log.metricId);
    if (i === undefined) continue;
    if (!values.has(log.date)) values.set(log.date, new Map());
    values.get(log.date)!.set(i, log.value);
  }
  const dates = [...new Set([...mood.keys(), ...balance.keys(), ...values.keys()])].sort();
  const rows = dates.map((date): Line => {
    const v = values.get(date);
    return [dateCell(date), mood.get(date) ?? null, balance.get(date) ?? null, ...metrics.map((_, i) => v?.get(i) ?? null)];
  });
  return { header: metricHeaders(metrics.map((m) => metricHeader(m.label, m.unit))), rows };
}

function transactions(s: Snapshot): Line[] {
  const category = labelMap(s.moneyCategories, (c) => c.label);
  const account = labelMap(s.accounts, (a) => a.name);
  return [...s.transactions].sort(byDate).map((t) => [
    dateCell(t.date), t.type, t.amount,
    t.moneyCategoryId ? (category.get(t.moneyCategoryId) ?? null) : null,
    t.accountId ? (account.get(t.accountId) ?? null) : null,
    t.toAccountId ? (account.get(t.toAccountId) ?? null) : null,
    yes(t.reimbursable), text(t.note), t.importHash, t.importBatchId, t.id, momentCell(t.updatedAt),
  ]);
}

function owedToMe(s: Snapshot): Line[] {
  const account = labelMap(s.accounts, (a) => a.name);
  return [...s.receivables].sort(byDate).map((r) => [
    dateCell(r.date), r.who, r.kind, text(r.reason), r.amount, dateOrNull(r.dueDate),
    r.fromAccountId ? (account.get(r.fromAccountId) ?? null) : null,
    dayOf(r.settledAt), yes(r.archived), r.transactionId, r.id, momentCell(r.updatedAt),
  ]);
}

function owedPayments(s: Snapshot): Line[] {
  const account = labelMap(s.accounts, (a) => a.name);
  const who = labelMap(s.receivables, (r) => r.who);
  return [...s.receivablePayments].sort(byDate).map((p) => [
    dateCell(p.date), p.receivableId, who.get(p.receivableId) ?? null, p.amount,
    p.toAccountId ? (account.get(p.toAccountId) ?? null) : null, text(p.note), p.id,
  ]);
}

function accountHistory(s: Snapshot): Line[] {
  const account = labelMap(s.accounts, (a) => a.name);
  return [...s.accountLogs]
    .sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id))
    .map((l) => [momentCell(l.at), account.get(l.accountId) ?? null, l.action, l.balance, l.previousBalance, l.id]);
}

/** One row per task; a block with no tasks is one row with an empty Task and no task id. Tasks without a block are dropped. */
function tasks(s: Snapshot): Line[] {
  const byBlock = new Map<string, Row<"dailyTasks">[]>();
  for (const t of s.dailyTasks) {
    const list = byBlock.get(t.blockId);
    if (list) list.push(t);
    else byBlock.set(t.blockId, [t]);
  }
  const blocks = [...s.taskBlocks].sort((a, b) => cmp(a.date, b.date) || cmp(a.sortOrder, b.sortOrder) || cmp(a.id, b.id));
  return blocks.flatMap((b): Line[] => {
    const own = (byBlock.get(b.id) ?? []).sort(bySort);
    if (!own.length) return [[dateCell(b.date), b.title, b.start, b.end, null, null, null, b.sortOrder, b.id, null]];
    return own.map((t): Line => [dateCell(b.date), b.title, b.start, b.end, text(t.text), yes(t.done), t.sortOrder, b.sortOrder, b.id, t.id]);
  });
}

function weeklyTasks(s: Snapshot): Line[] {
  const group = labelMap(s.weeklyTaskGroups, (g) => g.label);
  const groupOrder = new Map(s.weeklyTaskGroups.map((g) => [g.id, g.sortOrder]));
  return [...s.weeklyTasks]
    .sort((a, b) =>
      cmp(a.weekStart, b.weekStart) || cmp(groupOrder.get(a.groupId) ?? 0, groupOrder.get(b.groupId) ?? 0) || bySort(a, b))
    .map((t) => [
      dateCell(t.weekStart), group.get(t.groupId) ?? null, text(t.text), yes(t.done), t.sortOrder, t.id, momentCell(t.updatedAt),
    ]);
}

function journal(s: Snapshot): Line[] {
  return [...s.journal].sort(byDate).map((j) => [dateCell(j.date), text(j.text)]);
}

function importRules(s: Snapshot): Line[] {
  const category = labelMap(s.categories, (c) => c.label);
  const moneyCategory = labelMap(s.moneyCategories, (c) => c.label);
  return [...s.importRules]
    .sort((a, b) => cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id))
    .map((r, i) => [
      r.source, r.match, (r.source === "calendar" ? category : moneyCategory).get(r.targetId) ?? null, i, r.id,
    ]);
}

function meta(s: Snapshot, exportedAt: Date): Line[] {
  const layout = s.dashboardLayout[0];
  const mappings = [...s.importMappings]
    .sort((a, b) => cmp(a.bankName, b.bankName))
    .map((m) => ({ id: m.id, updatedAt: m.updatedAt, bankName: m.bankName, mapping: m.mapping }));
  return [
    ["schemaVersion", SCHEMA_VERSION],
    ["exportedAt", exportedAt.toISOString()],
    ["appVersion", APP_VERSION],
    ["dashboardLayout", layout ? JSON.stringify({ layouts: layout.layouts, hidden: layout.hidden }) : null],
    ["importMappings", JSON.stringify(mappings)],
  ];
}

// ---- workbook ----

/**
 * Builds the sheet cell by cell. A day becomes a date cell holding UTC midnight of that day, so the
 * stored wall-clock is the calendar day itself in every time zone, with no time of day.
 */
function sheetOf(lines: Line[]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  let lastCol = 0;
  lines.forEach((line, r) =>
    line.forEach((cell, c) => {
      lastCol = Math.max(lastCol, c);
      if (cell === null) return;
      const addr = XLSX.utils.encode_cell({ r, c });
      if (typeof cell === "string") ws[addr] = { t: "s", v: cell };
      else if (typeof cell === "number") ws[addr] = { t: "n", v: cell };
      else {
        const [y, m, d] = cell.day.split("-").map(Number);
        ws[addr] = { t: "d", v: new Date(Date.UTC(y, m - 1, d)), z: "yyyy-mm-dd" };
      }
    }),
  );
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lines.length - 1, c: lastCol } });
  return ws;
}

/** Builds the backup workbook. `now` is only a seam for tests. */
export function exportWorkbook(snapshot: Snapshot, now: Date = new Date()): XLSX.WorkBook {
  const habits = habitGrid(snapshot);
  const daily = dailyGrid(snapshot);
  const data: Record<SheetName, { header?: readonly string[]; rows: Line[] }> = {
    Preferences: { rows: preferences(snapshot) },
    Setup: { rows: setup(snapshot) },
    Accounts: { rows: accounts(snapshot) },
    Hours: { rows: hours(snapshot) },
    Habits: { header: ["Date", ...habits.header], rows: habits.rows },
    Daily: { header: ["Date", "Mood", "Balance", ...daily.header], rows: daily.rows },
    Transactions: { rows: transactions(snapshot) },
    "Owed to me": { rows: owedToMe(snapshot) },
    "Owed payments": { rows: owedPayments(snapshot) },
    "Account history": { rows: accountHistory(snapshot) },
    Tasks: { rows: tasks(snapshot) },
    "Weekly tasks": { rows: weeklyTasks(snapshot) },
    Journal: { rows: journal(snapshot) },
    "Import rules": { rows: importRules(snapshot) },
    _meta: { rows: meta(snapshot, now) },
  };
  const wb = XLSX.utils.book_new();
  for (const sheet of SHEETS) {
    const { header = sheet.columns, rows } = data[sheet.name];
    XLSX.utils.book_append_sheet(wb, sheetOf([[...header], ...rows]), sheet.name);
  }
  return wb;
}

export function backupFilename(now: Date): string {
  return `realistic-tracker-backup-${toDateStr(now)}.xlsx`;
}

/**
 * Builds the backup file from everything stored, then records the backup time in settings.
 * The file itself carries that same time as `lastBackupAt`, so restoring it does not look overdue.
 */
export async function exportBackupFile(a: StorageAdapter): Promise<{ blob: Blob; filename: string }> {
  const now = new Date();
  const snapshot = await a.snapshot();
  const stamped: Snapshot = {
    ...snapshot,
    settings: snapshot.settings.map((s) => ({ ...s, lastBackupAt: now.toISOString() })),
  };
  // No cellDates: SheetJS then writes whole-number serials with a date format, which every spreadsheet app reads.
  const bytes = XLSX.write(exportWorkbook(stamped, now), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const blob = new Blob([bytes], { type: XLSX_MIME });
  if (snapshot.settings.length) await updateSettings(a, { lastBackupAt: now.toISOString() });
  return { blob, filename: backupFilename(now) };
}
