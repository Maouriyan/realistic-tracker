import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import Dexie from "dexie";
import { createDexieAdapter } from "@/data/dexieAdapter";
import { StorageUnavailableError } from "@/data/adapter";
import type { Row } from "@/data/schema";
import { runAdapterContract } from "./adapterContract";

let n = 0;
const uniqueName = () => `rt-test-${Date.now()}-${n++}`;

runAdapterContract(async () => createDexieAdapter(uniqueName()));

const TS = "2026-01-01T00:00:00.000Z";
const category = (id: string, label = id): Row<"categories"> => ({
  id, label, color: "#cbd5e1", countsAsSleep: false, sortOrder: 0, archived: false, createdAt: TS, updatedAt: TS,
});
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("dexie adapter transactions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads through the outer adapter inside a callback see committed data and do not block", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.put("categories", category("c1", "Committed"));
    const seen = await a.transaction(["categories"], async (tx) => {
      await tx.put("categories", category("c1", "Pending"));
      return [(await a.get("categories", "c1"))?.label, ids(await a.list("categories"))];
    });
    expect(seen).toEqual(["Committed", ["c1"]]);
    expect((await a.get("categories", "c1"))?.label).toBe("Pending");
  });

  it("awaiting an outer-adapter write inside a callback times out with a clear error instead of deadlocking", async () => {
    const a = createDexieAdapter(uniqueName(), { transactionTimeoutMs: 50 });
    const listener = vi.fn();
    a.subscribe(listener);
    let lateWrite: Promise<unknown> | undefined;
    const outerPut = { done: false };
    const err = await a
      .transaction(["categories"], async (tx) => {
        await tx.put("categories", category("in-tx"));
        await a.put("categories", category("outer"));
        outerPut.done = true;
        lateWrite = tx.put("categories", category("after-timeout"));
        await lateWrite;
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("Use the transaction's adapter inside transaction()");
    // The queued outer write runs once the abandoned transaction lets go; the transaction's own
    // writes, and any it tries after timing out, are never saved.
    await vi.waitFor(() => expect(outerPut.done).toBe(true));
    await expect(lateWrite).rejects.toThrow("This transaction has already finished");
    expect(ids(await a.list("categories"))).toEqual(["outer"]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("a failed commit writes nothing and notifies nothing", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.put("categories", category("keep"));
    const listener = vi.fn();
    a.subscribe(listener);
    // Let the commit issue all its requests, then fail it, as a full disk would.
    const real = Dexie.prototype.transaction;
    vi.spyOn(Dexie.prototype, "transaction").mockImplementationOnce(function (this: Dexie, ...args: unknown[]) {
      const body = args.pop() as () => Promise<unknown>;
      return (real as (...a: unknown[]) => Promise<unknown>).apply(this, [
        ...args,
        async () => {
          await body();
          throw new Error("disk full");
        },
      ]);
    });
    await expect(
      a.transaction(["categories", "habits"], async (tx) => {
        await tx.put("categories", category("c1"));
        await tx.delete("categories", "keep");
      }),
    ).rejects.toThrow("disk full");
    expect(ids(await a.list("categories"))).toEqual(["keep"]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("runs each write and transaction under the cross-tab write lock when Web Locks exist", async () => {
    let held = false;
    const request = vi.fn(async (_name: string, cb: () => Promise<unknown>) => {
      held = true;
      try {
        return await cb();
      } finally {
        held = false;
      }
    });
    vi.stubGlobal("navigator", { locks: { request } });
    const a = createDexieAdapter(uniqueName());
    await a.put("categories", category("c1"));
    const heldInside = await a.transaction(["categories"], async (tx) => {
      await tx.list("categories");
      await new Promise((r) => setTimeout(r, 0));
      const stillHeld = held;
      await tx.put("categories", category("c2"));
      return stillHeld;
    });
    expect(heldInside).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.every(([name]) => name === "realistic-tracker:write")).toBe(true);
    expect(held).toBe(false);
    expect(ids(await a.list("categories"))).toEqual(["c1", "c2"]);
  });
});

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
