import * as XLSX from "xlsx";
import type { StorageAdapter } from "@/data/adapter";
import { browserLocale, guessDefaults } from "@/data/localeDefaults";
import { defaultSettings } from "@/data/repo/setup";
import { TABLES, emptySnapshot, type Snapshot, type TableName } from "@/data/schema";
import type { SheetName } from "./layout";
import { contentKey, duplicateLabelIssues, merge, type MergeCounts, type MergeSummary } from "./merge";
import { parseWorkbook, type ParseResult, type RestoreIssue } from "./parse";

export type RestoreMode = "replace" | "merge";
export type { RestoreIssue, MergeSummary };

/** What apply() did: written, or refused because the data changed into a clash meanwhile (nothing written). */
export type ApplyOutcome = { ok: true } | { ok: false; errors: RestoreIssue[] };

export type RestorePlan =
  | {
      ok: true;
      summary: MergeSummary;
      created: ParseResult["created"];
      /** Replace only: data sheets the file lacks, and what replacing would therefore remove. */
      warnings: string[];
      apply(): Promise<ApplyOutcome>;
    }
  | { ok: false; errors: RestoreIssue[] };

export const NOT_A_BACKUP = "This isn't a Realistic Tracker backup (.xlsx)";
const notABackup = (): RestorePlan => ({
  ok: false,
  errors: [{ sheet: "", row: 0, message: NOT_A_BACKUP }],
});
const asIssues = (messages: string[]): RestoreIssue[] => messages.map((message) => ({ sheet: "", row: 0, message }));

/** The first bytes of every .xlsx (a zip archive). */
const ZIP_MAGIC = [0x50, 0x4b];

async function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

/** What Replace does to each table, by id: rows the file adds, changes, keeps, and the rows here it removes. */
function replaceSummary(current: Snapshot, incoming: Snapshot): MergeSummary {
  const summary = {} as MergeSummary;
  for (const t of TABLES) {
    const mine = new Map((current[t] as { id: string }[]).map((r) => [r.id, r] as const));
    const counts: MergeCounts = { added: 0, updated: 0, unchanged: 0, removed: 0 };
    const kept = new Set<string>();
    for (const row of incoming[t] as { id: string }[]) {
      const cur = mine.get(row.id);
      if (!cur) counts.added++;
      else {
        kept.add(row.id);
        if (contentKey(cur) === contentKey(row)) counts.unchanged++;
        else counts.updated++;
      }
    }
    counts.removed = mine.size - kept.size;
    summary[t] = counts;
  }
  return summary;
}

/** The tables each data sheet fills, and what their rows are called, for "Replace will remove your …". */
const SHEET_ROWS: Record<Exclude<SheetName, "_meta" | "Preferences">, { tables: TableName[]; one: string; many: string }> = {
  Setup: { tables: ["categories", "habits", "metrics", "moneyCategories", "weeklyTaskGroups"], one: "setup item", many: "setup items" },
  Accounts: { tables: ["accounts"], one: "account", many: "accounts" },
  Hours: { tables: ["timeSlots"], one: "logged half-hour", many: "logged half-hours" },
  Habits: { tables: ["habitLogs"], one: "habit entry", many: "habit entries" },
  Daily: { tables: ["moods", "dailyBalances", "metricLogs"], one: "mood, balance or number entry", many: "mood, balance and number entries" },
  Transactions: { tables: ["transactions"], one: "transaction", many: "transactions" },
  "Owed to me": { tables: ["receivables"], one: "owed-to-me entry", many: "owed-to-me entries" },
  "Owed payments": { tables: ["receivablePayments"], one: "recorded payment", many: "recorded payments" },
  "Account history": { tables: ["accountLogs"], one: "account history entry", many: "account history entries" },
  Tasks: { tables: ["taskBlocks", "dailyTasks"], one: "task block or task", many: "task blocks and tasks" },
  "Weekly tasks": { tables: ["weeklyTasks"], one: "weekly task", many: "weekly tasks" },
  Journal: { tables: ["journal"], one: "journal entry", many: "journal entries" },
  "Import rules": { tables: ["importRules"], one: "import rule", many: "import rules" },
};

function missingSheetWarnings(missing: SheetName[], current: Snapshot): string[] {
  return missing.flatMap((name) => {
    if (name === "_meta" || name === "Preferences") return [];
    const { tables, one, many } = SHEET_ROWS[name];
    const n = tables.reduce((sum, t) => sum + current[t].length, 0);
    return [n === 0 ? `This file has no ${name} sheet.` : `This file has no ${name} sheet — Replace will remove your ${n} ${n === 1 ? one : many}.`];
  });
}

/**
 * Reads a backup file and works out what restoring it would do. Nothing is written until
 * `apply()`. Every row arrives stamped: the parser gives a row with no `updatedAt` the file's
 * exportedAt, and Replace keeps those stamps. A merge is worked out again inside apply(), in one
 * transaction with its single replaceAll, so anything written while the summary was on screen is
 * merged too rather than overwritten.
 */
export async function prepareRestore(a: StorageAdapter, file: File, mode: RestoreMode): Promise<RestorePlan> {
  const bytes = await readBytes(file);
  // Judged by content, not the file name: a renamed or extension-less download is still a backup.
  if (bytes.length < 2 || ZIP_MAGIC.some((b, i) => bytes[i] !== b)) return notABackup();
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "array", cellDates: true });
  } catch {
    return notABackup();
  }
  if (!wb.SheetNames.includes("_meta") || !wb.SheetNames.includes("Preferences")) return notABackup();
  // A parser failure is a bug, not a bad file: let it throw so the caller logs it.
  const parsed: ParseResult = parseWorkbook(wb);
  if (parsed.errors.length) return { ok: false, errors: parsed.errors };

  const current = await a.snapshot();
  const incoming: Snapshot = {
    ...parsed.snapshot,
    // Restoring always lands in a working app, never back at onboarding: a file with no
    // preferences keeps this browser's, or gets the defaults for this browser's language.
    settings: (parsed.snapshot.settings.length
      ? parsed.snapshot.settings
      : current.settings.length
        ? current.settings
        : [defaultSettings(guessDefaults(browserLocale()), new Date().toISOString())]
    ).map((s) => ({ ...s, onboarded: true })),
  };

  if (mode === "replace") {
    const clashes = duplicateLabelIssues(incoming);
    if (clashes.length) return { ok: false, errors: asIssues(clashes) };
    return {
      ok: true,
      summary: replaceSummary(current, incoming),
      created: parsed.created,
      warnings: missingSheetWarnings(parsed.missingSheets, current),
      apply: async () => {
        await a.replaceAll(incoming);
        return { ok: true };
      },
    };
  }

  const { result, summary } = merge(current, incoming);
  const clashes = duplicateLabelIssues(result);
  if (clashes.length) return { ok: false, errors: asIssues(clashes) };
  return {
    ok: true,
    summary,
    created: parsed.created,
    warnings: [],
    apply: () =>
      a.transaction([...TABLES], async (tx): Promise<ApplyOutcome> => {
        const fresh = merge(await tx.snapshot(), incoming).result;
        const late = duplicateLabelIssues(fresh);
        if (late.length) return { ok: false, errors: asIssues(late) };
        await tx.replaceAll(fresh);
        return { ok: true };
      }),
  };
}

/** Deletes everything. With no settings row left, the app sends the user back to onboarding. */
export async function resetEverything(a: StorageAdapter): Promise<void> {
  await a.replaceAll(emptySnapshot());
}
