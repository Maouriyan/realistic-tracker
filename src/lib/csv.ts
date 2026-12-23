import { toast } from "sonner";
import { getFileSaver } from "@/lib/platform";
/** A cell that a spreadsheet would run as a formula gets a leading ' so it stays text. */
const FORMULA_START = /^[=+\-@]/;

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (typeof value === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV (CRLF line breaks). Columns are the keys of all rows, in first-seen order. */
export function toCSV(rows: Record<string, unknown>[]): string {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  if (columns.length === 0) return "";
  const lines = [columns.map(cell).join(",")];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(","));
  return lines.join("\r\n");
}

/** Saves `data` as a file through a temporary link click (Claude's save prompt in the artifact build). */
export function downloadFile(name: string, data: BlobPart, mime: string): void {
  const saver = getFileSaver();
  if (saver) {
    void saver(new Blob([data], { type: mime }), name).catch((err: unknown) => {
      toast.error(err instanceof Error ? err.message : "The file couldn't be saved.");
    });
    return;
  }
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
