import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { SHEETS, habitHeaders, metricHeader, metricHeaders } from "@/backup/layout";
import { parseWorkbook } from "@/backup/parse";
import { prepareRestore } from "@/backup/restore";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { seedStarterSet } from "@/data/repo/setup";
import type { Snapshot } from "@/data/schema";
import { STARTER_SETS, WEIGHT_UNIT } from "@/data/starterSets";

/**
 * The Excel template (excel/realistic-tracker-template.xlsx, built by excel/build_template.py) is
 * meant to import with Settings → Data → Restore. These tests read the committed file through the
 * app's own restore path, so a template that drifts from src/backup/layout.ts fails here.
 */

const TEMPLATE = path.resolve(import.meta.dirname, "../../../excel/realistic-tracker-template.xlsx");
const bytes = () => readFileSync(TEMPLATE);
const read = (opts: XLSX.ParsingOptions = {}) => XLSX.read(bytes(), { type: "buffer", cellDates: true, ...opts });
const DATA_SHEETS: string[] = SHEETS.map((s) => s.name);
const PRO = STARTER_SETS.professional;
const EN_US = guessDefaults("en-US");

async function restore(file: File) {
  const a = createMemoryAdapter();
  await a.open();
  const plan = await prepareRestore(a, file, "replace");
  if (!plan.ok) throw new Error(`restore refused: ${JSON.stringify(plan.errors.slice(0, 5))}`);
  await plan.apply();
  return { plan, snap: await a.snapshot() };
}

const fileOf = (data: BlobPart) => new File([data], "realistic-tracker-template.xlsx");
const headerRow = (ws: XLSX.WorkSheet) => (XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, blankrows: false })[0] ?? []).map(String);

/** What the app itself seeds for the default starter set, for comparing the template's Setup against. */
async function appDefault(): Promise<Snapshot> {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "professional", EN_US);
  return a.snapshot();
}

const setupShape = (s: Snapshot) => ({
  categories: s.categories.map(({ label, color, countsAsSleep, sortOrder, archived }) => ({ label, color, countsAsSleep, sortOrder, archived })),
  habits: s.habits.map(({ label, kind, target, unit, sortOrder, archived }) => ({ label, kind, target, unit, sortOrder, archived })),
  metrics: s.metrics.map(({ label, unit, decimals, sortOrder, archived }) => ({ label, unit, decimals, sortOrder, archived })),
  moneyCategories: s.moneyCategories.map(({ label, kind, color, monthlyBudget, sortOrder, archived }) => ({ label, kind, color, monthlyBudget, sortOrder, archived })),
  weeklyTaskGroups: s.weeklyTaskGroups.map(({ label, color, sortOrder, archived }) => ({ label, color, sortOrder, archived })),
});
const bySort = <T extends { sortOrder: number }>(rows: T[]) => [...rows].sort((x, y) => x.sortOrder - y.sortOrder);

describe("Excel template layout", () => {
  it("has Start here and Dashboard, then every data sheet in layout order, then the hidden Lists helper", () => {
    const wb = read({ bookSheets: true });
    expect(wb.SheetNames).toEqual(["Start here", "Dashboard", ...DATA_SHEETS, "Lists"]);
    const hidden = read().Workbook?.Sheets?.map((s) => [s.name, s.Hidden ?? 0]);
    expect(hidden?.filter(([, h]) => h)).toEqual([["Lists", 1]]);
  });

  it("uses the exact header row from layout.ts on every data sheet", () => {
    const wb = read();
    const weight = (unit: string) => (unit === WEIGHT_UNIT ? EN_US.weightUnit : unit);
    for (const sheet of SHEETS) {
      const expected =
        sheet.name === "Habits" ? ["Date", ...habitHeaders(PRO.habits.map((h) => h.label))]
        : sheet.name === "Daily" ? ["Date", "Mood", "Balance", ...metricHeaders(PRO.metrics.map((m) => metricHeader(m.label, weight(m.unit))))]
        : [...sheet.columns];
      expect(headerRow(wb.Sheets[sheet.name]), sheet.name).toEqual(expected);
    }
  });

  it("keeps every formula off the data sheets", () => {
    const wb = read({ cellFormula: true, sheetStubs: true });
    for (const name of DATA_SHEETS) {
      const ws = wb.Sheets[name];
      const withFormula = Object.keys(ws).filter((k) => !k.startsWith("!") && (ws[k] as XLSX.CellObject).f);
      expect(withFormula, name).toEqual([]);
    }
    const dash = wb.Sheets.Dashboard;
    expect(Object.values(dash).filter((c) => (c as XLSX.CellObject)?.f).length).toBeGreaterThan(50);
  });

  it("pre-fills one Hours, Habits and Daily row per day of 2027 as real date cells", () => {
    const wb = read({ cellNF: true });
    for (const name of ["Hours", "Habits", "Daily"]) {
      const ws = wb.Sheets[name];
      const days = XLSX.utils.sheet_to_json<{ Date: Date }>(ws, { UTC: true }).map((r) => r.Date.toISOString().slice(0, 10));
      expect(days.length, name).toBe(365);
      expect(days[0]).toBe("2027-01-01");
      expect(days.at(-1)).toBe("2027-12-31");
      expect(ws.A2).toMatchObject({ t: "d", z: "yyyy-mm-dd" });
    }
  });
});

describe("Excel template import", () => {
  it("parses with zero errors and creates nothing it doesn't define", () => {
    const { errors, created, missingSheets } = parseWorkbook(read());
    expect(errors).toEqual([]);
    expect(created).toEqual([]);
    expect(missingSheets).toEqual([]);
  });

  it("restores the app's default starter set, USD preferences and no data rows", async () => {
    const { plan, snap } = await restore(fileOf(bytes()));
    expect(plan.ok && plan.warnings).toEqual([]);
    const sorted = (s: Snapshot) => ({
      ...s,
      categories: bySort(s.categories), habits: bySort(s.habits), metrics: bySort(s.metrics),
      moneyCategories: bySort(s.moneyCategories), weeklyTaskGroups: bySort(s.weeklyTaskGroups),
    });
    expect(setupShape(sorted(snap))).toEqual(setupShape(sorted(await appDefault())));
    expect(snap.categories.find((c) => c.label === "Sleep")?.countsAsSleep).toBe(true);
    expect(snap.settings[0]).toMatchObject({ currency: "USD", locale: "en-US", weekStart: "sun", weightUnit: "lb", onboarded: true });
    // the 365 pre-filled date rows in Hours, Habits and Daily make no records
    for (const t of ["timeSlots", "habitLogs", "moods", "metricLogs", "dailyBalances", "transactions", "receivables",
      "receivablePayments", "accounts", "accountLogs", "taskBlocks", "dailyTasks", "weeklyTasks", "journal", "importRules"] as const) {
      expect(snap[t], t).toEqual([]);
    }
  });
});

describe("a filled-in template", () => {
  /** A Date cell as Excel stores a typed date: a serial number with a date format. */
  const typedDate = (day: string): XLSX.CellObject => ({ t: "n", v: Date.parse(`${day}T00:00:00Z`) / 86_400_000 + 25569, z: "yyyy-mm-dd" });
  const put = (ws: XLSX.WorkSheet, addr: string, cell: XLSX.CellObject | string | number) => {
    ws[addr] = typeof cell === "object" ? cell : typeof cell === "number" ? { t: "n", v: cell } : { t: "s", v: cell };
    const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
    const at = XLSX.utils.decode_cell(addr);
    range.e.r = Math.max(range.e.r, at.r);
    range.e.c = Math.max(range.e.c, at.c);
    ws["!ref"] = XLSX.utils.encode_range(range);
  };
  /** The Hours column for a half-hour such as "09:30". */
  const hoursCol = (time: string) => {
    const [h, m] = time.split(":").map(Number);
    return XLSX.utils.encode_col(1 + h * 2 + (m === 30 ? 1 : 0));
  };

  function fillIn(): XLSX.WorkBook {
    const wb = read({ cellStyles: true });
    const hours = wb.Sheets.Hours; // row 5 is the pre-filled 2027-01-04
    for (const t of ["00:00", "00:30", "01:00", "01:30", "02:00", "02:30", "03:00", "03:30", "04:00", "04:30", "05:00", "05:30", "06:00", "06:30"]) {
      put(hours, `${hoursCol(t)}5`, "Sleep");
    }
    put(hours, `${hoursCol("09:30")}5`, "deep work ");
    put(hours, `${hoursCol("12:00")}5`, "Food + Family");
    put(hours, `${hoursCol("13:00")}5`, "Work");
    // a day outside 2027, typed in the first empty row
    put(hours, "A367", typedDate("2026-12-31"));
    put(hours, `${hoursCol("23:30")}367`, "Sleep");

    const habits = wb.Sheets.Habits; // B Exercise, C Meditate, D Drink water, E Read, F Junk food
    put(habits, "B5", "Yes");
    put(habits, "D5", 8);
    put(habits, "B6", 1);
    put(habits, "F6", 0);

    const daily = wb.Sheets.Daily; // B Mood, D Weight (lb)
    put(daily, "B5", 4);
    put(daily, "D5", 152.4);

    const accounts = wb.Sheets.Accounts;
    put(accounts, "A2", "Checking");
    put(accounts, "B2", "bank");
    put(accounts, "C2", 1200);

    const tx = wb.Sheets.Transactions; // Date, Type, Amount, Category, Account, To account, Get back
    for (const [r, row] of [
      [2, [typedDate("2027-01-04"), "expense", 42.5, "groceries", "Checking"]],
      [3, [typedDate("2027-01-05"), "income", 2500, "Salary", "checking"]],
      [4, [typedDate("2027-01-05"), "expense", 30, "Eating out", "Checking", null, "Yes"]],
    ] as const) {
      row.forEach((v, c) => v !== null && put(tx, `${XLSX.utils.encode_col(c)}${r}`, v as XLSX.CellObject | string | number));
    }

    const owed = wb.Sheets["Owed to me"];
    [typedDate("2027-01-03"), "Sam", "lent", "Concert tickets", 60].forEach((v, c) => put(owed, `${XLSX.utils.encode_col(c)}2`, v));
    const pay = wb.Sheets["Owed payments"]; // Date, Owed id (blank), Who, Amount
    put(pay, "A2", typedDate("2027-01-05"));
    put(pay, "C2", "Sam");
    put(pay, "D2", 25);
    return wb;
  }

  it("imports typed rows into the right records", async () => {
    const out = XLSX.write(fillIn(), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const { plan, snap } = await restore(fileOf(out));
    expect(plan.ok && plan.created).toEqual([]);

    const cat = new Map(snap.categories.map((c) => [c.id, c.label]));
    const slots = snap.timeSlots.map((s) => `${s.date} ${String(s.hour).padStart(2, "0")}:${s.half ? "30" : "00"} ${cat.get(s.categoryId)}`).sort();
    expect(slots.filter((s) => s.startsWith("2027-01-04") && s.endsWith("Sleep"))).toHaveLength(14);
    expect(slots.filter((s) => !s.endsWith("Sleep"))).toEqual([
      "2027-01-04 09:30 Deep work", "2027-01-04 12:00 Family", "2027-01-04 12:00 Food", "2027-01-04 13:00 Work",
    ]);
    expect(slots).toContain("2026-12-31 23:30 Sleep");
    expect(new Set(snap.timeSlots.map((s) => s.date))).toEqual(new Set(["2027-01-04", "2026-12-31"]));

    const habit = new Map(snap.habits.map((h) => [h.id, h.label]));
    expect(snap.habitLogs.map((l) => [l.date, habit.get(l.habitId), l.count]).sort()).toEqual([
      ["2027-01-04", "Drink water", 8], ["2027-01-04", "Exercise", 1], ["2027-01-05", "Exercise", 1], ["2027-01-05", "Junk food", 0],
    ]);
    expect(snap.moods).toEqual([expect.objectContaining({ date: "2027-01-04", score: 4 })]);
    const metric = new Map(snap.metrics.map((m) => [m.id, m.label]));
    expect(snap.metricLogs.map((l) => [l.date, metric.get(l.metricId), l.value])).toEqual([["2027-01-04", "Weight", 152.4]]);

    const money = new Map(snap.moneyCategories.map((c) => [c.id, c.label]));
    const account = new Map(snap.accounts.map((a) => [a.id, a.name]));
    expect(snap.accounts).toEqual([expect.objectContaining({ name: "Checking", kind: "bank", balance: 1200 })]);
    expect(snap.transactions.map((t) => [t.date, t.type, t.amount, money.get(t.moneyCategoryId!), account.get(t.accountId!), t.reimbursable]).sort()).toEqual([
      ["2027-01-04", "expense", 42.5, "Groceries", "Checking", false],
      ["2027-01-05", "expense", 30, "Eating out", "Checking", true],
      ["2027-01-05", "income", 2500, "Salary", "Checking", false],
    ]);

    expect(snap.receivables).toEqual([expect.objectContaining({ who: "Sam", kind: "lent", amount: 60, date: "2027-01-03", settledAt: null })]);
    expect(snap.receivablePayments).toEqual([expect.objectContaining({ receivableId: snap.receivables[0].id, amount: 25, date: "2027-01-05" })]);
  });
});
