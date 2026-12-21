import "fake-indexeddb/auto";
import type { StorageAdapter } from "@/data/adapter";
import { createDexieAdapter } from "@/data/dexieAdapter";
import { createMemoryAdapter } from "@/data/memoryAdapter";

let n = 0;

/** The repo suites run against both adapters; Dexie uses fake-indexeddb with a fresh database per test. */
export const ADAPTERS: [string, () => StorageAdapter][] = [
  ["memory", () => createMemoryAdapter()],
  ["dexie", () => createDexieAdapter(`rt-repo-${Date.now()}-${n++}`)],
];
