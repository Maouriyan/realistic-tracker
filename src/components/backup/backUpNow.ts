import type { StorageAdapter } from "@/data/adapter";
import { runWrite } from "@/data/mutate";
import { downloadBlob } from "@/lib/download";
import { loadChunk } from "@/lib/chunks";

/** Backs everything up and downloads the file. The backup code is loaded only now. */
export async function backUpNow(adapter: StorageAdapter): Promise<boolean> {
  const done = await runWrite(
    "your backup",
    async () => {
      const { exportBackupFile } = await loadChunk(() => import("@/backup/export"));
      const { blob, filename } = await exportBackupFile(adapter);
      downloadBlob(blob, filename);
      return true;
    },
    { success: "Backup downloaded" },
  );
  return done === true;
}
