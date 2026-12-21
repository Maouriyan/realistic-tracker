import Papa from "papaparse";
import { z } from "zod";
import type { TxDraft } from "@/data/repo/money";
import type { Row } from "@/data/schema";
import { cleanMoney } from "@/domain/money";
import { isValidDateStr } from "@/lib/dates";
import { fnv1a64 } from "@/lib/hash";
import { rowKey } from "./rowKey";
import { matchRule } from "./rules";

export const DATE_FORMATS = ["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY", "DD-MM-YYYY", "DD MMM YYYY", "DD.MM.YYYY"] as const;

export const bankMappingSchema = z.object({
  skipRows: z.number().int().min(0).max(1000),
  dateColumn: z.string(),
  dateFormat: z.enum(DATE_FORMATS),
  amountMode: z.enum(["signed", "debitCredit"]),
  amountColumn: z.string().optional(),
  debitColumn: z.string().optional(),
  creditColumn: z.string().optional(),
  negativeIsExpense: z.boolean(),
  descriptionColumn: z.string(),
  decimalSeparator: z.enum([".", ","]),
});
export type BankMapping = z.infer<typeof bankMappingSchema>;

export const DEFAULT_MAPPING: BankMapping = {
  skipRows: 0, dateColumn: "", dateFormat: "YYYY-MM-DD", amountMode: "signed", amountColumn: "",
  negativeIsExpense: true, descriptionColumn: "", decimalSeparator: ".",
};

/** A saved mapping is opaque in storage; anything that doesn't fit the shape becomes the defaults. */
export function parseStoredMapping(stored: unknown): BankMapping {
  const parsed = bankMappingSchema.safeParse(stored);
  return parsed.success ? parsed.data : { ...DEFAULT_MAPPING };
}

export type BankRow = {
  date: string;
  amount: number;
  type: "expense" | "income";
  description: string;
  importHash: string;
};
export type BankError = { row: number; message: string };

const stripBom = (text: string) => text.replace(/^\uFEFF/, "");

/** The text after its first `n` lines. The preamble is dropped by line, before the CSV is parsed. */
function dropLines(text: string, n: number): string {
  let rest = text;
  for (let i = 0; i < n; i++) {
    const m = /\r\n|\n|\r/.exec(rest);
    if (!m) return "";
    rest = rest.slice(m.index + m[0].length);
  }
  return rest;
}

function readTable(text: string, skipRows: number): string[][] {
  const body = dropLines(stripBom(text), skipRows);
  const { data } = Papa.parse<string[]>(body, { delimiter: "", skipEmptyLines: false });
  return data.map((r) => r.map((c) => (c ?? "").trim()));
}

/** Column names from the first row after the preamble. The delimiter is detected. */
export function readCsvHeaders(text: string, skipRows: number): string[] {
  return (readTable(text, skipRows)[0] ?? []).filter((h) => h !== "");
}

const CURRENCY_WORDS = /(?<![A-Za-z0-9])(?:[A-Za-z]{3}|Rs\.?)(?![A-Za-z])/g;

/**
 * A bank's amount text as a number: thousands separators, currency symbols and codes, `(45.00)`,
 * a trailing `-`, and `CR`/`DR` suffixes are understood. Null when it isn't an amount.
 */
export function parseAmount(raw: string, decimalSeparator: "." | ","): number | null {
  let s = raw.trim();
  let negative = false;
  const suffix = /\s*\b(CR|DR)\.?$/i.exec(s);
  if (suffix) {
    negative = suffix[1].toUpperCase() === "DR";
    s = s.slice(0, suffix.index);
  }
  s = s.replace(/\p{Sc}/gu, "").replace(CURRENCY_WORDS, "").trim();
  const wrapped = /^\((.*)\)$/.exec(s);
  if (wrapped) {
    negative = true;
    s = wrapped[1].trim();
  }
  if (/^[-−–]/.test(s)) {
    negative = true;
    s = s.slice(1);
  }
  if (/[-−–]$/.test(s)) {
    negative = true;
    s = s.slice(0, -1);
  }
  s = s.replace(/[\s'’]/g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const thousands = decimalSeparator === "." ? "," : ".";
  const parts = s.split(decimalSeparator);
  if (parts.length > 2) return null;
  const [whole, fraction = ""] = parts;
  if (!/^\d*$/.test(fraction)) return null; // a thousands mark after the decimal mark
  if (whole === "" && fraction === "") return null;
  const groups = whole.split(thousands);
  if (groups.length > 1) {
    // 1,234 · 12,345 · 1,23,456 (lakh): a short first group, then 2 or 3 digits, and exactly 3 at the end.
    const [first, ...rest] = groups;
    const last = rest[rest.length - 1];
    const ok =
      /^\d{1,3}$/.test(first) && /^\d{3}$/.test(last) && rest.slice(0, -1).every((g) => /^\d{2,3}$/.test(g));
    if (!ok) return null;
  } else if (!/^\d*$/.test(whole)) return null;
  const normalised = `${groups.join("") || "0"}.${fraction || "0"}`;
  const n = Number(normalised);
  return negative ? 0 - n || 0 : n;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** `raw` as a real calendar date in YYYY-MM-DD, or null. */
function parseDate(raw: string, format: BankMapping["dateFormat"]): string | null {
  const s = raw.trim();
  let y: string, m: string, d: string;
  let match: RegExpExecArray | null;
  switch (format) {
    case "YYYY-MM-DD":
      if (!(match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return null;
      [, y, m, d] = match;
      break;
    case "DD/MM/YYYY":
      if (!(match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return null;
      [, d, m, y] = match;
      break;
    case "MM/DD/YYYY":
      if (!(match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return null;
      [, m, d, y] = match;
      break;
    case "DD-MM-YYYY":
      if (!(match = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s))) return null;
      [, d, m, y] = match;
      break;
    case "DD.MM.YYYY":
      if (!(match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) return null;
      [, d, m, y] = match;
      break;
    case "DD MMM YYYY": {
      if (!(match = /^(\d{1,2})[ \-/]([A-Za-z]{3,9})\.?[ \-/](\d{4})$/.exec(s))) return null;
      const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase());
      if (month < 0) return null;
      [, d, , y] = match;
      m = String(month + 1);
      break;
    }
  }
  const out = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isValidDateStr(out) ? out : null;
}

/** Case-, edge- and repeated-space-insensitive form of a description, used for hashes and keys. */
export const descriptionKey = (description: string): string => description.trim().toLowerCase().replace(/\s+/g, " ");

/** The key a category pick is stored under: rows of one kind with the same normalised description share it. */
export const pickKey = (type: BankRow["type"], description: string): string => `${type}|${descriptionKey(description)}`;

/** Amount as it enters the hash: the rounded value with two decimals, so every import writes it alike. */
const hashAmount = (amount: number): string => amount.toFixed(2);

function requiredColumns(m: BankMapping): { label: string; name: string | undefined }[] {
  return [
    { label: "date", name: m.dateColumn },
    { label: "description", name: m.descriptionColumn },
    ...(m.amountMode === "signed"
      ? [{ label: "amount", name: m.amountColumn }]
      : [{ label: "debit", name: m.debitColumn }, { label: "credit", name: m.creditColumn }]),
  ];
}

/** Rows of a statement as transactions to add. A row that can't be read is an error, numbered as in the file. */
export function parseBankCsv(text: string, mapping: BankMapping): { drafts: BankRow[]; errors: BankError[] } {
  const table = readTable(text, mapping.skipRows);
  const headers = table[0] ?? [];
  const col = (name: string | undefined) => (name ? headers.indexOf(name) : -1);
  const headerRow = mapping.skipRows + 1;

  for (const { label, name } of requiredColumns(mapping)) {
    if (col(name) < 0) {
      const what = name ? `The ${label} column “${name}” isn't in this file.` : `Choose the ${label} column.`;
      return { drafts: [], errors: [{ row: headerRow, message: what }] };
    }
  }
  const [iDate, iDesc] = [col(mapping.dateColumn), col(mapping.descriptionColumn)];
  const iAmount = col(mapping.amountColumn);
  const [iDebit, iCredit] = [col(mapping.debitColumn), col(mapping.creditColumn)];

  const drafts: BankRow[] = [];
  const errors: BankError[] = [];
  const seen = new Map<string, number>();

  table.slice(1).forEach((cells, i) => {
    if (cells.every((c) => c === "")) return;
    const row = headerRow + 1 + i;
    const fail = (message: string) => errors.push({ row, message });

    const rawDate = cells[iDate] ?? "";
    const date = parseDate(rawDate, mapping.dateFormat);
    if (!date) return fail(`Couldn't read the date “${rawDate}” as ${mapping.dateFormat}.`);

    let value: number;
    let type: BankRow["type"];
    if (mapping.amountMode === "signed") {
      const rawAmount = cells[iAmount] ?? "";
      const n = parseAmount(rawAmount, mapping.decimalSeparator);
      if (n === null) return fail(`Couldn't read the amount “${rawAmount}”.`);
      value = Math.abs(n);
      type = n < 0 === mapping.negativeIsExpense ? "expense" : "income";
    } else {
      const debit = parseAmount(cells[iDebit] ?? "", mapping.decimalSeparator);
      const credit = parseAmount(cells[iCredit] ?? "", mapping.decimalSeparator);
      const [d, c] = [Math.abs(debit ?? 0), Math.abs(credit ?? 0)];
      if (d > 0 && c > 0) return fail("Has both a debit and a credit amount.");
      value = d || c;
      type = d > 0 ? "expense" : "income";
    }
    const amount = cleanMoney(value);
    if (amount <= 0) return fail("The amount is empty or zero.");

    const description = (cells[iDesc] ?? "").trim();
    const amountText = hashAmount(amount);
    const base = `${date}|${amountText}|${descriptionKey(description)}`;
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    drafts.push({ date, amount, type, description, importHash: fnv1a64(`${base}|${occurrence}`) });
  });
  return { drafts, errors };
}

/** Each column's first cells (up to 200 rows), keyed by header name, for guessing from the data itself. */
export function sampleColumns(text: string, skipRows: number): Record<string, string[]> {
  const [headers = [], ...rows] = readTable(text, skipRows);
  const out: Record<string, string[]> = {};
  headers.forEach((h, i) => {
    if (h !== "" && !(h in out)) out[h] = rows.slice(0, 200).map((r) => r[i] ?? "").filter((c) => c !== "");
  });
  return out;
}

/**
 * Which mark is the decimal one, from cells such as "45,67" or "2.350,00". Only cells that settle it
 * vote (a lone "1.234" could be either); a tie or no evidence means ".".
 */
export function guessDecimalSeparator(cells: string[]): "." | "," {
  const { point, comma } = decimalVotes(cells);
  return comma > point ? "," : ".";
}

/** Cells that settle the decimal mark, per mark, and cells like "1.234" that could be either. */
function decimalVotes(cells: string[]): { point: number; comma: number; unclear: number } {
  let point = 0;
  let comma = 0;
  let unclear = 0;
  for (const raw of cells) {
    const c = raw.replace(/[^\d.,]/g, "");
    if (/,\d{1,2}$/.test(c) || /\.\d{3}(\.\d{3})*,\d*$/.test(c)) comma++;
    else if (/\.\d{1,2}$/.test(c) || /,\d{3}(,\d{2,3})*\.\d*$/.test(c)) point++;
    else if (/^\d{1,3}[.,]\d{3}$/.test(c)) unclear++;
  }
  return { point, comma, unclear };
}

/** True when some amounts could read either way ("1.234") and none settles it: worth a warning. */
export function decimalMarkUnclear(cells: string[]): boolean {
  const { point, comma, unclear } = decimalVotes(cells);
  return unclear > 0 && point === 0 && comma === 0;
}

/** The amount cells a mapping reads, from sampleColumns. */
export function amountCells(mapping: BankMapping, columns: Record<string, string[]>): string[] {
  const names = mapping.amountMode === "signed" ? [mapping.amountColumn] : [mapping.debitColumn, mapping.creditColumn];
  return names.flatMap((h) => (h ? (columns[h] ?? []) : []));
}

/** Best guess at which columns hold what, from common header names and the cells under them. The user confirms it. */
export function guessMapping(headers: string[], columns: Record<string, string[]> = {}): BankMapping {
  const find = (...tests: RegExp[]) => {
    for (const t of tests) {
      const hit = headers.find((h) => t.test(h));
      if (hit) return hit;
    }
    return "";
  };
  const debit = find(/debit|withdraw|paid out|money out|ausgang/i);
  const credit = find(/credit|deposit|paid in|money in|eingang/i);
  const both = debit !== "" && credit !== "";
  const amountColumn = both ? "" : find(/amount|betrag|amt|value/i);
  const cells = (both ? [debit, credit] : [amountColumn]).flatMap((h) => columns[h] ?? []);
  return {
    ...DEFAULT_MAPPING,
    decimalSeparator: guessDecimalSeparator(cells),
    dateColumn: find(/^(?!.*value).*(date|datum)/i, /date|datum|buchungstag|^dt$/i),
    descriptionColumn: find(/desc|narrat|particular|detail|memo|payee|zweck|text|reference/i),
    amountMode: both ? "debitCredit" : "signed",
    amountColumn,
    debitColumn: both ? debit : "",
    creditColumn: both ? credit : "",
  };
}

/**
 * `mapping` with its columns replaced by a guess when they aren't in `headers` (a different file,
 * or a different number of preamble rows). Everything else the user chose is kept, the decimal
 * mark too unless the file's amounts clearly use the other one.
 */
export function fitMapping(mapping: BankMapping, headers: string[], columns: Record<string, string[]> = {}): BankMapping {
  const has = (name: string | undefined) => !!name && headers.includes(name);
  const fits =
    has(mapping.dateColumn) && has(mapping.descriptionColumn) &&
    (mapping.amountMode === "signed" ? has(mapping.amountColumn) : has(mapping.debitColumn) && has(mapping.creditColumn));
  if (fits) return mapping;
  const g = guessMapping(headers, columns);
  // The saved mark stays unless the new columns clearly show the other one (votes only for it).
  const votes = decimalVotes(amountCells(g, columns));
  const [same, other] = mapping.decimalSeparator === "." ? [votes.point, votes.comma] : [votes.comma, votes.point];
  const decimalSeparator = other > 0 && same === 0 ? g.decimalSeparator : mapping.decimalSeparator;
  return {
    ...mapping, decimalSeparator, dateColumn: g.dateColumn, descriptionColumn: g.descriptionColumn, amountMode: g.amountMode,
    amountColumn: g.amountColumn, debitColumn: g.debitColumn, creditColumn: g.creditColumn,
  };
}

export type PlanOptions = {
  /** Category chosen for rows no rule matched, keyed by `pickKey`. */
  manual?: Record<string, string>;
  /** When given, a rule or a pick only applies if it points at an active category of the row's kind. */
  categories?: Row<"moneyCategories">[];
};

/** What an import would add: rows already imported into this account (same type and hash) are skipped and counted. */
export function planBankImport(
  rows: BankRow[],
  existing: Row<"transactions">[],
  rules: Row<"importRules">[],
  accountId: string,
  options: PlanOptions = {},
): { toAdd: TxDraft[]; duplicates: number } {
  const known = new Set(existing.filter((t) => t.accountId === accountId && t.importHash).map(rowKey));
  const usable = (id: string, type: BankRow["type"]) =>
    !options.categories || options.categories.some((c) => c.id === id && !c.archived && c.kind === type);
  const rulesFor = {
    expense: rules.filter((r) => usable(r.targetId, "expense")),
    income: rules.filter((r) => usable(r.targetId, "income")),
  };

  const toAdd: TxDraft[] = [];
  let duplicates = 0;
  for (const r of rows) {
    if (known.has(rowKey(r))) {
      duplicates++;
      continue;
    }
    const picked = options.manual?.[pickKey(r.type, r.description)];
    const moneyCategoryId =
      matchRule(r.description, rulesFor[r.type], "bank") ?? (picked && usable(picked, r.type) ? picked : null);
    toAdd.push({
      date: r.date, amount: r.amount, type: r.type, reimbursable: false, moneyCategoryId, accountId,
      toAccountId: null, note: r.description, importBatchId: null, importHash: r.importHash,
    });
  }
  return { toAdd, duplicates };
}
