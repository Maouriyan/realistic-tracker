import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { StorageAdapter } from "@/data/adapter";
import { addTransaction, createAccount, lendMoney, recordPayment } from "@/data/repo/money";
import { createImportRule, createItem } from "@/data/repo/setup";
import { slotId } from "@/data/ids";
import { backupFilename, exportBackupFile, exportWorkbook } from "@/backup/export";
import { HALF_HOUR_COLUMNS, SHEETS } from "@/backup/layout";
import { parseDateStr, toDateStr } from "@/lib/dates";

const stamp = { createdAt: "2026-12-21T08:00:00.000Z", updatedAt: "2026-12-21T08:00:00.000Z" };

/** Writes and re-reads the workbook, as a user's Excel (or the importer) would see it. */
const roundTrip = (wb: XLSX.WorkBook) =>
  XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx", cellDates: true }), { type: "array", cellDates: true });
const rows = (wb: XLSX.WorkBook, sheet: string) =>
  XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheet], { defval: null });
const header = (wb: XLSX.WorkBook, sheet: string) =>
  (XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1 })[0] ?? []) as string[];

describe("backup export", () => {
  let a: StorageAdapter;

  beforeEach(async () => {
    a = createMemoryAdapter();
    await a.open();
    await a.put("settings", {
      id: "settings", ...stamp, appName: "Realistic Tracker", currency: "USD", locale: "en-US", weightUnit: "kg",
      weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7, lastBackupAt: null, onboarded: true,
      schemaVersion: 1, firstUsedAt: stamp.createdAt, backupSnoozedUntil: null,
    });
  });
  afterEach(() => vi.useRealTimers());

  const category = (label: string, extra: Partial<{ countsAsSleep: boolean }> = {}) =>
    createItem(a, "categories", { label, color: "#fecaca", countsAsSleep: false, ...extra });

  it("sheet order and headers match SHEETS exactly", async () => {
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    expect(wb.SheetNames).toEqual(SHEETS.map((s) => s.name));
    for (const s of SHEETS) {
      const h = header(wb, s.name);
      expect(h.slice(0, s.columns.length), s.name).toEqual([...s.columns]);
      if (!("dynamic" in s)) expect(h, s.name).toEqual([...s.columns]);
    }
    expect(SHEETS.find((s) => s.name === "Hours")!.columns).toHaveLength(49);
  });

  it('Hours row for 2026-12-21 has "Sleep" at 00:00 and "Food + Family" at 13:00', async () => {
    const sleep = await category("Sleep", { countsAsSleep: true });
    const family = await category("Family");
    const food = await category("Food");
    const put = (hour: number, half: 0 | 1, c: { id: string }) =>
      a.put("timeSlots", { id: slotId("2026-12-21", hour, half, c.id), ...stamp, date: "2026-12-21", hour, half, categoryId: c.id });
    await put(0, 0, sleep);
    await put(13, 0, food);
    await put(13, 0, family);
    await put(13, 1, family);
    // a day with no data is not written
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    const hours = rows(wb, "Hours");
    expect(hours).toHaveLength(1);
    expect(hours[0]["00:00"]).toBe("Sleep");
    // Family was created before Food here, so Family sorts first; the order follows category sortOrder.
    expect(hours[0]["13:00"]).toBe("Family + Food");
    expect(hours[0]["13:30"]).toBe("Family");
    expect(hours[0]["00:30"]).toBeNull();
    expect(Object.keys(hours[0])).toEqual(["Date", ...HALF_HOUR_COLUMNS]);
    expect(toDateStr(hours[0].Date as Date)).toBe("2026-12-21");
  });

  it("Hours joins labels by category sort order", async () => {
    const food = await category("Food");
    const family = await category("Family");
    for (const c of [family, food]) {
      await a.put("timeSlots", { id: slotId("2026-12-21", 13, 0, c.id), ...stamp, date: "2026-12-21", hour: 13, half: 0, categoryId: c.id });
    }
    const hours = rows(roundTrip(exportWorkbook(await a.snapshot())), "Hours");
    expect(hours[0]["13:00"]).toBe("Food + Family");
  });

  it("habit columns use labels, no duplicate headers", async () => {
    const water = await createItem(a, "habits", { label: "Water", kind: "build", target: 8, unit: "glasses" });
    const clash = await createItem(a, "habits", { label: "date", kind: "build", target: 1, unit: null });
    const arch = await createItem(a, "habits", { label: "Old habit", kind: "avoid", target: 1, unit: null });
    await a.put("habitLogs", { id: "hl1", ...stamp, date: "2026-12-20", habitId: water.id, count: 5 });
    await a.put("habitLogs", { id: "hl2", ...stamp, date: "2026-12-20", habitId: clash.id, count: 1 });
    await a.put("habitLogs", { id: "hl3", ...stamp, date: "2026-12-19", habitId: arch.id, count: 0 });
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    const h = header(wb, "Habits");
    expect(h.slice(0, 1)).toEqual(["Date"]);
    expect(h).toContain("Water");
    expect(h).toContain("Old habit");
    expect(h).not.toContain("date");
    expect(h).toContain("date (2)");
    expect(new Set(h.map((x) => x.toLowerCase())).size).toBe(h.length);
    const data = rows(wb, "Habits");
    expect(data.map((r) => toDateStr(r.Date as Date))).toEqual(["2026-12-19", "2026-12-20"]);
    expect(data[1].Water).toBe(5);
    expect(data[0]["Old habit"]).toBe(0);
  });

  it("Daily has mood, balance and one column per metric as label (unit)", async () => {
    const m = await createItem(a, "metrics", { label: "Weight", unit: "kg", decimals: 1 });
    await createItem(a, "metrics", { label: "Mood", unit: "", decimals: 0 });
    await a.put("moods", { id: "mood:2026-12-20", ...stamp, date: "2026-12-20", score: 4 });
    await a.put("dailyBalances", { id: "bal:2026-12-20", ...stamp, date: "2026-12-20", amount: 1234.5 });
    await a.put("metricLogs", { id: "ml1", ...stamp, date: "2026-12-21", metricId: m.id, value: 70.5 });
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    expect(header(wb, "Daily")).toEqual(["Date", "Mood", "Balance", "Weight (kg)", "Mood (2)"]);
    const data = rows(wb, "Daily");
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ Mood: 4, Balance: 1234.5, "Weight (kg)": null });
    expect(data[1]).toMatchObject({ Mood: null, "Weight (kg)": 70.5 });
  });

  it("transaction Category is label, uncategorised is blank", async () => {
    const food = await createItem(a, "moneyCategories", { label: "Groceries", kind: "expense", color: "#fff", monthlyBudget: null });
    const bank = await createAccount(a, { name: "HDFC Savings", kind: "bank", balance: 1000 });
    const draft = { date: "2026-12-20", amount: 250.75, type: "expense" as const, reimbursable: false, accountId: bank.id, toAccountId: null, note: "", importBatchId: null, importHash: null };
    await addTransaction(a, { ...draft, moneyCategoryId: food.id, note: "weekly shop" });
    await a.put("transactions", {
      id: "tx2", ...stamp, ...draft, date: "2026-12-21", amount: 10, moneyCategoryId: null, reimbursable: true,
    });
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    const tx = rows(wb, "Transactions");
    expect(tx).toHaveLength(2);
    expect(tx[0]).toMatchObject({ Type: "expense", Amount: 250.75, Category: "Groceries", Account: "HDFC Savings", "To account": null, "Get back": null, Note: "weekly shop" });
    expect(toDateStr(tx[0].Date as Date)).toBe("2026-12-20");
    expect(typeof tx[0].id).toBe("string");
    expect(tx[1]).toMatchObject({ Category: null, "Get back": "Yes", Note: null });
    // id and updatedAt are the last two columns
    expect(header(wb, "Transactions").slice(-2)).toEqual(["id", "updatedAt"]);
  });

  it("owed sheets link by label and settled is a date", async () => {
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 500 });
    const r = await lendMoney(a, { who: "Sam", reason: "Lunch", amount: 100, date: "2026-12-10", dueDate: "2026-12-30", fromAccountId: bank.id });
    await recordPayment(a, r.id, { date: "2026-12-15", amount: 100, toAccountId: bank.id, note: "thanks" });
    const wb = roundTrip(exportWorkbook(await a.snapshot()));
    const owed = rows(wb, "Owed to me");
    expect(owed[0]).toMatchObject({ Who: "Sam", Kind: "lent", Reason: "Lunch", Amount: 100, "From account": "Bank", id: r.id });
    expect(toDateStr(owed[0]["Due date"] as Date)).toBe("2026-12-30");
    expect(owed[0].Settled).toBeInstanceOf(Date);
    expect(rows(wb, "Owed payments")[0]).toMatchObject({ "Owed id": r.id, Who: "Sam", Amount: 100, "Into account": "Bank", Note: "thanks" });
    const hist = rows(wb, "Account history");
    expect(hist.length).toBeGreaterThan(1);
    // logs written in the same millisecond have no fixed order, so find the row rather than assume its place
    expect(hist.find((h) => h.Action === "created")).toMatchObject({ Account: "Bank", Balance: 500, "Previous balance": null });
  });

  it("Tasks writes a row per task and one empty row for a block with none", async () => {
    await a.put("taskBlocks", { id: "b1", ...stamp, date: "2026-12-21", title: "Morning", start: "09:00", end: "11:00", sortOrder: 0 });
    await a.put("taskBlocks", { id: "b2", ...stamp, date: "2026-12-21", title: "Empty", start: "12:00", end: "13:00", sortOrder: 1 });
    await a.put("dailyTasks", { id: "t1", ...stamp, blockId: "b1", text: "Write", done: true, sortOrder: 0 });
    await a.put("dailyTasks", { id: "t2", ...stamp, blockId: "b1", text: "Read", done: false, sortOrder: 1 });
    const tasks = rows(roundTrip(exportWorkbook(await a.snapshot())), "Tasks");
    expect(tasks.map((t) => [t.Block, t.Task, t.Done, t.Order, t.id])).toEqual([
      ["Morning", "Write", "Yes", 0, "t1"],
      ["Morning", "Read", null, 1, "t2"],
      ["Empty", null, null, null, null],
    ]);
    expect(tasks[0]).toMatchObject({ Start: "09:00", End: "11:00" });
  });

  it("Import rules and weekly tasks link by label; _meta holds the JSON and version", async () => {
    const work = await category("Work");
    await createImportRule(a, { source: "calendar", match: "standup", targetId: work.id });
    const group = await createItem(a, "weeklyTaskGroups", { label: "Home", color: "#fff" });
    await a.put("weeklyTasks", { id: "w1", ...stamp, weekStart: "2026-12-21", groupId: group.id, text: "Clean", done: false, sortOrder: 0 });
    await a.put("importMappings", { id: "m1", ...stamp, bankName: "ACME", mapping: { date: "A" } });
    await a.put("dashboardLayout", { id: "layout", ...stamp, layouts: { lg: [], md: [], sm: [], xs: [] }, hidden: ["x"] });
    const now = new Date(2026, 11, 22, 9, 30);
    const wb = roundTrip(exportWorkbook(await a.snapshot(), now));
    expect(rows(wb, "Import rules")).toEqual([{ Source: "calendar", Keyword: "standup", Target: "Work", Order: 0 }]);
    expect(rows(wb, "Weekly tasks")[0]).toMatchObject({ Group: "Home", Task: "Clean", id: "w1" });
    const meta = Object.fromEntries(rows(wb, "_meta").map((r) => [r.Key, r.Value]));
    expect(meta.schemaVersion).toBe(1);
    expect(meta.exportedAt).toBe(now.toISOString());
    expect(JSON.parse(meta.dashboardLayout as string).hidden).toEqual(["x"]);
    expect(JSON.parse(meta.importMappings as string)).toMatchObject([{ bankName: "ACME", mapping: { date: "A" } }]);
  });

  it("Preferences lists every setting except id", async () => {
    const prefs = Object.fromEntries(rows(roundTrip(exportWorkbook(await a.snapshot())), "Preferences").map((r) => [r.Key, r.Value]));
    expect(prefs).not.toHaveProperty("id");
    expect(prefs).toMatchObject({ appName: "Realistic Tracker", onboarded: "Yes", schemaVersion: 1, backupReminderDays: 7, lastBackupAt: null });
  });

  it("an empty snapshot still produces every sheet with headers", async () => {
    const empty = createMemoryAdapter();
    await empty.open();
    const wb = roundTrip(exportWorkbook(await empty.snapshot()));
    expect(wb.SheetNames).toEqual(SHEETS.map((s) => s.name));
  });

  it("filename uses today's date and the backup time is recorded in settings and the file", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 22, 23, 59));
    const { blob, filename } = await exportBackupFile(a);
    expect(filename).toBe("realistic-tracker-backup-2026-12-22.xlsx");
    expect(backupFilename(new Date(2027, 0, 5, 0, 1))).toBe("realistic-tracker-backup-2027-01-05.xlsx");
    const at = new Date(2026, 11, 22, 23, 59).toISOString();
    expect((await a.get("settings", "settings"))?.lastBackupAt).toBe(at);
    const wb = XLSX.read(await blob.arrayBuffer(), { type: "array", cellDates: true });
    const prefs = Object.fromEntries(rows(wb, "Preferences").map((r) => [r.Key, r.Value]));
    expect(prefs.lastBackupAt).toBe(at);
  });

  it("date cells show as dates, and as date and time only when there is a time", async () => {
    await a.put("journal", { id: "j:2026-12-21", ...stamp, date: "2026-12-21", text: "x" });
    await createAccount(a, { name: "Bank", kind: "bank", balance: 5 });
    const wb = exportWorkbook(await a.snapshot());
    expect(wb.Sheets.Journal.A2).toMatchObject({ t: "d", z: "yyyy-mm-dd" });
    expect(wb.Sheets["Account history"].A2).toMatchObject({ t: "d", z: "yyyy-mm-dd hh:mm" });
  });

  it("dates survive the file as the same local calendar day", async () => {
    await a.put("journal", { id: "j:2026-03-29", ...stamp, date: "2026-03-29", text: "dst" });
    await a.put("journal", { id: "j:2026-01-01", ...stamp, date: "2026-01-01", text: "ny" });
    const j = rows(roundTrip(exportWorkbook(await a.snapshot())), "Journal");
    expect(j.map((r) => toDateStr(r.Date as Date))).toEqual(["2026-01-01", "2026-03-29"]);
    expect((j[0].Date as Date).getTime()).toBe(parseDateStr("2026-01-01").getTime());
  });
});
