import { DatabaseBackup } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdapter, useDerived, useSettings } from "@/data/hooks";
import { useStoragePersisted } from "@/data/persistence";
import type { TableName } from "@/data/schema";
import { addDays, toDateStr } from "@/lib/dates";
import { runWrite } from "@/data/mutate";
import { updateSettings } from "@/data/repo/setup";
import { backUpNow } from "@/components/backup/backUpNow";

const DAY_MS = 86_400_000;
/** With no backup yet, the reminder starts this many days after first use. */
const FIRST_BACKUP_AFTER_DAYS = 7;
/** Without persistent storage and no backup yet, it starts after one day (or sooner, see below). */
const UNSAFE_FIRST_BACKUP_AFTER_DAYS = 1;
/** "Later" hides it this long; without persistent storage it keeps coming back until a backup. */
const SNOOZE_DAYS = 3;
const DATED_TABLES = [
  "timeSlots", "habitLogs", "moods", "metricLogs", "dailyBalances", "transactions",
  "receivables", "receivablePayments", "taskBlocks", "journal",
] as const satisfies TableName[];
const LAST_DAY = "9999-12-31";

/** Is anything dated after `day`? (Data past the onboarding day means it's in real use.) */
function useHasDataAfter(day: string | null) {
  return useDerived([...DATED_TABLES], ["after", day], async (a) => {
    if (!day) return false;
    const from = addDays(day, 1);
    const range = { field: "date", from, to: LAST_DAY } as const;
    for (const t of DATED_TABLES) {
      if ((await a.list<typeof t>(t, { range })).length) return true;
    }
    return false;
  }).data;
}

/**
 * Reminds the user to back up. Hidden while snoozed, and until a backup is actually due. When the
 * browser didn't grant persistent storage it may clear the data, so with no backup yet the
 * reminder starts from day 1.
 */
export function BackupBanner() {
  const adapter = useAdapter();
  const settings = useSettings();
  const persisted = useStoragePersisted();
  const first = settings?.firstUsedAt ? Date.parse(settings.firstUsedAt) : NaN;
  const atRisk = persisted === false && !!settings?.onboarded && !settings.lastBackupAt;
  const hasLaterData = useHasDataAfter(atRisk && !Number.isNaN(first) ? toDateStr(new Date(first)) : null);
  if (!settings?.onboarded) return null;

  const now = Date.now();
  const snoozedUntil = settings.backupSnoozedUntil ? Date.parse(settings.backupSnoozedUntil) : NaN;
  if (snoozedUntil > now) return null;

  const last = settings.lastBackupAt ? Date.parse(settings.lastBackupAt) : NaN;
  const due = settings.lastBackupAt
    ? now - last > settings.backupReminderDays * DAY_MS
    : atRisk
      ? now - first >= UNSAFE_FIRST_BACKUP_AFTER_DAYS * DAY_MS || hasLaterData === true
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
        {atRisk
          ? "This browser may clear its storage. Keep a backup file."
          : settings.lastBackupAt
            ? "It's been a while since your last backup. Your data lives only in this browser."
            : "You haven't backed up yet. Your data lives only in this browser."}
      </span>
      <Button size="sm" onClick={() => void backUpNow(adapter)}>Back up now</Button>
      <Button size="sm" variant="ghost" onClick={later}>Later</Button>
    </div>
  );
}
