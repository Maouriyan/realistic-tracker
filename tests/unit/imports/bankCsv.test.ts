import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Row } from "@/data/schema";
import {
  decimalMarkUnclear, descriptionKey, fitMapping, guessDecimalSeparator, guessMapping, sampleColumns, parseAmount, parseBankCsv, parseStoredMapping, pickKey, planBankImport, readCsvHeaders,
  type BankMapping,
} from "@/imports/bankCsv";

const fixture = (name: string) => readFileSync(path.resolve(import.meta.dirname, "../../fixtures/csv", name), "utf8");

const signed: BankMapping = {
  skipRows: 0, dateColumn: "Date", dateFormat: "YYYY-MM-DD", amountMode: "signed", amountColumn: "Amount",
  negativeIsExpense: true, descriptionColumn: "Description", decimalSeparator: ".",
};
const debitCredit: BankMapping = {
  skipRows: 0, dateColumn: "Date", dateFormat: "YYYY-MM-DD", amountMode: "debitCredit", debitColumn: "Debit",
  creditColumn: "Credit", negativeIsExpense: true, descriptionColumn: "Description", decimalSeparator: ".",
};
const indian: BankMapping = {
  skipRows: 4, dateColumn: "Date", dateFormat: "DD/MM/YYYY", amountMode: "debitCredit", debitColumn: "Withdrawal Amt.",
  creditColumn: "Deposit Amt.", negativeIsExpense: true, descriptionColumn: "Narration", decimalSeparator: ".",
};
const european: BankMapping = {
  skipRows: 0, dateColumn: "Buchungstag", dateFormat: "DD.MM.YYYY", amountMode: "signed", amountColumn: "Betrag",
  negativeIsExpense: true, descriptionColumn: "Verwendungszweck", decimalSeparator: ",",
};

const STAMP = "2026-12-01T00:00:00.000Z";
const rule = (id: string, match: string, targetId: string): Row<"importRules"> => ({
  id, source: "bank", match, targetId, createdAt: STAMP, updatedAt: STAMP,
});
const cat = (id: string, kind: "expense" | "income", archived = false): Row<"moneyCategories"> => ({
  id, label: id, kind, color: "#fff", monthlyBudget: null, sortOrder: 0, archived, createdAt: STAMP, updatedAt: STAMP,
});
const existingTx = (importHash: string | null, accountId = "acct", type: "expense" | "income" = "expense"): Row<"transactions"> => ({
  id: `t-${importHash}-${accountId}-${type}`, date: "2026-12-01", amount: 1, type, reimbursable: false, moneyCategoryId: null,
  accountId, toAccountId: null, note: "", importBatchId: "old", importHash, createdAt: STAMP, updatedAt: STAMP,
});

describe("parseAmount", () => {
  it.each([
    ["1,234.50", ".", 1234.5],
    ["1.234,56", ",", 1234.56],
    ["(45.00)", ".", -45],
    ["₹ 300", ".", 300],
    ["120.00 DR", ".", -120],
    ["120.00 CR", ".", 120],
    ["45.00-", ".", -45],
    ["-12,50", ",", -12.5],
    ["−7.25", ".", -7.25],
    ["INR 1,23,456.78", ".", 123456.78],
    ["$1,000", ".", 1000],
    ["€ 2.350,00", ",", 2350],
    ["0.00", ".", 0],
    ["1,20,000.50", ".", 120000.5],
    ["12,34,567", ".", 1234567],
    ["1.234", ",", 1234],
    ["45.67", ".", 45.67],
    ["45,67", ",", 45.67],
    [".50", ".", 0.5],
  ] as const)("%s (%s) -> %s", (raw, sep, expected) => {
    expect(parseAmount(raw, sep)).toBe(expected);
  });

  it.each([["abc"], [""], ["   "], ["12abc34"], ["1.2.3"], ["--5"]])("%j is not an amount", (raw) => {
    expect(parseAmount(raw, ".")).toBeNull();
  });

  it.each([
    ["45,67", "."],
    ["2.350,00", "."],
    ["-1.234,56", "."],
    ["45.67", ","],
    ["1,234.50", ","],
    ["1,2345", "."],
    ["1234,567.00", "."],
    ["1,,234", "."],
    ["1.234.5", ","],
  ] as const)("%s with %j doesn't match the file's decimal mark, so it is rejected", (raw, sep) => {
    expect(parseAmount(raw, sep)).toBeNull();
  });

  it("a German file read with the wrong decimal mark reports every row instead of importing 100x amounts", () => {
    const { drafts, errors } = parseBankCsv(fixture("decimal-comma.csv"), { ...european, decimalSeparator: "." });
    expect(drafts).toEqual([]);
    expect(errors.map((e) => e.row)).toEqual([2, 3, 4]);
  });

  it("never returns negative zero", () => {
    expect(Object.is(parseAmount("(0.00)", "."), 0)).toBe(true);
  });
});

describe("parseBankCsv", () => {
  it("negatives become expenses", () => {
    const { drafts, errors } = parseBankCsv(fixture("signed.csv"), signed);
    expect(errors).toEqual([]);
    expect(drafts.map((d) => [d.date, d.type, d.amount, d.description])).toEqual([
      ["2026-12-01", "expense", 3.5, "COFFEE BAR"],
      ["2026-12-01", "expense", 3.5, "COFFEE BAR"],
      ["2026-12-02", "income", 1200, "Freelance invoice, Dec"],
      ["2026-12-03", "expense", 18.75, "Corner   Shop"],
      ["2026-12-04", "income", 250, "PAYMENT RECEIVED - THANK YOU"],
    ]);
  });

  it("flips the sign when positives are the expenses", () => {
    const { drafts } = parseBankCsv(fixture("signed.csv"), { ...signed, negativeIsExpense: false });
    expect(drafts.map((d) => d.type)).toEqual(["income", "income", "expense", "income", "expense"]);
  });

  it("debit → expense, credit → income", () => {
    const { drafts, errors } = parseBankCsv(fixture("debit-credit.csv"), debitCredit);
    expect(errors).toEqual([]);
    expect(drafts.map((d) => [d.type, d.amount, d.description])).toEqual([
      ["expense", 45.2, "TESCO STORES 3412"],
      ["expense", 19.99, "Amazon Marketplace, Order 123-4567"],
      ["income", 2450, "ACME LTD SALARY"],
      ["expense", 850, "Standing order - Rent"], // the 0.00 credit is ignored
    ]);
  });

  it("reads headers after preamble", () => {
    const text = fixture("preamble.csv");
    expect(readCsvHeaders(text, 4)).toEqual([
      "Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance",
    ]);
    expect(readCsvHeaders(text, 0)).not.toContain("Narration");
  });

  it("reads an Indian statement: preamble, DD/MM/YYYY, lakh grouping, quoted commas", () => {
    const { drafts, errors } = parseBankCsv(fixture("preamble.csv"), indian);
    expect(drafts.map((d) => [d.date, d.type, d.amount])).toEqual([
      ["2026-12-01", "expense", 1250],
      ["2026-12-03", "income", 123456],
      ["2026-12-05", "expense", 5000],
      ["2026-12-09", "expense", 899.5],
    ]);
    expect(drafts[1].description).toBe("NEFT CR-ACME TECHNOLOGIES PVT LTD, SALARY DEC");
    expect(errors).toHaveLength(1);
  });

  it("bad date row reported with row number, others imported", () => {
    const { drafts, errors } = parseBankCsv(fixture("preamble.csv"), indian);
    expect(drafts).toHaveLength(4);
    // Preamble is rows 1–4, the header is row 5, so 31/02/2026 is file row 9.
    expect(errors).toEqual([{ row: 9, message: expect.stringContaining("31/02/2026") }]);
  });

  it("reads a European file: semicolons, decimal comma, DD.MM.YYYY, umlauts", () => {
    const { drafts, errors } = parseBankCsv(fixture("decimal-comma.csv"), european);
    expect(errors).toEqual([]);
    expect(drafts.map((d) => [d.date, d.type, d.amount, d.description])).toEqual([
      ["2026-12-01", "expense", 45.67, "REWE Markt GmbH; Filiale 123"],
      ["2026-12-02", "income", 2350, "Müller & Söhne GmbH Gehalt Dezember"],
      ["2026-12-15", "expense", 1234.56, "Miete Dezember"],
    ]);
    expect(readCsvHeaders(fixture("decimal-comma.csv"), 0)[0]).toBe("Buchungstag");
  });

  it("ignores a UTF-8 byte-order mark", () => {
    const text = fixture("signed.csv");
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(readCsvHeaders(text, 0)[0]).toBe("Date");
  });

  it("reports rows with an unreadable or zero amount and a missing column", () => {
    const text = "Date,Description,Amount\n2026-12-01,A,abc\n2026-12-02,B,0.00\n2026-12-03,C,5\n\n";
    const { drafts, errors } = parseBankCsv(text, signed);
    expect(drafts.map((d) => d.description)).toEqual(["C"]);
    expect(errors.map((e) => e.row)).toEqual([2, 3]);

    const missing = parseBankCsv(text, { ...signed, amountColumn: "Value" });
    expect(missing.drafts).toEqual([]);
    expect(missing.errors[0].message).toContain("Value");
  });

  it("two identical coffee rows same day both imported", () => {
    const { drafts } = parseBankCsv(fixture("signed.csv"), signed);
    const coffee = drafts.filter((d) => d.description === "COFFEE BAR");
    expect(coffee).toHaveLength(2);
    expect(coffee[0].importHash).not.toBe(coffee[1].importHash);
    for (const t of coffee) expect(t.importHash).toMatch(/^[0-9a-f]{16}$/); // 64-bit FNV-1a
    const plan = planBankImport(drafts, [], [], "acct");
    expect(plan.toAdd.filter((t) => t.note === "COFFEE BAR")).toHaveLength(2);
    expect(plan.duplicates).toBe(0);
  });

  it("re-importing same file adds 0 and reports 2 duplicates", () => {
    const text = "Date,Description,Amount\n2026-12-01,COFFEE BAR,-3.50\n2026-12-01,COFFEE BAR,-3.50\n";
    const first = planBankImport(parseBankCsv(text, signed).drafts, [], [], "acct");
    expect(first.toAdd).toHaveLength(2);
    const saved = first.toAdd.map((t) => existingTx(t.importHash));
    const again = planBankImport(parseBankCsv(text, signed).drafts, saved, [], "acct");
    expect(again.toAdd).toEqual([]);
    expect(again.duplicates).toBe(2);
  });

  it("a longer statement that repeats an earlier purchase adds only the new one", () => {
    const one = "Date,Description,Amount\n2026-12-01,COFFEE BAR,-3.50\n";
    const two = "Date,Description,Amount\n2026-12-01,COFFEE BAR,-3.50\n2026-12-01,COFFEE BAR,-3.50\n";
    const saved = planBankImport(parseBankCsv(one, signed).drafts, [], [], "a").toAdd.map((t) => existingTx(t.importHash, "a"));
    const plan = planBankImport(parseBankCsv(two, signed).drafts, saved, [], "a");
    expect(plan.toAdd).toHaveLength(1);
    expect(plan.duplicates).toBe(1);
  });

  it("a refund after a purchase is not a duplicate of it", () => {
    const buy = parseBankCsv("Date,Description,Amount\n2026-12-01,Amazon,-19.99\n", signed).drafts[0];
    const refund = parseBankCsv("Date,Description,Amount\n2026-12-01,Amazon,19.99\n", signed).drafts[0];
    expect(refund.importHash).toBe(buy.importHash); // the stored hash formula is unchanged
    const plan = planBankImport([refund], [existingTx(buy.importHash, "acct", "expense")], [], "acct");
    expect(plan.toAdd).toHaveLength(1);
    expect(plan.duplicates).toBe(0);
  });

  it("the same fee on two accounts imports into both", () => {
    const fee = parseBankCsv("Date,Description,Amount\n2026-12-01,Monthly fee,-5.00\n", signed).drafts;
    const onFirst = planBankImport(fee, [], [], "acct-1").toAdd.map((t) => existingTx(t.importHash, "acct-1"));
    expect(planBankImport(fee, onFirst, [], "acct-2").toAdd).toHaveLength(1);
    expect(planBankImport(fee, onFirst, [], "acct-1").duplicates).toBe(1);
  });

  it("hashes ignore case, edge spaces and repeated spaces, and are stable across files", () => {
    const a = parseBankCsv("Date,Description,Amount\n2026-12-01,Corner   Shop ,-18.7\n", signed).drafts[0];
    const b = parseBankCsv("Date,Description,Amount\n2026-12-01,  corner shop,\"-18.70\"\n", signed).drafts[0];
    expect(a.importHash).toBe(b.importHash);
    expect(a.importHash).toMatch(/^[0-9a-f]{16}$/);
    const other = parseBankCsv("Date,Description,Amount\n2026-12-01,Corner Shop,-18.71\n", signed).drafts[0];
    expect(other.importHash).not.toBe(a.importHash);
    expect(descriptionKey("  Corner   SHOP ")).toBe("corner shop");
  });
});

describe("planBankImport", () => {
  const rows = parseBankCsv(fixture("signed.csv"), signed).drafts;

  it("files rows under the matching rule and leaves the rest uncategorised", () => {
    const plan = planBankImport(rows, [], [rule("r1", "coffee", "cafe"), rule("r2", "freelance", "work")], "acct");
    const byNote = Object.fromEntries(plan.toAdd.map((t) => [t.note, t.moneyCategoryId]));
    expect(byNote["COFFEE BAR"]).toBe("cafe");
    expect(byNote["Freelance invoice, Dec"]).toBe("work");
    expect(byNote["Corner   Shop"]).toBeNull();
    expect(plan.toAdd.every((t) => t.accountId === "acct" && t.toAccountId === null && !t.reimbursable)).toBe(true);
    expect(plan.toAdd.every((t) => t.importHash && t.importBatchId === null)).toBe(true);
  });

  it("uses a manual pick only when no rule matches, and only for the right kind and an active category", () => {
    const cats = [cat("food", "expense"), cat("pay", "income"), cat("old", "expense", true)];
    const manual = {
      [pickKey("expense", "Corner Shop")]: "food",
      [pickKey("income", "PAYMENT RECEIVED - THANK YOU")]: "food", // an expense category on an income row
      [pickKey("expense", "COFFEE BAR")]: "old", // archived
    };
    const plan = planBankImport(rows, [], [rule("r1", "coffee", "food")], "a", { manual, categories: cats });
    const byNote = Object.fromEntries(plan.toAdd.map((t) => [t.note, t.moneyCategoryId]));
    expect(byNote["Corner   Shop"]).toBe("food");
    expect(byNote["PAYMENT RECEIVED - THANK YOU"]).toBeNull();
    expect(byNote["COFFEE BAR"]).toBe("food"); // the rule, not the archived pick
  });

  it("ignores a rule whose category is archived or the wrong kind", () => {
    const cats = [cat("pay", "income"), cat("old", "expense", true)];
    const plan = planBankImport(rows, [], [rule("r1", "coffee", "pay"), rule("r2", "corner", "old")], "a", { categories: cats });
    expect(plan.toAdd.filter((t) => t.moneyCategoryId !== null)).toEqual([]);
  });
});

describe("stored mappings", () => {
  it("accepts a valid mapping", () => {
    expect(parseStoredMapping(indian)).toEqual(indian);
  });

  it.each([[null], [undefined], ["text"], [42], [{}], [{ ...indian, dateFormat: "YYYY/DD/MM" }], [{ ...indian, skipRows: -1 }]])(
    "falls back to defaults for %j",
    (bad) => {
      const m = parseStoredMapping(bad);
      expect(m.amountMode).toBe("signed");
      expect(m.skipRows).toBe(0);
      expect(m.decimalSeparator).toBe(".");
    },
  );

  it("guesses columns from common header names", () => {
    const g = guessMapping(["Txn Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"]);
    expect(g).toMatchObject({
      dateColumn: "Txn Date", descriptionColumn: "Narration", amountMode: "debitCredit",
      debitColumn: "Withdrawal Amt.", creditColumn: "Deposit Amt.",
    });
    expect(guessMapping(["Date", "Description", "Amount"])).toMatchObject({ amountMode: "signed", amountColumn: "Amount" });
  });

  it("guesses the decimal mark from the amount cells", () => {
    const de = fixture("decimal-comma.csv");
    const headers = readCsvHeaders(de, 0);
    const g = guessMapping(headers, sampleColumns(de, 0));
    expect(g).toMatchObject({ amountColumn: "Betrag", decimalSeparator: "," });
    expect(guessDecimalSeparator(["1,234.50", "12.00"])).toBe(".");
    expect(guessDecimalSeparator(["45,67", "2.350,00"])).toBe(",");
    expect(guessDecimalSeparator(["1.234", "5"])).toBe(".");
    const dc = fixture("debit-credit.csv");
    expect(guessMapping(readCsvHeaders(dc, 0), sampleColumns(dc, 0)).decimalSeparator).toBe(".");
  });

  it("re-guesses the decimal mark with the columns, but keeps it when the mapping fits", () => {
    const de = fixture("decimal-comma.csv");
    const headers = readCsvHeaders(de, 0);
    const cols = sampleColumns(de, 0);
    expect(fitMapping({ ...signed }, headers, cols).decimalSeparator).toBe(",");
    expect(fitMapping({ ...european, decimalSeparator: "." }, headers, cols).decimalSeparator).toBe(".");
  });

  it("a re-fit keeps the saved decimal mark unless the file clearly says otherwise", () => {
    const headers = ["Date", "Description", "Amount"];
    const unclear = { Amount: ["1.234", "-2.500", "100"] };
    expect(fitMapping({ ...signed, amountColumn: "Old", decimalSeparator: "," }, headers, unclear).decimalSeparator).toBe(",");
    expect(fitMapping({ ...signed, amountColumn: "Old", decimalSeparator: "." }, headers, unclear).decimalSeparator).toBe(".");
    const mixed = { Amount: ["45,67", "12.50"] }; // one vote each way: not clear, so keep it
    expect(fitMapping({ ...signed, amountColumn: "Old", decimalSeparator: "." }, headers, mixed).decimalSeparator).toBe(".");
    const comma = { Amount: ["45,67", "2.350,00"] };
    expect(fitMapping({ ...signed, amountColumn: "Old", decimalSeparator: "." }, headers, comma).decimalSeparator).toBe(",");
  });

  it("says when every amount leaves the decimal mark unclear", () => {
    expect(decimalMarkUnclear(["1.234", "-5.678", "100"])).toBe(true);
    expect(decimalMarkUnclear(["1,234"])).toBe(true);
    expect(decimalMarkUnclear(["1.234", "12.50"])).toBe(false);
    expect(decimalMarkUnclear(["100", "25"])).toBe(false);
    expect(decimalMarkUnclear([])).toBe(false);
  });

  it("keeps a mapping that fits the headers and re-guesses one that doesn't, keeping the other choices", () => {
    expect(fitMapping(indian, readCsvHeaders(fixture("preamble.csv"), 4))).toBe(indian);
    const refit = fitMapping({ ...indian, skipRows: 0, dateFormat: "DD-MM-YYYY" }, ["Date", "Description", "Amount"]);
    expect(refit).toMatchObject({
      dateColumn: "Date", descriptionColumn: "Description", amountMode: "signed", amountColumn: "Amount",
      dateFormat: "DD-MM-YYYY", skipRows: 0,
    });
  });
});
