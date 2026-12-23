import { toast } from "sonner";
import type { StorageAdapter } from "@/data/adapter";
import { runWrite } from "@/data/mutate";
import { saveBlob } from "@/lib/download";
import { loadChunk } from "@/lib/chunks";

/** Backs everything up and downloads the file. The backup code is loaded only now. */
export async function backUpNow(adapter: StorageAdapter): Promise<boolean> {
  const file = await runWrite("your backup", async () => {
    const { exportBackupFile } = await loadChunk(() => import("@/backup/export"));
    return exportBackupFile(adapter);
  });
  if (!file) return false;
  try {
    if ((await saveBlob(file.blob, file.filename)) === "declined") return false;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "The backup file couldn't be saved.");
    return false;
  }
  toast.success("Backup downloaded");
  return true;
}
