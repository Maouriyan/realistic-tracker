import { createContext, useContext } from "react";

/**
 * Whether the browser granted persistent storage (navigator.storage.persist()), asked once per
 * launch by StorageGate. null while unknown. When false the browser may clear the data under
 * storage pressure, so the backup reminder starts sooner.
 */
export const StoragePersistedContext = createContext<boolean | null>(null);

export const useStoragePersisted = (): boolean | null => useContext(StoragePersistedContext);
