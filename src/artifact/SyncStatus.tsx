import { CloudCheck, CloudExclamationPoint, CloudUpload } from "lucide-react";
import { backUpNow } from "@/components/backup/backUpNow";
import { Button } from "@/components/ui/button";
import { useAdapter } from "@/data/hooks";
import { useSyncStatus } from "@/artifact/syncStore";

const TEXT = {
  saved: "Saved to your Claude account",
  saving: "Saving…",
  retrying: "Saving… (Claude is busy, trying again)",
  error: "Latest changes not saved",
} as const;

/** A quiet line that says whether the latest changes are saved. */
export function SyncIndicator({ compact = false }: { compact?: boolean }) {
  const status = useSyncStatus();
  if (!status) return null;
  const Icon = status.state === "error" ? CloudExclamationPoint : status.state === "saved" ? CloudCheck : CloudUpload;
  return (
    <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground" title={TEXT[status.state]}>
      <Icon aria-hidden className={`h-3.5 w-3.5 shrink-0 ${status.state === "error" ? "text-destructive" : ""}`} />
      <span className={compact ? "sr-only" : undefined}>{TEXT[status.state]}</span>
    </p>
  );
}

/** Shown while a change couldn't be saved; it stays until saving works again. */
export function SaveErrorBanner() {
  const adapter = useAdapter();
  const status = useSyncStatus();
  if (status?.state !== "error") return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <CloudExclamationPoint className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
      <span className="mr-auto">
        Your latest changes weren't saved. {status.error} They're still here on this screen, so download a backup to keep
        them. The tracker keeps trying in the background.
      </span>
      <Button size="sm" onClick={() => void backUpNow(adapter)}>Download a backup</Button>
    </div>
  );
}
