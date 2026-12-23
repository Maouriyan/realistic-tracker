import { useSyncExternalStore } from "react";
import type { ClaudeDbAdapter, SyncStatus } from "@/data/claudeDbAdapter";

/** Hands the artifact's storage adapter to the few components that show its saving state. */
let source: ClaudeDbAdapter | null = null;
let loadedDocs = 0;
const progressListeners = new Set<() => void>();

export function connectSync(adapter: ClaudeDbAdapter): void {
  source = adapter;
  adapter.onLoadProgress((n) => {
    loadedDocs = n;
    for (const l of [...progressListeners]) l();
  });
}

const subscribeStatus = (cb: () => void) => source?.onStatus(cb) ?? (() => {});
const subscribeProgress = (cb: () => void) => {
  progressListeners.add(cb);
  return () => void progressListeners.delete(cb);
};

/** Null outside the artifact build. */
export const useSyncStatus = (): SyncStatus | null => useSyncExternalStore(subscribeStatus, () => source?.status() ?? null);
export const useLoadProgress = (): number => useSyncExternalStore(subscribeProgress, () => loadedDocs);
