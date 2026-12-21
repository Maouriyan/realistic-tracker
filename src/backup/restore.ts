import * as XLSX from "xlsx";
import type { StorageAdapter } from "@/data/adapter";
import { emptySnapshot, type Snapshot } from "@/data/schema";
import { duplicateLabelIssues, merge, type MergeSummary } from "./merge";
import { parseWorkbook, type ParseResult, type RestoreIssue } from "./parse";

export type RestoreMode = "replace" | "merge";
export type { RestoreIssue, MergeSummary };

export type RestorePlan =
  | { ok: true; summary: MergeSummary; created: ParseResult["created"]; apply(): Promise<void> }
  | { ok: false; errors: RestoreIssue[] };

export const NOT_A_BACKUP = "This isn't a Realistic Tracker backup (.xlsx)";
const notABackup = (): RestorePlan => ({
  ok: false,
  errors: [{ sheet: "", row: 0, message: NOT_A_BACKUP }],
});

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

/**
 * Reads a backup file and works out what restoring it would do. Nothing is written until
 * `apply()`, which replaces everything in one call. Every row arrives stamped: the parser gives a
 * row with no `updatedAt` the file's exportedAt, and Replace keeps those stamps.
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

  const incoming: Snapshot = {
    ...parsed.snapshot,
    // Restoring always lands in a working app, never back at onboarding.
    settings: parsed.snapshot.settings.map((s) => ({ ...s, onboarded: true })),
  };
  const current = mode === "merge" ? await a.snapshot() : emptySnapshot();
  const { result, summary } = merge(current, incoming);
  const clashes = duplicateLabelIssues(mode === "merge" ? result : incoming);
  if (clashes.length) return { ok: false, errors: clashes.map((message) => ({ sheet: "", row: 0, message })) };
  return {
    ok: true,
    summary,
    created: parsed.created,
    apply: () => a.replaceAll(mode === "merge" ? result : incoming),
  };
}

/** Deletes everything. With no settings row left, the app sends the user back to onboarding. */
export async function resetEverything(a: StorageAdapter): Promise<void> {
  await a.replaceAll(emptySnapshot());
}
