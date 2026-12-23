import { useState } from "react";
import { RestoreDialog } from "@/components/backup/RestoreDialog";
import { BankImportDialog } from "@/components/imports/BankImportDialog";
import { CalendarImportDialog } from "@/components/imports/CalendarImportDialog";
import { backUpNow } from "@/components/backup/backUpNow";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { useAdapter, useDerived, useFormatters, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { deleteImportBatch, listImportBatches, type ImportBatch } from "@/data/repo/bankImport";
import { loadChunk } from "@/lib/chunks";
import { COPY } from "@/lib/platform";

const RESET_WORD = "RESET";

function ResetDialog({ open, onOpenChange, onReset }: { open: boolean; onOpenChange: (o: boolean) => void; onReset: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) setTyped(""); onOpenChange(o); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete everything?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes all your data in {COPY.here} and takes you back to setup. Back up first if you might want it
            again. Type {RESET_WORD} to confirm.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reset-confirm">Type {RESET_WORD} to confirm</Label>
          <Input id="reset-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            disabled={typed !== RESET_WORD}
            onClick={onReset}
          >
            Delete everything
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const RECENT_IMPORTS = 10;
const rowsText = (n: number) => `${n} ${n === 1 ? "transaction" : "transactions"}`;

/** The newest bank imports still here, each removable (with its balance changes) after a confirm. */
function RecentBankImports() {
  const adapter = useAdapter();
  const fmt = useFormatters();
  const { data } = useDerived(["transactions", "accounts"], ["import batches"], listImportBatches);
  const [removing, setRemoving] = useState<ImportBatch | null>(null);
  const batches = (data ?? []).slice(0, RECENT_IMPORTS);
  if (batches.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <h4 className="text-sm font-medium">Recent bank imports</h4>
      <ul aria-label="Recent bank imports" className="divide-y divide-border rounded-md border border-border text-sm">
        {batches.map((b) => (
          <li key={b.batchId} className="flex items-center gap-2 px-3 py-2">
            <span className="mr-auto">
              {fmt.dateTime(new Date(b.at))} · {b.accounts.join(", ") || "No account"} · {rowsText(b.count)}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setRemoving(b)}>Remove</Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => { if (!o) setRemoving(null); }}
        title="Remove this import?"
        description={
          removing
            ? `This removes the ${rowsText(removing.count)} it added and moves the balance back. Rules and the saved columns stay.`
            : ""
        }
        confirmLabel="Remove import"
        destructive
        onConfirm={() => {
          const b = removing;
          setRemoving(null);
          if (b) void runWrite("the import removal", () => deleteImportBatch(adapter, b.batchId), { success: "Import removed" });
        }}
      />
    </div>
  );
}

/** Settings → Data: backup, restore, reset, and the imports. */
export function Data() {
  const adapter = useAdapter();
  const settings = useSettings();
  const fmt = useFormatters();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const lastText = settings?.lastBackupAt ? fmt.dateTime(new Date(settings.lastBackupAt)) : null;

  const reset = async () => {
    await runWrite(
      "the reset",
      async () => {
        const { resetEverything } = await loadChunk(() => import("@/backup/restore"));
        await resetEverything(adapter);
      },
      { success: "Everything was deleted" },
    );
  };

  return (
    <div className="space-y-6">
      <section aria-label="Backup" className="space-y-2">
        <h3 className="font-medium">Back up</h3>
        <p className="text-sm text-muted-foreground">
          {lastText ? `Last backup: ${lastText}` : "You haven't backed up yet."}
        </p>
        <Button
          disabled={busy}
          onClick={async () => { setBusy(true); await backUpNow(adapter); setBusy(false); }}
        >
          Back up now
        </Button>
        <p className="text-sm text-muted-foreground">
          The online app and the downloaded file keep separate data. Use a backup to move between them.
        </p>
      </section>

      <section aria-label="Restore" className="space-y-2">
        <h3 className="font-medium">Restore</h3>
        <p className="text-sm text-muted-foreground">Bring in a backup file, merging with or replacing what's here.</p>
        <Button variant="outline" onClick={() => setRestoreOpen(true)}>Restore…</Button>
      </section>

      <section aria-label="Imports" className="space-y-2">
        <h3 className="font-medium">Import</h3>
        <p className="text-sm text-muted-foreground">Bring in a calendar file as time on your hourly grid, or a bank statement CSV as transactions.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCalendarOpen(true)}>Import calendar</Button>
          <Button variant="outline" onClick={() => setBankOpen(true)}>Import bank CSV</Button>
        </div>
        <RecentBankImports />
      </section>

      <section aria-label="Reset" className="space-y-2">
        <h3 className="font-medium">Reset</h3>
        <p className="text-sm text-muted-foreground">Delete everything in {COPY.here} and start over.</p>
        <Button variant="destructive" onClick={() => setResetOpen(true)}>Reset everything…</Button>
      </section>

      <CalendarImportDialog open={calendarOpen} onOpenChange={setCalendarOpen} />
      <BankImportDialog open={bankOpen} onOpenChange={setBankOpen} />
      <RestoreDialog open={restoreOpen} onOpenChange={setRestoreOpen} />
      <ResetDialog open={resetOpen} onOpenChange={setResetOpen} onReset={() => void reset()} />
    </div>
  );
}
