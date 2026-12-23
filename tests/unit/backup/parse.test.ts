import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseWorkbook } from "@/backup/parse";
import { SHEETS } from "@/backup/layout";
import { toDateStr } from "@/lib/dates";

type Aoa = unknown[][];
const utc = (s: string) => new Date(`${s}T00:00:00.000Z`);
const EXPORTED = "2026-12-22T04:05:06.789Z";
const meta: Aoa = [["Key", "Value"], ["exportedAt", EXPORTED]];

/** A workbook from rows of cells; Date values become date cells. Sheets not given are absent. */
function book(sheets: Record<string, Aoa>): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries({ _meta: meta, ...sheets })) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // aoa_to_sheet shifts Date values by the local zone; set date cells directly, holding the Date as given
    aoa.forEach((line, r) =>
      line.forEach((v, c) => {
        if (v instanceof Date) ws[XLSX.utils.encode_cell({ r, c })] = { t: "d", v, z: "yyyy-mm-dd" };
      }),
    );
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return wb;
}
const header = (sheet: string) => [...SHEETS.find((s) => s.name === sheet)!.columns];
const SETUP = header("Setup");
const setupRow = (o: Partial<Record<string, unknown>>) => SETUP.map((c) => o[c] ?? null);

describe("parseWorkbook leniency", () => {
  it('accepts text date "2026-12-21" and Excel date cell', () => {
    const wb = book({
      Journal: [["Date", "Text"], ["2026-12-21", "text date"], [utc("2026-12-20"), "date cell"]],
    });
    // and a serial number with a date format, as a file written without cellDates reads
    wb.Sheets.Journal.A4 = { t: "n", v: Date.UTC(2026, 11, 19) / 86_400_000 + 25569, z: "yyyy-mm-dd" };
    wb.Sheets.Journal.B4 = { t: "s", v: "serial" };
    wb.Sheets.Journal["!ref"] = "A1:B4";
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.journal.map((j) => [j.date, j.text]).sort()).toEqual([
      ["2026-12-19", "serial"], ["2026-12-20", "date cell"], ["2026-12-21", "text date"],
    ]);
  });

  it('accepts "1,200" and " ₹1,200 " as 1200', () => {
    const wb = book({
      Accounts: [["Name", "Kind", "Balance"], ["A", "bank", "1,200"], ["B", "cash", " ₹1,200 "], ["C", "cash", 5]],
    });
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.accounts.map((a) => a.balance)).toEqual([1200, 1200, 5]);
  });

  it("ignores trailing blank rows", () => {
    const wb = book({ Journal: [["Date", "Text"], ["2026-12-21", "x"], [null, null], ["  ", ""], [null, null]] });
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.journal).toHaveLength(1);
  });

  it('accepts reordered columns and "date" lower-case header', () => {
    const wb = book({
      Transactions: [
        [" amount ", "date", "TYPE", "Account"],
        [40, "2026-12-21", "Expense", "Bank"],
      ],
    });
    const { snapshot, errors, created } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.transactions[0]).toMatchObject({ amount: 40, date: "2026-12-21", type: "expense", updatedAt: EXPORTED });
    expect(created).toEqual([{ table: "accounts", label: "Bank" }]);
  });

  it("reads DD/MM/YYYY day-first, or month-first for en-US", () => {
    const journal: Aoa = [["Date", "Text"], ["03/04/2026", "x"]];
    expect(parseWorkbook(book({ Journal: journal })).snapshot.journal[0].date).toBe("2026-04-03");
    const us = book({ Journal: journal, Preferences: [["Key", "Value"], ["locale", "en-US"]] });
    expect(parseWorkbook(us).snapshot.journal[0].date).toBe("2026-03-04");
  });

  it("reads Yes, TRUE, 1 and x as true", () => {
    const wb = book({
      Accounts: [["Name", "Kind", "Balance", "Archived"], ["A", "bank", 1, "Yes"], ["B", "bank", 1, true], ["C", "bank", 1, 1], ["D", "bank", 1, "x"], ["E", "bank", 1, "no"]],
    });
    expect(parseWorkbook(wb).snapshot.accounts.map((a) => a.archived)).toEqual([true, true, true, true, false]);
  });

  it("reads yes, y, true, 1, x and ✓ as yes; no, n, false, 0 and blank as no", () => {
    const yes = ["yes", "Y", "TRUE", 1, "1", "X", "✓", true];
    const no = ["no", "N", "False", 0, "0", null, false];
    const rows = [...yes, ...no].map((v, i) => [`A${i}`, "bank", 1, v]);
    const { snapshot, errors } = parseWorkbook(book({ Accounts: [["Name", "Kind", "Balance", "Archived"], ...rows] }));
    expect(errors).toEqual([]);
    expect(snapshot.accounts.map((a) => a.archived)).toEqual([...yes.map(() => true), ...no.map(() => false)]);
  });

  it("reads a habit tick (Yes, x, ✓, TRUE) as a count of 1; FALSE is nothing logged", () => {
    const wb = book({
      Habits: [["Date", "Read", "Walk", "Swim", "Run", "Yoga"], ["2026-12-21", "Yes", "x", "✓", true, false], ["2026-12-22", 3, null, "no", null, null]],
    });
    const { snapshot, errors } = parseWorkbook(wb);
    const label = new Map(snapshot.habits.map((h) => [h.id, h.label]));
    expect(snapshot.habitLogs.map((l) => [l.date, label.get(l.habitId), l.count]).sort()).toEqual([
      ["2026-12-21", "Read", 1], ["2026-12-21", "Run", 1], ["2026-12-21", "Swim", 1], ["2026-12-21", "Walk", 1], ["2026-12-22", "Read", 3],
    ]);
    expect(errors).toEqual([expect.objectContaining({ sheet: "Habits", row: 3, column: "Swim", message: expect.stringContaining('"no"') })]);
  });

  it("anything else in a yes/no column is an issue naming the sheet, row and column", () => {
    const wb = book({ Accounts: [["Name", "Kind", "Balance", "Archived"], ["A", "bank", 1, "maybe"]] });
    expect(parseWorkbook(wb).errors).toEqual([
      expect.objectContaining({ sheet: "Accounts", row: 2, column: "Archived", message: expect.stringContaining("maybe") }),
    ]);
  });
});

describe("parseWorkbook validation", () => {
  it("rejects 31/02/2026 with sheet Daily row 5 column Date", () => {
    const wb = book({
      Daily: [
        ["Date", "Mood", "Balance"],
        ["2026-12-01", 3, null],
        ["2026-12-02", 4, null],
        ["2026-12-03", 5, null],
        ["31/02/2026", 2, null],
      ],
    });
    const { errors, snapshot } = parseWorkbook(wb);
    expect(errors).toEqual([expect.objectContaining({ sheet: "Daily", row: 5, column: "Date" })]);
    expect(snapshot.moods).toHaveLength(3);
  });

  it('rejects mood 7 with message "Mood must be 1–5"', () => {
    const { errors, snapshot } = parseWorkbook(book({ Daily: [["Date", "Mood", "Balance"], ["2026-12-01", 7, null]] }));
    expect(errors).toEqual([{ sheet: "Daily", row: 2, column: "Mood", message: "Mood must be 1–5" }]);
    expect(snapshot.moods).toEqual([]);
  });

  it("rejects an unknown transaction Type and leaves the row out", () => {
    const wb = book({ Transactions: [["Date", "Type", "Amount"], ["2026-12-01", "gift", 5]] });
    const { errors, snapshot } = parseWorkbook(wb);
    expect(errors).toEqual([expect.objectContaining({ sheet: "Transactions", row: 2, column: "Type" })]);
    expect(snapshot.transactions).toEqual([]);
  });

  it("rejects a text amount and a non-positive amount", () => {
    const wb = book({ Transactions: [["Date", "Type", "Amount"], ["2026-12-01", "income", "lots"], ["2026-12-01", "income", 0]] });
    const { errors } = parseWorkbook(wb);
    expect(errors.map((e) => [e.row, e.column])).toEqual([[2, "Amount"], [3, undefined]]);
  });
});

describe("parseWorkbook matching and creation", () => {
  it('unknown category "Gardening" in Hours is listed in created', () => {
    const wb = book({
      Setup: [SETUP, setupRow({ Type: "Time category", Label: "Sleep", Color: "#fecaca", Order: 0, id: "c-sleep" })],
      Hours: [header("Hours"), ["2026-12-21", "Sleep", "Gardening + Sleep", ...Array(46).fill(null)]],
    });
    const { snapshot, created, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(created).toEqual([{ table: "categories", label: "Gardening" }]);
    const gardening = snapshot.categories.find((c) => c.label === "Gardening")!;
    expect(snapshot.timeSlots.map((s) => [s.hour, s.half, s.categoryId]).sort()).toEqual(
      [[0, 0, "c-sleep"], [0, 1, gardening.id], [0, 1, "c-sleep"]].sort(),
    );
    expect(snapshot.timeSlots[0].id).toMatch(/^ts:2026-12-21:0:[01]:/);
  });

  it("matches habit and metric columns by header text, unknown headers create", () => {
    const wb = book({
      Setup: [
        SETUP,
        setupRow({ Type: "Habit", Label: "date", Kind: "build", Target: 1, Order: 0, id: "h-date" }),
        setupRow({ Type: "Metric", Label: "Weight", Unit: "kg", Decimals: 1, Order: 0, id: "m-w" }),
        setupRow({ Type: "Metric", Label: "Mood", Unit: "", Decimals: 0, Order: 1, id: "m-mood" }),
      ],
      Habits: [["Date", "date (2)", "Reading"], ["2026-12-21", 1, 2]],
      Daily: [["Date", "Mood", "Balance", "Weight (kg)", "Mood (2)", "Sleep (h)"], ["2026-12-21", 4, 10, 70.5, 3, 7]],
    });
    const { snapshot, created, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.habitLogs.map((l) => [l.id, l.count]).sort()).toEqual([
      [`hl:2026-12-21:h-date`, 1], [expect.stringMatching(/^hl:2026-12-21:/), 2],
    ].sort());
    expect(created).toEqual([{ table: "habits", label: "Reading" }, { table: "metrics", label: "Sleep" }]);
    expect(snapshot.metrics.find((m) => m.label === "Sleep")).toMatchObject({ unit: "h" });
    expect(snapshot.metricLogs.map((l) => [l.metricId, l.value]).sort()).toEqual(
      [["m-mood", 3], ["m-w", 70.5], [expect.any(String), 7]].sort(),
    );
    expect(snapshot.moods[0].score).toBe(4);
  });

  it("matches by id, links by label, and uses the file's exportedAt when updatedAt is absent", () => {
    const wb = book({
      Setup: [SETUP, setupRow({ Type: "Money category", Label: "Groceries", Kind: "expense", Color: "#fff", Order: 0, id: "mc1" })],
      Accounts: [["Name", "Kind", "Balance", "id"], ["Bank", "bank", 10, "a1"]],
      Transactions: [
        ["Date", "Type", "Amount", "Category", "Account", "id", "updatedAt"],
        ["2026-12-21", "expense", 5, "groceries", "bank", "t1", "2026-12-21T08:00:00.123Z"],
        ["2026-12-21", "expense", 6, "Groceries", "Bank", null, null],
      ],
    });
    const { snapshot, created, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(created).toEqual([]);
    const [t1, t2] = snapshot.transactions;
    expect(t1).toMatchObject({ id: "t1", moneyCategoryId: "mc1", accountId: "a1", updatedAt: "2026-12-21T08:00:00.123Z", createdAt: "2026-12-21T08:00:00.123Z" });
    expect(t2).toMatchObject({ moneyCategoryId: "mc1", updatedAt: EXPORTED, createdAt: EXPORTED });
    expect(t2.id).not.toBe("t1");
  });

  it("restores settledAt as the start of that local day", () => {
    const wb = book({
      "Owed to me": [["Date", "Who", "Kind", "Amount", "Settled", "id"], ["2026-12-10", "Sam", "lent", 100, utc("2026-12-15"), "r1"]],
    });
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    const s = new Date(snapshot.receivables[0].settledAt!);
    expect(toDateStr(s)).toBe("2026-12-15");
    expect([s.getHours(), s.getMinutes()]).toEqual([0, 0]);
  });

  it("groups task rows into blocks by Block id or by date, title and times", () => {
    const wb = book({
      Tasks: [
        header("Tasks"),
        ["2026-12-21", "Morning", "9:00", "11:00", "Write", "Yes", null, null, null, null],
        ["2026-12-21", "Morning", "09:00", "11:00", "Read", null, null, null, null, "t2"],
        ["2026-12-21", "Empty", "12:00", "13:00", null, null, null, 0, "b9", null],
      ],
    });
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.taskBlocks.map((b) => [b.title, b.start, b.sortOrder]).sort()).toEqual([["Empty", "12:00", 0], ["Morning", "09:00", 1]]);
    expect(snapshot.dailyTasks.map((t) => [t.text, t.done, t.sortOrder])).toEqual([["Write", true, 0], ["Read", false, 1]]);
    expect(snapshot.taskBlocks.find((b) => b.title === "Empty")!.id).toBe("b9");
  });

  it("a file with no sheets but _meta parses to an empty snapshot", () => {
    const { snapshot, errors, created } = parseWorkbook(book({}));
    expect(errors).toEqual([]);
    expect(created).toEqual([]);
    expect(Object.values(snapshot).every((rows) => rows.length === 0)).toBe(true);
  });
});

const prefs = (locale: string): Aoa => [["Key", "Value"], ["locale", locale]];
/** Parses one Balance cell of the Accounts sheet; the Preferences locale is optional. */
const balanceOf = (text: string, locale?: string) => {
  const wb = book({ Accounts: [["Name", "Kind", "Balance"], ["A", "bank", text]], ...(locale ? { Preferences: prefs(locale) } : {}) });
  const { snapshot, errors } = parseWorkbook(wb);
  return { balance: snapshot.accounts[0]?.balance, errors };
};

describe("fix round 1: number text", () => {
  it.each([
    ["3 to 4"], ["1e3"], ["12 apples"], ["€1.234,56"], ["1,2000"], ["--5"], ["1 2"],
  ])("rejects %j instead of changing its value", (text) => {
    const { balance, errors } = balanceOf(text);
    expect(balance).toBeUndefined();
    expect(errors).toEqual([{ sheet: "Accounts", row: 2, column: "Balance", message: expect.stringContaining("Balance must be a number") }]);
  });

  it.each([
    ["(1,200)", -1200], ["−500", -500], ["-₹ 1,200.50", -1200.5], ["₹1,200", 1200], ["INR 1,200", 1200], ["1,200 USD", 1200],
    ["1.200", 1.2], ["  7 ", 7], [".5", 0.5],
  ])("reads %j as %d with no locale (en-US marks)", (text, want) => {
    expect(balanceOf(text)).toEqual({ balance: want, errors: [] });
  });

  it("takes the decimal mark and grouping from the Preferences locale", () => {
    expect(balanceOf("€1.234,56", "de-DE")).toEqual({ balance: 1234.56, errors: [] });
    expect(balanceOf("1.200", "de-DE")).toEqual({ balance: 1200, errors: [] });
    expect(balanceOf("₹1,20,000", "en-IN")).toEqual({ balance: 120000, errors: [] });
    expect(balanceOf("₹1,200,000", "en-IN")).toEqual({ balance: 1200000, errors: [] });
    expect(balanceOf("₹1,20,000", "en-US").errors).toHaveLength(1);
  });

  it("reports a negative Amount instead of storing it", () => {
    const wb = book({ Transactions: [["Date", "Type", "Amount"], ["2026-12-21", "expense", "(50)"]] });
    const { errors, snapshot } = parseWorkbook(wb);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ sheet: "Transactions", row: 2 });
    expect(snapshot.transactions).toEqual([]);
  });
});

describe("fix round 1: timestamps", () => {
  const tx = (updatedAt: unknown) =>
    book({ Transactions: [["Date", "Type", "Amount", "updatedAt"], ["2026-12-21", "income", 5, updatedAt]] });

  it.each([["1"], ["Dec 21"], ["12/21/2026"], ["2026-12-21"], ["2026-12-21T08:00"], ["2026-02-31T08:00:00Z"]])(
    "rejects updatedAt %j",
    (text) => {
      const { errors, snapshot } = parseWorkbook(tx(text));
      expect(errors).toEqual([expect.objectContaining({ sheet: "Transactions", row: 2, column: "updatedAt" })]);
      expect(snapshot.transactions).toEqual([]);
    },
  );

  it("normalises an offset time to the UTC string the merge compares", () => {
    const { errors, snapshot } = parseWorkbook(tx("2026-12-21T13:30:00+05:30"));
    expect(errors).toEqual([]);
    expect(snapshot.transactions[0]).toMatchObject({ updatedAt: "2026-12-21T08:00:00.000Z", createdAt: "2026-12-21T08:00:00.000Z" });
  });

  it("checks When, Created and Preferences timestamps", () => {
    const wb = book({
      Setup: [SETUP, setupRow({ Type: "Habit", Label: "Run", Kind: "build", Target: 1, Created: "yesterday" })],
      Accounts: [["Name", "Kind", "Balance"], ["Bank", "bank", 1]],
      "Account history": [["When", "Account", "Action", "Balance"], ["21 Dec", "Bank", "created", 1]],
      Preferences: [["Key", "Value"], ["lastBackupAt", "yesterday"], ["firstUsedAt", "2026-01-02T03:04:05+00:00"]],
    });
    const { errors, snapshot } = parseWorkbook(wb);
    expect(errors.map((e) => [e.sheet, e.row, e.column])).toEqual([
      ["Setup", 2, "Created"], ["Account history", 2, "When"], ["Preferences", 2, "Value"],
    ]);
    expect(errors[2].message).toContain("lastBackupAt");
    expect(snapshot.settings).toEqual([]); // the unreadable timestamp stops the row; the other field was fine
  });

  it("Setup and Accounts carry updatedAt exactly; a blank one is the file's exportedAt", () => {
    const at = "2026-12-21T08:00:00.123Z";
    const wb = book({
      Setup: [SETUP, setupRow({ Type: "Habit", Label: "Run", Kind: "build", Target: 1, updatedAt: at }), setupRow({ Type: "Habit", Label: "Read", Kind: "build", Target: 1 })],
      Accounts: [header("Accounts"), ["Bank", "bank", 10, null, 0, "a1", at], ["Wallet", "cash", 5, null, 1, "a2", null]],
    });
    const { snapshot, errors } = parseWorkbook(wb);
    expect(errors).toEqual([]);
    expect(snapshot.habits.map((h) => [h.label, h.updatedAt])).toEqual([["Run", at], ["Read", EXPORTED]]);
    expect(snapshot.accounts.map((x) => [x.name, x.updatedAt])).toEqual([["Bank", at], ["Wallet", EXPORTED]]);
  });

  it("rows with no stamp get the parse time when the file has no exportedAt", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Date", "Text"], ["2026-12-21", "x"]]), "Journal");
    const before = Date.now();
    const { snapshot } = parseWorkbook(wb);
    expect(Date.parse(snapshot.journal[0].updatedAt)).toBeGreaterThanOrEqual(before);
  });

  it("an unreadable exportedAt is an issue on _meta, and the rest still parses", () => {
    const wb = book({ _meta: [["Key", "Value"], ["exportedAt", "last Tuesday"]], Journal: [["Date", "Text"], ["2026-12-21", "x"]] });
    const { errors, snapshot } = parseWorkbook(wb);
    expect(errors).toEqual([expect.objectContaining({ sheet: "_meta", row: 2, column: "Value" })]);
    expect(errors[0].message).toContain("exportedAt");
    expect(Number.isNaN(Date.parse(snapshot.journal[0].createdAt))).toBe(false);
    expect(snapshot.journal).toHaveLength(1);
  });
});

describe("fix round 1: task rows without a Block id", () => {
  const tasks = (...rows: Aoa) => book({ Tasks: [header("Tasks"), ...rows] });
  const exported = ["2026-12-21", "Morning", "09:00", "11:00", "Write", null, 0, 3, "b1", "t1"];
  const typed = ["2026-12-21", " morning ", "9:00", "11:00", "Read", null, null, null, null, null];

  it.each([
    ["after", [exported, typed]],
    ["before", [typed, exported]],
  ])("joins the exported block when typed %s it", (_, rows) => {
    const { snapshot, errors } = parseWorkbook(tasks(...rows));
    expect(errors).toEqual([]);
    expect(snapshot.taskBlocks.map((b) => [b.id, b.sortOrder])).toEqual([["b1", 3]]);
    expect(snapshot.dailyTasks.map((t) => [t.blockId, t.text]).sort()).toEqual([["b1", "Read"], ["b1", "Write"]]);
  });

  it("still makes one new block for rows that match no Block id", () => {
    const { snapshot } = parseWorkbook(tasks(exported, [...typed.slice(0, 2), "13:00", "14:00", "A"], [...typed.slice(0, 2), "13:00", "14:00", "B"]));
    expect(snapshot.taskBlocks).toHaveLength(2);
    expect(snapshot.dailyTasks.filter((t) => t.blockId !== "b1").map((t) => t.text)).toEqual(["A", "B"]);
  });
});

describe("fix round 1: error cells", () => {
  const withError = (sheet: string, aoa: Aoa, at: string, w?: string) => {
    const wb = book({ [sheet]: aoa });
    wb.Sheets[sheet][at] = { t: "e", v: 42, ...(w ? { w } : {}) };
    return parseWorkbook(wb);
  };

  it("a #REF! in Settled is an issue, not an outstanding debt", () => {
    const { errors, snapshot } = withError(
      "Owed to me", [["Date", "Who", "Kind", "Amount", "Settled"], ["2026-12-10", "Sam", "lent", 100, "x"]], "E2", "#REF!",
    );
    expect(errors).toEqual([{ sheet: "Owed to me", row: 2, column: "Settled", message: "Cell shows #REF!; fix or clear it" }]);
    expect(snapshot.receivables).toEqual([]);
  });

  it("an error in a required column names the error, not a missing value", () => {
    const { errors } = withError("Transactions", [["Date", "Type", "Amount"], ["2026-12-21", "income", 1]], "C2", "#N/A");
    expect(errors).toEqual([{ sheet: "Transactions", row: 2, column: "Amount", message: "Cell shows #N/A; fix or clear it" }]);
  });

  it("an error in a log cell drops nothing silently, and a cell without text uses the error code", () => {
    const { errors, snapshot } = withError("Daily", [["Date", "Mood", "Balance"], ["2026-12-21", 3, 5]], "B2");
    expect(errors).toEqual([{ sheet: "Daily", row: 2, column: "Mood", message: "Cell shows #N/A; fix or clear it" }]);
    expect(snapshot.dailyBalances).toEqual([]);
  });

  it("an error in a date, a Kind and a header is reported once each", () => {
    const wb = book({ Accounts: [["Name", "Kind", "Balance"], ["A", "bank", 1]], Journal: [["Date", "Text"], ["2026-12-21", "x"]] });
    wb.Sheets.Accounts.B2 = { t: "e", v: 23, w: "#REF!" };
    wb.Sheets.Journal.A2 = { t: "e", v: 23, w: "#REF!" };
    wb.Sheets.Journal.C1 = { t: "e", v: 23, w: "#REF!" };
    wb.Sheets.Journal["!ref"] = "A1:C2";
    const { errors } = parseWorkbook(wb);
    expect(errors.map((e) => [e.sheet, e.row, e.column ?? null])).toEqual([["Accounts", 2, "Kind"], ["Journal", 1, null], ["Journal", 2, "Date"]]);
  });
});
