import { beforeEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import type { StorageAdapter } from "@/data/adapter";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { addBlock, addTask, appendJournal, assignRange, setDailyBalance, setHabitCount, setJournal, setMetric, setMood } from "@/data/repo/day";
import {
  addReimbursableExpense, addTransaction, createAccount, lendMoney, reconcileAccount, recordPayment, type TxDraft,
} from "@/data/repo/money";
import { archiveItem, createImportRule, createItem } from "@/data/repo/setup";
import { addWeekTask } from "@/data/repo/week";
import { exportWorkbook } from "@/backup/export";
import { parseWorkbook } from "@/backup/parse";
import { TABLES, type Row, type Snapshot, type TableName } from "@/data/schema";
import { toDateStr } from "@/lib/dates";

const stamp = { createdAt: "2026-12-21T08:00:00.000Z", updatedAt: "2026-12-21T08:00:00.000Z" };

/** What the app does to a snapshot before it is a file, and what the importer sees after. */
const throughFile = (s: Snapshot) => {
  const bytes = XLSX.write(exportWorkbook(s), { type: "array", bookType: "xlsx" });
  return parseWorkbook(XLSX.read(bytes, { type: "array", cellDates: true }));
};

const SETUP_TABLES: TableName[] = ["categories", "habits", "metrics", "moneyCategories", "weeklyTaskGroups"];
/** Grid-derived tables have no timestamps in the file at all. */
const GRID = new Set<TableName>(["timeSlots", "habitLogs", "moods", "metricLogs", "dailyBalances", "journal"]);
/** Tables whose sheet carries an updatedAt (Preferences, Setup, Accounts, Transactions, Owed to me, Weekly tasks, _meta mappings). */
const HAS_UPDATED_AT = new Set<TableName>([
  "settings", ...SETUP_TABLES, "accounts", "transactions", "receivables", "weeklyTasks", "importMappings",
]);

/** The comparable form of a row: ids and every user field, minus what the file cannot carry. */
function comparable(table: TableName, r: Record<string, unknown>) {
  const { createdAt: _c, updatedAt: _u, ...rest } = r;
  const out: Record<string, unknown> = { ...rest };
  if (SETUP_TABLES.includes(table)) out.createdAt = _c;
  if (HAS_UPDATED_AT.has(table) && !GRID.has(table)) out.updatedAt = _u;
  // a settled day is a date in the file
  if (table === "receivables" && out.settledAt) out.settledAt = toDateStr(new Date(out.settledAt as string));
  return out;
}
const byId = (a: Record<string, unknown>, b: Record<string, unknown>) => ((a.id as string) < (b.id as string) ? -1 : 1);

describe("backup export → parse", () => {
  let a: StorageAdapter;
  let fixture: Snapshot;

  beforeEach(async () => {
    a = createMemoryAdapter();
    await a.open();
    await a.put("settings", {
      id: "settings", ...stamp, appName: "Realistic Tracker", currency: "INR", locale: "en-IN", weightUnit: "kg",
      weekStart: "mon", clock: "12h", theme: "dark", backupReminderDays: 14, lastBackupAt: "2026-12-20T10:00:00.500Z",
      onboarded: true, schemaVersion: 1, firstUsedAt: "2026-01-02T03:04:05.006Z", backupSnoozedUntil: null,
    });
    const sleep = await createItem(a, "categories", { label: "Sleep", color: "#bfdbfe", countsAsSleep: true });
    const food = await createItem(a, "categories", { label: "Food", color: "#fecaca", countsAsSleep: false });
    const family = await createItem(a, "categories", { label: "Family & friends", color: "#d9f99d", countsAsSleep: false });
    const old = await createItem(a, "categories", { label: "Retired", color: "#e5e7eb", countsAsSleep: false });
    await archiveItem(a, "categories", old.id);
    await assignRange(a, "2026-12-21", [{ hour: 0, half: 0 }, { hour: 0, half: 1 }], sleep.id);
    await assignRange(a, "2026-12-21", [{ hour: 13, half: 0 }, { hour: 13, half: 1 }], food.id);
    await assignRange(a, "2026-12-21", [{ hour: 13, half: 0 }], family.id); // two categories in one half
    await assignRange(a, "2026-09-06", [{ hour: 5, half: 1 }], old.id);

    const water = await createItem(a, "habits", { label: "Water", kind: "build", target: 8, unit: "glasses" });
    const clash = await createItem(a, "habits", { label: "Date", kind: "build", target: 1, unit: null });
    const quit = await createItem(a, "habits", { label: "Smoking", kind: "avoid", target: 1, unit: null });
    await archiveItem(a, "habits", quit.id);
    await setHabitCount(a, "2026-12-20", water.id, 5);
    await setHabitCount(a, "2026-12-20", clash.id, 1);
    await setHabitCount(a, "2026-12-19", quit.id, 1);

    const weight = await createItem(a, "metrics", { label: "Weight", unit: "kg", decimals: 1 });
    const moodMetric = await createItem(a, "metrics", { label: "Mood", unit: "", decimals: 0 });
    await setMood(a, "2026-12-20", 4);
    await setDailyBalance(a, "2026-12-20", 1234.5);
    await setMetric(a, "2026-12-20", weight.id, 70.5);
    await setMetric(a, "2026-12-21", moodMetric.id, 3);

    const groceries = await createItem(a, "moneyCategories", { label: "Groceries", kind: "expense", color: "#bbf7d0", monthlyBudget: 5000 });
    const pay = await createItem(a, "moneyCategories", { label: "Salary", kind: "income", color: "#a7f3d0", monthlyBudget: null });
    const bank = await createAccount(a, { name: "HDFC Savings", kind: "bank", balance: 10000 });
    const cash = await createAccount(a, { name: "Wallet", kind: "cash", balance: 500 });
    const card = await createAccount(a, { name: "Visa", kind: "credit_card", balance: 0 });
    await archiveItem(a, "accounts", card.id);
    await reconcileAccount(a, cash.id, 480);

    const draft: TxDraft = {
      date: "2026-12-20", amount: 250.75, type: "expense", reimbursable: false, moneyCategoryId: groceries.id,
      accountId: bank.id, toAccountId: null, note: "weekly shop, with “quotes”", importBatchId: null, importHash: null,
    };
    await addTransaction(a, draft);
    await addTransaction(a, { ...draft, date: "2026-12-21", amount: 90000, type: "income", moneyCategoryId: pay.id, note: "" });
    await addTransaction(a, { ...draft, date: "2026-12-21", amount: 300, type: "transfer", moneyCategoryId: null, toAccountId: cash.id, note: "ATM" });
    await addTransaction(a, { ...draft, date: "2026-12-19", amount: 12, importBatchId: "batch-1", importHash: "hash-1", note: "imported" });
    // a settled reimbursement linked to its expense, and a partly paid loan
    const { receivable: reimb } = await addReimbursableExpense(a, { ...draft, amount: 60, note: "dinner" }, { who: "Asha", dueDate: "2026-12-30" });
    await recordPayment(a, reimb.id, { date: "2026-12-22", amount: 60, toAccountId: bank.id, note: "paid" });
    const loan = await lendMoney(a, { who: "Sam", reason: "Lunch, “again”", amount: 100, date: "2026-12-10", dueDate: "2026-12-30", fromAccountId: cash.id });
    await recordPayment(a, loan.id, { date: "2026-12-15", amount: 40, toAccountId: null, note: "" });
    const archived = await lendMoney(a, { who: "Old friend", reason: "", amount: 5, date: "2026-01-01" });
    await a.put("receivables", { ...archived, archived: true });

    const morning = await addBlock(a, { date: "2026-12-21", title: "Morning", start: "09:00", end: "11:00" });
    await addBlock(a, { date: "2026-12-21", title: "Blank block", start: "12:00", end: "13:00" });
    const task = await addTask(a, morning.id, "Write");
    await a.put("dailyTasks", { ...task, done: true });
    await addTask(a, morning.id, "Read");
    const home = await createItem(a, "weeklyTaskGroups", { label: "Home", color: "#ddd6fe" });
    await createItem(a, "weeklyTaskGroups", { label: "Work", color: "#fbcfe8" });
    await addWeekTask(a, "2026-12-21", home.id, "Clean");
    await addWeekTask(a, "2026-12-21", home.id, "Cook");
    await setJournal(a, "2026-12-21", "Line one\nLine two  ");
    await appendJournal(a, "2026-12-20", "late note", new Date(2026, 11, 20, 23, 5));

    await createImportRule(a, { source: "calendar", match: "standup", targetId: food.id });
    const later = await createImportRule(a, { source: "bank", match: "BIGBASKET", targetId: groceries.id });
    await a.put("importRules", { ...later, createdAt: "2030-01-01T00:00:00.000Z" }); // oldest first needs distinct stamps
    await a.put("dashboardLayout", { id: "layout", ...stamp, layouts: { lg: [{ i: "a", x: 0, y: 0, w: 2, h: 2 }], md: [], sm: [], xs: [] }, hidden: ["b"] });
    await a.put("importMappings", { id: "m1", ...stamp, bankName: "ACME", mapping: { date: "A", amount: "B" } });
    fixture = await a.snapshot();
  });

  it("export → parse yields identical snapshot", () => {
    const { snapshot, errors, created } = throughFile(fixture);
    expect(errors).toEqual([]);
    expect(created).toEqual([]);
    for (const table of TABLES) {
      expect(fixture[table].length, `${table} is covered by the fixture`).toBeGreaterThan(0);
      const want = (fixture[table] as Row<typeof table>[]).map((r) => comparable(table, r)).sort(byId);
      const got = (snapshot[table] as Row<typeof table>[]).map((r) => comparable(table, r)).sort(byId);
      expect(got, table).toEqual(want);
    }
  });

  it("every parsed row is schema-valid as it comes out, and rows the file has no stamp for get exportedAt", async () => {
    const exportedAt = new Date("2026-12-23T01:02:03.004Z");
    const bytes = XLSX.write(exportWorkbook(fixture, exportedAt), { type: "array", bookType: "xlsx" });
    const { snapshot } = parseWorkbook(XLSX.read(bytes, { type: "array", cellDates: true }));
    const b = createMemoryAdapter();
    await b.open();
    await expect(b.replaceAll(snapshot)).resolves.not.toThrow();
    for (const t of TABLES) {
      if (HAS_UPDATED_AT.has(t) || t === "importRules") continue;
      for (const r of snapshot[t] as { updatedAt: string }[]) expect(r.updatedAt, t).toBe(exportedAt.toISOString());
    }
  });

  it("keeps the order of import rules and the sort orders of setup lists", () => {
    const { snapshot } = throughFile(fixture);
    const rules = [...snapshot.importRules].sort((x, y) => (x.createdAt < y.createdAt ? -1 : 1)).map((r) => r.match);
    expect(rules).toEqual(["standup", "BIGBASKET"]);
  });

  it("a split bill keeps both amounts and its link: 100 spent, 50 to get back, 50 counted as spending", async () => {
    const b = createMemoryAdapter();
    const bank = await createAccount(b, { name: "Bank", kind: "bank", balance: 500 });
    const { transaction, receivable } = await addReimbursableExpense(
      b,
      { date: "2026-12-20", amount: 100, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: bank.id, toAccountId: null, note: "dinner", importBatchId: null, importHash: null },
      { who: "Flatmate", amount: 50 },
    );
    const { snapshot, errors } = throughFile(await b.snapshot());
    expect(errors).toEqual([]);
    expect(snapshot.transactions).toEqual([expect.objectContaining({ id: transaction.id, amount: 100, reimbursable: true })]);
    expect(snapshot.receivables).toEqual([expect.objectContaining({ id: receivable.id, amount: 50, transactionId: transaction.id })]);
    const { reimbursedByTx, spentBetween } = await import("@/domain/budget");
    expect(spentBetween(snapshot.transactions, "2026-12-01", "2026-12-31", reimbursedByTx(snapshot.receivables))).toBe(50);
  });
});
