import { getFileSaver, type SaveOutcome } from "@/lib/platform";

/** Saves a blob through the browser's download flow. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers start the download asynchronously; give them a moment before releasing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Saves a file: a download in the browser, or Claude's save prompt in the artifact build (which
 * the viewer may decline). Rejects with a message to show when the file couldn't be saved.
 */
export async function saveBlob(blob: Blob, filename: string): Promise<SaveOutcome> {
  const saver = getFileSaver();
  if (saver) return saver(blob, filename);
  downloadBlob(blob, filename);
  return "saved";
}
