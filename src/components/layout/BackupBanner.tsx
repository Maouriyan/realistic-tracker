import { DatabaseBackup } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdapter, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { updateSettings } from "@/data/repo/setup";
import { backUpNow } from "@/components/backup/backUpNow";

const DAY_MS = 86_400_000;
/** With no backup yet, the reminder starts this many days after first use. */
const FIRST_BACKUP_AFTER_DAYS = 7;
const SNOOZE_DAYS = 3;

/** Reminds the user to back up. Hidden while snoozed, and until a backup is actually due. */
export function BackupBanner() {
  const adapter = useAdapter();
  const settings = useSettings();
  if (!settings?.onboarded) return null;

  const now = Date.now();
  const snoozedUntil = settings.backupSnoozedUntil ? Date.parse(settings.backupSnoozedUntil) : NaN;
  if (snoozedUntil > now) return null;

  const last = settings.lastBackupAt ? Date.parse(settings.lastBackupAt) : NaN;
  const first = settings.firstUsedAt ? Date.parse(settings.firstUsedAt) : NaN;
  const due = settings.lastBackupAt
    ? now - last > settings.backupReminderDays * DAY_MS
    : now - first >= FIRST_BACKUP_AFTER_DAYS * DAY_MS;
  if (!due) return null;

  const later = () =>
    void runWrite("your reminder", () =>
      updateSettings(adapter, { backupSnoozedUntil: new Date(now + SNOOZE_DAYS * DAY_MS).toISOString() }),
    );

  return (
    <div role="status" aria-label="Backup reminder" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/50 p-3 text-sm">
      <DatabaseBackup className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="mr-auto">
        {settings.lastBackupAt
          ? "It's been a while since your last backup. Your data lives only in this browser."
          : "You haven't backed up yet. Your data lives only in this browser."}
      </span>
      <Button size="sm" onClick={() => void backUpNow(adapter)}>Back up now</Button>
      <Button size="sm" variant="ghost" onClick={later}>Later</Button>
    </div>
  );
}
