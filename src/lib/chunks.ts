import { toast } from "sonner";

/**
 * Parts of the app (backup, restore, imports) load only when used. After an update the old
 * pieces may be gone from the server, so loading one fails: then the page has to be reloaded,
 * and we say so instead of reloading by surprise (the user may be mid-entry).
 */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load module script/i;

export function isChunkLoadError(err: unknown): boolean {
  return err instanceof Error && (err.name === "ChunkLoadError" || CHUNK_ERROR.test(err.message));
}

export const NEW_VERSION_MESSAGE = "A new version is ready — reload to continue";
export const CHUNK_ERROR_TEXT = "This part of the app couldn't load. Reload the page to continue.";

/** Shows (once) the toast that offers a reload. */
export function showNewVersionToast(reload: () => void = () => window.location.reload()): void {
  toast(NEW_VERSION_MESSAGE, { id: "new-version", duration: Infinity, action: { label: "Reload", onClick: reload } });
}

/** A dynamic import that, if the file can't be fetched, offers the reload and rethrows. */
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (isChunkLoadError(err)) showNewVersionToast();
    throw err;
  }
}

/** Vite reports failed lazy loads (and their CSS) with this event; offer the reload then too. */
export function listenForChunkErrors(target: Window = window): () => void {
  const onError = () => showNewVersionToast();
  target.addEventListener("vite:preloadError", onError);
  return () => target.removeEventListener("vite:preloadError", onError);
}
