import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import Dexie from "dexie";
import { createDexieAdapter } from "@/data/dexieAdapter";
import { StorageUnavailableError } from "@/data/adapter";
import type { Row } from "@/data/schema";
import { runAdapterContract } from "./adapterContract";

let n = 0;
const uniqueName = () => `rt-test-${Date.now()}-${n++}`;

runAdapterContract(async (options) => createDexieAdapter(uniqueName(), options));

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

  it("releases the write lock when the transaction callback rejects", async () => {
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
    await expect(
      a.transaction(["categories"], async (tx) => {
        await tx.put("categories", category("c1"));
        await new Promise((r) => setTimeout(r, 0));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(request).toHaveBeenCalledTimes(1);
    expect(held).toBe(false);
    // The next writer gets the lock and runs.
    await a.put("categories", category("c2"));
    expect(request).toHaveBeenCalledTimes(2);
    expect(held).toBe(false);
    expect(ids(await a.list("categories"))).toEqual(["c2"]);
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

/** Dexie does not export its Table class, so take its prototype from a table instance. */
function tableProto() {
  const probe = new Dexie(uniqueName());
  probe.version(1).stores({ t: "id" });
  // Each database derives its own Table class; the shared base is the one that owns toArray.
  let proto = Object.getPrototypeOf(probe.table("t")) as object;
  while (!Object.prototype.hasOwnProperty.call(proto, "toArray")) proto = Object.getPrototypeOf(proto) as object;
  return proto as { toArray: () => Promise<unknown[]> };
}

describe("dexie adapter indexes", () => {
  afterEach(() => vi.restoreAllMocks());

  const log = (id: string, at: string): Row<"accountLogs"> => ({
    id, accountId: "a1", at, action: "reconciled", balance: 1, previousBalance: 0, createdAt: TS, updatedAt: TS,
  });

  it("a range on accountLogs.at reads through the index, not the whole table", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.putMany("accountLogs", [
      log("old", "2026-01-05T10:00:00.000Z"),
      log("in1", "2026-02-05T10:00:00.000Z"),
      log("in2", "2026-02-20T10:00:00.000Z"),
      log("new", "2026-04-05T10:00:00.000Z"),
    ]);
    const full = vi.spyOn(tableProto(), "toArray");
    const rows = await a.list("accountLogs", {
      range: { field: "at", from: "2026-02-01T00:00:00.000Z", to: "2026-02-28T23:59:59.999Z" },
    });
    expect(ids(rows)).toEqual(["in1", "in2"]);
    expect(full).not.toHaveBeenCalled();
    // A field with no index still works, by falling back to a full read.
    await a.list("accountLogs", { range: { field: "createdAt", from: TS, to: TS } });
    expect(full).toHaveBeenCalledTimes(1);
  });

  it("upgrades a version 1 database, keeping its data and gaining the at index", async () => {
    const name = uniqueName();
    const tables = Object.fromEntries(
      ["categories", "accountLogs"].map((t) => [t, t === "accountLogs" ? "id,accountId" : "id"]),
    );
    const old = new Dexie(name);
    old.version(1).stores(tables);
    await old.table("categories").put(category("c1"));
    await old.table("accountLogs").put(log("l1", "2026-02-05T10:00:00.000Z"));
    old.close();

    const a = createDexieAdapter(name);
    expect(ids(await a.list("categories"))).toEqual(["c1"]);
    const full = vi.spyOn(tableProto(), "toArray");
    const rows = await a.list("accountLogs", {
      range: { field: "at", from: "2026-02-01T00:00:00.000Z", to: "2026-02-28T23:59:59.999Z" },
    });
    expect(ids(rows)).toEqual(["l1"]);
    expect(full).not.toHaveBeenCalled();
  });
});

describe("dexie adapter reads", () => {
  afterEach(() => vi.restoreAllMocks());

  const slot = (date: string, hour: number): Row<"timeSlots"> => ({
    id: `ts:${date}:${hour}:0:c`, date, hour, half: 0, categoryId: "c", createdAt: TS, updatedAt: TS,
  });

  it("an equality filter on an indexed field reads only the matching rows, not the whole table", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.putMany("timeSlots", [slot("2026-01-01", 1), slot("2026-01-01", 2), slot("2026-01-02", 3)]);
    // A full-table read walks the object store itself; an index lookup walks an IDBIndex instead.
    const store = vi.spyOn(IDBObjectStore.prototype, "getAll");
    const cursor = vi.spyOn(IDBObjectStore.prototype, "openCursor");
    const rows = await a.list("timeSlots", { eq: { date: "2026-01-01" } });
    expect(ids(rows)).toEqual(["ts:2026-01-01:1:0:c", "ts:2026-01-01:2:0:c"]);
    expect(store).not.toHaveBeenCalled();
    expect(cursor).not.toHaveBeenCalled();
  });

  it("an equality filter on an unindexed field still works", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.putMany("timeSlots", [slot("2026-01-01", 1), slot("2026-01-01", 2)]);
    expect(ids(await a.list("timeSlots", { eq: { hour: 2 } }))).toEqual(["ts:2026-01-01:2:0:c"]);
  });

  it("combines an indexed equality with another field", async () => {
    const a = createDexieAdapter(uniqueName());
    await a.putMany("timeSlots", [slot("2026-01-01", 1), slot("2026-01-01", 2), slot("2026-01-02", 2)]);
    expect(ids(await a.list("timeSlots", { eq: { date: "2026-01-01", hour: 2 } }))).toEqual(["ts:2026-01-01:2:0:c"]);
  });
});
