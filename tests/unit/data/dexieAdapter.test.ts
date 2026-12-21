import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { createDexieAdapter } from "@/data/dexieAdapter";
import { StorageUnavailableError } from "@/data/adapter";
import { runAdapterContract } from "./adapterContract";

let n = 0;
const uniqueName = () => `rt-test-${Date.now()}-${n++}`;

runAdapterContract(async () => createDexieAdapter(uniqueName()));

describe("dexie adapter availability", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("open() throws StorageUnavailableError when indexedDB is undefined", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const err = await createDexieAdapter(uniqueName()).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StorageUnavailableError);
  });

  it("open() throws StorageUnavailableError when indexedDB.open errors", async () => {
    const cause = new Error("SecurityError");
    vi.stubGlobal("indexedDB", {
      open: () => {
        const req: { onerror?: () => void; error: Error } = { error: cause };
        setTimeout(() => req.onerror?.(), 0);
        return req;
      },
    });
    const err = await createDexieAdapter(uniqueName()).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StorageUnavailableError);
    expect((err as StorageUnavailableError).cause).toBe(cause);
  });

  it("open() throws StorageUnavailableError when indexedDB.open throws synchronously", async () => {
    const cause = new Error("denied");
    vi.stubGlobal("indexedDB", { open: () => { throw cause; } });
    const err = await createDexieAdapter(uniqueName()).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StorageUnavailableError);
    expect((err as StorageUnavailableError).cause).toBe(cause);
  });

  it("open() throws StorageUnavailableError when indexedDB.open is blocked", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        const req: { onblocked?: () => void } = {};
        setTimeout(() => req.onblocked?.(), 0);
        return req;
      },
    });
    const err = await createDexieAdapter(uniqueName()).open().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StorageUnavailableError);
  });

  it("open() wraps Dexie's own open errors", async () => {
    const a = createDexieAdapter(uniqueName());
    // Probe passes (real fake-indexeddb), but make Dexie's open fail by deleting the API after the probe.
    const real = indexedDB.open.bind(indexedDB);
    let calls = 0;
    vi.spyOn(indexedDB, "open").mockImplementation((...args: Parameters<typeof real>) => {
      calls++;
      if (calls > 1) throw new Error("dexie-level failure");
      return real(...args);
    });
    const err = await a.open().catch((e: unknown) => e);
    vi.restoreAllMocks();
    expect(err).toBeInstanceOf(StorageUnavailableError);
    expect((err as StorageUnavailableError).cause).toBeDefined();
  });

  it("requestPersistence returns false when navigator.storage is absent", async () => {
    vi.stubGlobal("navigator", {});
    expect(await createDexieAdapter(uniqueName()).requestPersistence()).toBe(false);
  });

  it("requestPersistence returns false when persist throws", async () => {
    vi.stubGlobal("navigator", { storage: { persist: () => Promise.reject(new Error("no")) } });
    expect(await createDexieAdapter(uniqueName()).requestPersistence()).toBe(false);
  });

  it("requestPersistence returns persist()'s answer when supported", async () => {
    vi.stubGlobal("navigator", { storage: { persist: () => Promise.resolve(true) } });
    expect(await createDexieAdapter(uniqueName()).requestPersistence()).toBe(true);
  });
});
