import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import type { TableName } from "@/data/schema";
import type { RestoreIssue, RestoreMode, RestorePlan } from "@/backup/restore";
import { backUpNow } from "@/components/backup/backUpNow";
import { CHUNK_ERROR_TEXT, isChunkLoadError, loadChunk } from "@/lib/chunks";
import { COPY } from "@/lib/platform";

const TABLE_NAMES: Record<TableName, string> = {
  settings: "Preferences", categories: "Time categories", timeSlots: "Hours", habits: "Habits",
  habitLogs: "Habit entries", moods: "Moods", metrics: "Numbers", metricLogs: "Number entries",
  accounts: "Accounts", accountLogs: "Account history", dailyBalances: "Daily balances",
  moneyCategories: "Money categories", transactions: "Transactions", receivables: "Owed to me",
  receivablePayments: "Payments received", taskBlocks: "Task blocks", dailyTasks: "Daily tasks",
  weeklyTaskGroups: "Weekly groups", weeklyTasks: "Weekly tasks", journal: "Journal",
  dashboardLayout: "Dashboard layout", importRules: "Import rules", importMappings: "Bank mappings",
};
const CREATED_KINDS: Record<string, string> = {
  categories: "Time category", habits: "Habit", metrics: "Number", moneyCategories: "Money category",
  weeklyTaskGroups: "Weekly group", accounts: "Account",
};

export const MERGE_NOTE = "Merging adds and updates; things you deleted elsewhere won't be deleted here.";

const where = (e: RestoreIssue) =>
  [e.sheet, e.row > 0 ? `row ${e.row}` : "", e.column ? `column ${e.column}` : ""].filter(Boolean).join(", ");

/** Pick a backup file, choose Replace or Merge, review what would change, then apply. */
export function RestoreDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const adapter = useAdapter();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [plan, setPlan] = useState<RestorePlan | null>(null);
  const [reading, setReading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    if (!open) {
      latest.current++;
      setFile(null);
      setPlan(null);
      setMode("merge");
      setReading(false);
    }
  }, [open]);

  // Re-read whenever the file or mode changes; a slower, older read never overwrites a newer one.
  useEffect(() => {
    if (!file) return;
    const run = ++latest.current;
    setReading(true);
    setPlan(null);
    void (async () => {
      let next: RestorePlan;
      try {
        const { prepareRestore } = await loadChunk(() => import("@/backup/restore"));
        next = await prepareRestore(adapter, file, mode);
      } catch (err) {
        console.error(err);
        const message = isChunkLoadError(err) ? CHUNK_ERROR_TEXT : "Couldn't read that file.";
        next = { ok: false, errors: [{ sheet: "", row: 0, message }] };
      }
      if (run !== latest.current) return;
      setPlan(next);
      setReading(false);
    })();
  }, [file, mode, adapter]);

  const apply = async () => {
    if (!plan?.ok) return;
    setApplying(true);
    const outcome = await runWrite("your restore", () => plan.apply());
    setApplying(false);
    if (!outcome) return;
    // The data here changed while the summary was open, and merging now would clash: show why instead.
    if (!outcome.ok) return setPlan({ ok: false, errors: outcome.errors });
    toast.success("Backup restored");
    onOpenChange(false);
  };

  const backUpFirst = async () => {
    setBackingUp(true);
    await backUpNow(adapter);
    setBackingUp(false);
  };

  const replacing = mode === "replace";
  const shown = plan?.ok ? (Object.keys(plan.summary) as TableName[]).filter((t) => {
    const c = plan.summary[t];
    return c.added + c.updated + c.unchanged + c.removed > 0;
  }) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Restore from a backup</DialogTitle>
          <DialogDescription>Choose a Realistic Tracker backup file (.xlsx).</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="restore-file">Backup file</Label>
            <Input
              id="restore-file" type="file" accept=".xlsx"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">How to restore</legend>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="restore-mode" className="mt-1" checked={mode === "merge"} onChange={() => setMode("merge")} />
              <span><strong>Merge</strong> — add the backup to what's here.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="restore-mode" className="mt-1" checked={mode === "replace"} onChange={() => setMode("replace")} />
              <span><strong>Replace</strong> — swap everything here for the backup.</span>
            </label>
            <p className="text-sm text-muted-foreground">
              {mode === "merge" ? MERGE_NOTE : "Replace removes everything currently here and puts the backup in its place."}
            </p>
          </fieldset>

          <div aria-live="polite" className="space-y-3">
            {reading && <p className="text-sm text-muted-foreground">Reading the file…</p>}
            {plan && !plan.ok && (
              <div className="space-y-2 rounded-md border border-destructive p-3 text-sm">
                <p className="font-medium text-destructive">This file can't be restored yet. Nothing was changed.</p>
                <ul className="list-disc space-y-1 pl-5">
                  {plan.errors.map((e, i) => (
                    <li key={i}>
                      {where(e) && <span className="font-medium">{where(e)}: </span>}
                      {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan?.ok && (
              <>
                {shown.length === 0 ? (
                  <p className="text-sm text-muted-foreground">This backup is empty.</p>
                ) : (
                  <table className="w-full text-sm">
                    <caption className="sr-only">What restoring will change</caption>
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1 pr-2 font-medium">Section</th>
                        <th className="px-2 py-1 text-right font-medium">Added</th>
                        <th className="px-2 py-1 text-right font-medium">Updated</th>
                        <th className="py-1 pl-2 text-right font-medium">Unchanged</th>
                        {replacing && <th className="py-1 pl-2 text-right font-medium">Removed</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((t) => (
                        <tr key={t} className="border-b last:border-0">
                          <th scope="row" className="py-1 pr-2 text-left font-normal">{TABLE_NAMES[t]}</th>
                          <td className="px-2 py-1 text-right tabular-nums">{plan.summary[t].added}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{plan.summary[t].updated}</td>
                          <td className="py-1 pl-2 text-right tabular-nums">{plan.summary[t].unchanged}</td>
                          {replacing && <td className="py-1 pl-2 text-right tabular-nums">{plan.summary[t].removed}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {plan.warnings.length > 0 && (
                  <ul className="space-y-1 rounded-md border border-destructive p-3 text-sm">
                    {plan.warnings.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                )}
                {plan.created.length > 0 && (
                  <div className="space-y-1 text-sm">
                    <p className="font-medium">These weren't in the backup's setup, so they will be created:</p>
                    <ul className="list-disc pl-5">
                      {plan.created.map((c, i) => (
                        <li key={i}>{CREATED_KINDS[c.table] ?? c.table}: {c.label}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="outline" onClick={() => void backUpFirst()} disabled={backingUp || applying}>
            Back up {COPY.here} first
          </Button>
          <Button onClick={() => void apply()} disabled={!plan?.ok || reading || applying}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
