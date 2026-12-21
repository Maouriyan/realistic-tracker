import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdapter } from "@/data/hooks";
import type { Filter } from "@/data/adapter";
import type { TableName } from "@/data/schema";
import { downloadFile, toCSV } from "@/lib/csv";
import { instantRange, type DateRange } from "./helpers";
import { Panel, RangePicker } from "./shared";

/** Tables that grow every day: exported for the selected range, by this date field. */
const BOUNDED: { table: TableName; label: string; field: string }[] = [
  { table: "timeSlots", label: "Hours", field: "date" },
  { table: "habitLogs", label: "Habit logs", field: "date" },
  { table: "moods", label: "Mood", field: "date" },
  { table: "metricLogs", label: "Number logs", field: "date" },
  { table: "dailyBalances", label: "Daily balances", field: "date" },
  { table: "transactions", label: "Transactions", field: "date" },
  { table: "receivables", label: "Owed to me", field: "date" },
  { table: "receivablePayments", label: "Owed payments", field: "date" },
  { table: "taskBlocks", label: "Task blocks", field: "date" },
  { table: "journal", label: "Journal", field: "date" },
  { table: "accountLogs", label: "Account history", field: "at" },
];

/** Setup tables are small and describe everything else, so they are exported whole. */
const SETUP: { table: TableName; label: string }[] = [
  { table: "categories", label: "Categories" },
  { table: "habits", label: "Habits" },
  { table: "metrics", label: "Numbers" },
  { table: "accounts", label: "Accounts" },
  { table: "moneyCategories", label: "Money categories" },
  { table: "weeklyTaskGroups", label: "Weekly groups" },
];

export function RawTables({ range, onRange }: { range: DateRange; onRange: (r: DateRange) => void }) {
  const a = useAdapter();

  async function exportTable(table: TableName, label: string, field?: string) {
    try {
      let filter: Filter<TableName> | undefined;
      if (field) {
        const bounds = field === "at" ? instantRange(range) : range;
        filter = { range: { field, from: bounds.from, to: bounds.to } } as Filter<TableName>;
      }
      const rows = await a.list(table, filter);
      const name = field ? `realistic-tracker-${table}-${range.from}_to_${range.to}.csv` : `realistic-tracker-${table}.csv`;
      // The byte-order mark makes Excel read the file as UTF-8.
      downloadFile(name, `\uFEFF${toCSV(rows as Record<string, unknown>[])}`, "text/csv;charset=utf-8");
    } catch {
      toast.error(`Couldn't export ${label}. Try again.`);
    }
  }

  const row = (table: TableName, label: string, scope: string, field?: string) => (
    <li key={table} className="flex items-center justify-between gap-3 border-t py-2 first:border-t-0">
      <span>
        <span className="text-sm font-medium">{label}</span>
        <span className="ml-2 text-xs text-muted-foreground">{scope}</span>
      </span>
      <Button type="button" size="sm" variant="outline" aria-label={`Export ${label} as CSV`} onClick={() => void exportTable(table, label, field)}>
        <Download /> CSV
      </Button>
    </li>
  );

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={onRange} />
      <Panel title="Daily records">
        <p className="text-sm text-muted-foreground">Exports the selected range.</p>
        <ul aria-label="Daily records">{BOUNDED.map((t) => row(t.table, t.label, "selected range", t.field))}</ul>
      </Panel>
      <Panel title="Setup">
        <p className="text-sm text-muted-foreground">Exports every row.</p>
        <ul aria-label="Setup">{SETUP.map((t) => row(t.table, t.label, "all rows"))}</ul>
      </Panel>
    </div>
  );
}
