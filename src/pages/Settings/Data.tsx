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
import { useAdapter, useFormatters, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";

const RESET_WORD = "RESET";

function ResetDialog({ open, onOpenChange, onReset }: { open: boolean; onOpenChange: (o: boolean) => void; onReset: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) setTyped(""); onOpenChange(o); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete everything?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes all your data in this browser and takes you back to setup. Back up first if you might want it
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
    const { resetEverything } = await import("@/backup/restore");
    await runWrite("the reset", () => resetEverything(adapter), { success: "Everything was deleted" });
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
      </section>

      <section aria-label="Reset" className="space-y-2">
        <h3 className="font-medium">Reset</h3>
        <p className="text-sm text-muted-foreground">Delete everything in this browser and start over.</p>
        <Button variant="destructive" onClick={() => setResetOpen(true)}>Reset everything…</Button>
      </section>

      <CalendarImportDialog open={calendarOpen} onOpenChange={setCalendarOpen} />
      <BankImportDialog open={bankOpen} onOpenChange={setBankOpen} />
      <RestoreDialog open={restoreOpen} onOpenChange={setRestoreOpen} />
      <ResetDialog open={resetOpen} onOpenChange={setResetOpen} onReset={() => void reset()} />
    </div>
  );
}
