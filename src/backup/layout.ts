import { halfLabel } from "@/lib/dates";

/**
 * The backup workbook layout. Single source of truth: the exporter writes it, the importer (Task 15)
 * parses it, and the Excel template reuses it. Keep docs/backup-format.md in step with this file.
 */

export const SCHEMA_VERSION = 1;
/** From package.json, injected by Vite `define` (vite.config.ts, vitest.config.ts). */
export const APP_VERSION: string = __APP_VERSION__;

/** Separator between labels sharing one half-hour cell. */
export { LABEL_JOINER } from "@/data/repo/labels";
export const YES = "Yes";

export const SETUP_TYPES = ["Time category", "Habit", "Metric", "Money category", "Weekly group"] as const;
export type SetupType = (typeof SETUP_TYPES)[number];

export const HALF_HOUR_COLUMNS: string[] = Array.from({ length: 48 }, (_, i) => halfLabel(Math.floor(i / 2), i % 2));

export type SheetDef = {
  name: string;
  /** Exact header cells, left to right. */
  columns: readonly string[];
  /** Sheets whose header continues with one column per habit or per metric (see `habitHeaders`, `metricHeaders`). */
  dynamic?: "habits" | "metrics";
};

export const SHEETS = [
  { name: "Preferences", columns: ["Key", "Value"] },
  {
    name: "Setup",
    columns: [
      "Type", "Label", "Color", "Kind", "Target", "Unit", "Decimals", "Monthly budget",
      "Counts as sleep", "Archived", "Order", "Created", "id", "updatedAt",
    ],
  },
  { name: "Accounts", columns: ["Name", "Kind", "Balance", "Archived", "Order", "id", "updatedAt"] },
  { name: "Hours", columns: ["Date", ...HALF_HOUR_COLUMNS] },
  { name: "Habits", columns: ["Date"], dynamic: "habits" },
  { name: "Daily", columns: ["Date", "Mood", "Balance"], dynamic: "metrics" },
  {
    name: "Transactions",
    columns: ["Date", "Type", "Amount", "Category", "Account", "To account", "Get back", "Note", "Import hash", "Import batch", "id", "updatedAt"],
  },
  {
    name: "Owed to me",
    columns: [
      "Date", "Who", "Kind", "Reason", "Amount", "Due date", "From account", "Settled", "Archived", "Expense id", "id", "updatedAt",
    ],
  },
  { name: "Owed payments", columns: ["Date", "Owed id", "Who", "Amount", "Into account", "Note", "id"] },
  { name: "Account history", columns: ["When", "Account", "Action", "Balance", "Previous balance", "id"] },
  { name: "Tasks", columns: ["Date", "Block", "Start", "End", "Task", "Done", "Order", "Block order", "Block id", "id"] },
  { name: "Weekly tasks", columns: ["Week start", "Group", "Task", "Done", "Order", "id", "updatedAt"] },
  { name: "Journal", columns: ["Date", "Text"] },
  { name: "Import rules", columns: ["Source", "Keyword", "Target", "Order", "id"] },
  { name: "_meta", columns: ["Key", "Value"] },
] as const satisfies readonly SheetDef[];

export type SheetName = (typeof SHEETS)[number]["name"];

/** Keys in the `_meta` sheet. */
export const META_KEYS = ["schemaVersion", "exportedAt", "appVersion", "dashboardLayout", "importMappings"] as const;

/** A metric's column header: "Weight (kg)", or just the label when it has no unit. */
export const metricHeader = (label: string, unit: string) => (unit ? `${label} (${unit})` : label);

/**
 * Makes headers unique, case-insensitively, against `taken` and each other. A repeat gets " (2)", " (3)", …
 * so a habit called "Date" cannot collide with the Date column. Columns are matched by header text:
 * the importer runs `habitHeaders` / `metricHeaders` over the file's own Setup rows to get the headers
 * it expects (which covers the " (2)" case), and treats any other header as a new, unknown label.
 */
export function uniqueHeaders(wanted: readonly string[], taken: readonly string[]): string[] {
  const seen = new Set(taken.map((h) => h.toLowerCase()));
  return wanted.map((h) => {
    let candidate = h;
    for (let n = 2; seen.has(candidate.toLowerCase()); n++) candidate = `${h} (${n})`;
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}

const sheetColumns = (name: SheetName): readonly string[] => SHEETS.find((s) => s.name === name)!.columns;

export const habitHeaders = (labels: readonly string[]) => uniqueHeaders(labels, sheetColumns("Habits"));
export const metricHeaders = (headers: readonly string[]) => uniqueHeaders(headers, sheetColumns("Daily"));
