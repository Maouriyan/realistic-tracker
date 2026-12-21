import Dexie, { type Table } from "dexie";
import {
  applyFilter,
  DEFAULT_TRANSACTION_TIMEOUT_MS,
  StorageUnavailableError,
  validateRow,
  validateSnapshot,
  withTimeLimit,
  type AdapterOptions,
  type Filter,
  type StorageAdapter,
} from "./adapter";
import { TABLES, emptySnapshot, type Row, type Snapshot, type TableName } from "./schema";

type IndexMap = Partial<Record<TableName, string[]>>;

/** Version 1's indexes, frozen: databases created by it must upgrade, so never edit this. */
const INDEXES_V1: IndexMap = {
  timeSlots: ["date"],
  habitLogs: ["date"],
  moods: ["date"],
  metricLogs: ["date"],
  dailyBalances: ["date"],
  transactions: ["date", "accountId", "importHash"],
  receivables: ["date"],
  receivablePayments: ["date"],
  taskBlocks: ["date"],
  journal: ["date"],
  weeklyTasks: ["weekStart"],
  dailyTasks: ["blockId"],
  accountLogs: ["accountId"],
};

/** Version 2 adds an `at` index so Reports can read account history by date range. */
const INDEXES: IndexMap = { ...INDEXES_V1, accountLogs: ["accountId", "at"] };

const stores = (indexes: IndexMap) =>
  Object.fromEntries(TABLES.map((t) => [t, ["id", ...(indexes[t] ?? [])].join(",")]));

const UNAVAILABLE =
  "This browser is not allowing local storage (IndexedDB) for this page, so Realistic Tracker can't save your data here.";

/** Open a throwaway database through the current global to detect refusal up front. */
function probeIndexedDB(probeName: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!idb) {
      reject(new StorageUnavailableError(UNAVAILABLE, { cause: new Error("indexedDB is undefined") }));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(probeName);
    } catch (cause) {
      reject(new StorageUnavailableError(UNAVAILABLE, { cause }));
      return;
    }
    req.onerror = () => reject(new StorageUnavailableError(UNAVAILABLE, { cause: req.error ?? undefined }));
    req.onblocked = () => reject(new StorageUnavailableError(UNAVAILABLE, { cause: new Error("indexedDB open blocked") }));
    req.onsuccess = () => {
      try {
        req.result.close();
        idb.deleteDatabase(probeName);
      } catch {
        /* probe cleanup is best-effort */
      }
      resolve();
    };
  });
}

const WRITE_LOCK = "realistic-tracker:write";

/** Marks an id the transaction deleted. */
const DELETED = Symbol("deleted");

/** A running transaction's own writes, held in memory until its callback resolves. */
interface Overlay {
  tables: Set<TableName>;
  /** Final pending value per id, per table: a parsed row, or DELETED. */
  rows: Map<TableName, Map<string, unknown>>;
  /** Tables emptied by replaceAll inside the transaction; committed rows there are ignored. */
  cleared: Set<TableName>;
  /** False once the transaction has finished (committed, failed or timed out). */
  open: boolean;
}

/** Runs `op` holding the cross-tab write lock when the browser has Web Locks; otherwise just runs it. */
function withWriteLock<R>(op: () => Promise<R>): Promise<R> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks || typeof locks.request !== "function") return op();
  return locks.request(WRITE_LOCK, op) as Promise<R>;
}

/**
 * IndexedDB-backed adapter.
 *
 * Transactions are buffered: the callback gets a tx-scoped adapter whose writes are validated
 * at once but held in memory, and whose reads see committed data merged with those pending
 * writes. Nothing touches IndexedDB until the callback resolves; then every write goes in one
 * Dexie `rw` transaction. This keeps IndexedDB's auto-commit away from the callback, so it may
 * await anything (nested helpers, timers) without a PrematureCommitError.
 *
 * Isolation (single-user app): writes and transactions on one adapter run one at a time through
 * an in-tab queue and, where `navigator.locks` exists, under one cross-tab lock held for the
 * whole read-modify-write and commit. A transaction therefore reads committed data plus its own
 * writes, and no other writer can commit in between. Plain reads outside a transaction are not
 * queued and see committed data. Without Web Locks, two tabs' writes can interleave.
 *
 * Inside a transaction callback use only the tx adapter. A write through the outer adapter
 * queues behind the running transaction; if the callback awaits it, the transaction times out
 * (`transactionTimeoutMs`) with a TransactionTimeoutError and its own writes are discarded. The
 * queued outer write then runs and is saved separately, as an ordinary top-level write.
 */
export function createDexieAdapter(
  dbName = "realistic-tracker",
  options: AdapterOptions = {},
): StorageAdapter {
  const db = new Dexie(dbName);
  db.version(1).stores(stores(INDEXES_V1));
  db.version(2).stores(stores(INDEXES)); // adds an index only; existing rows are kept as they are
  const timeoutMs = options.transactionTimeoutMs ?? DEFAULT_TRANSACTION_TIMEOUT_MS;
  const listeners = new Set<(changed: TableName[]) => void>();
  let opening: Promise<void> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const table = <T extends TableName>(t: T) => db.table(t) as Table<Row<T>, string>;

  const emit = (tables: TableName[]) => {
    const changed = [...new Set(tables)];
    if (changed.length === 0) return;
    for (const l of [...listeners]) {
      try {
        l(changed);
      } catch {
        /* a failing subscriber must not break writes */
      }
    }
  };

  /**
   * Committed rows, narrowed by an index when the filter allows it, then filtered and ordered.
   * A range on an indexed field wins; otherwise an equality on an indexed field. Anything else
   * reads the whole table, so the filter fields used on large tables must be indexed.
   */
  async function readList<T extends TableName>(name: T, filter?: Filter<T>): Promise<Row<T>[]> {
    const t = table(name);
    const indexed = (INDEXES[name] ?? []) as string[];
    const range = filter?.range;
    // Only a string or a finite number can be an index key (NaN would throw); other values are
    // matched by applyFilter below instead.
    const eq = Object.entries(filter?.eq ?? {}).find(
      ([k, v]) => indexed.includes(k) && (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))),
    );
    let rows: Row<T>[];
    if (range && indexed.includes(range.field)) {
      rows = await t.where(range.field).between(range.from, range.to, true, true).toArray();
    } else if (eq) {
      rows = await t.where(eq[0]).equals(eq[1] as string | number).toArray();
    } else {
      rows = await t.toArray();
    }
    return applyFilter(rows, filter);
  }

  /** One writer at a time: in this tab via the queue, across tabs via the write lock. */
  function exclusive<R>(op: () => Promise<R>): Promise<R> {
    const run = queue.then(() => withWriteLock(op));
    queue = run.catch(() => undefined);
    return run;
  }

  /** Writes the overlay in one IndexedDB transaction; returns the tables it changed. */
  async function commit(o: Overlay): Promise<TableName[]> {
    const changed = TABLES.filter((t) => o.cleared.has(t) || (o.rows.get(t)?.size ?? 0) > 0);
    if (changed.length === 0) return [];
    await db.transaction("rw", changed.map((t) => db.table(t)), async () => {
      for (const t of changed) {
        const store = db.table(t) as Table<unknown, string>;
        const puts: unknown[] = [];
        const deletes: string[] = [];
        for (const [id, v] of o.rows.get(t) ?? []) {
          if (v === DELETED) deletes.push(id);
          else puts.push(v);
        }
        if (o.cleared.has(t)) await store.clear();
        if (deletes.length) await store.bulkDelete(deletes);
        if (puts.length) await store.bulkPut(puts);
      }
    });
    return changed;
  }

  function txAdapter(o: Overlay): StorageAdapter {
    /** Like the memory adapter, a transaction may only touch the tables it declared. */
    const guard = (...tables: TableName[]) => {
      if (!o.open) throw new Error("This transaction has already finished");
      for (const t of tables) {
        if (!o.tables.has(t)) throw new Error(`Table ${t} is not part of this transaction`);
      }
    };
    const pendingIn = (t: TableName) => {
      let m = o.rows.get(t);
      if (!m) o.rows.set(t, (m = new Map()));
      return m;
    };

    const list = async <T extends TableName>(name: T, filter?: Filter<T>): Promise<Row<T>[]> => {
      guard(name);
      const committed = o.cleared.has(name) ? [] : await readList(name, filter);
      const merged = new Map<string, Row<T>>(committed.map((r) => [r.id, r]));
      for (const [id, v] of o.rows.get(name) ?? []) {
        merged.delete(id);
        if (v !== DELETED) merged.set(id, structuredClone(v) as Row<T>);
      }
      return applyFilter([...merged.values()], filter);
    };

    const tx: StorageAdapter = {
      async open() {},
      list,
      async get<T extends TableName>(name: T, id: string) {
        guard(name);
        const pending = o.rows.get(name);
        if (pending?.has(id)) {
          const v = pending.get(id);
          return v === DELETED ? undefined : (structuredClone(v) as Row<T>);
        }
        return o.cleared.has(name) ? undefined : table(name).get(id);
      },
      async put(name, row) {
        guard(name);
        const v = validateRow(name, row);
        pendingIn(name).set(v.id, v);
      },
      async putMany(name, rows) {
        guard(name);
        const parsed = rows.map((r) => validateRow(name, r));
        for (const v of parsed) pendingIn(name).set(v.id, v);
      },
      async delete(name, id) {
        guard(name);
        pendingIn(name).set(id, DELETED);
      },
      async deleteMany(name, ids) {
        guard(name);
        for (const id of ids) pendingIn(name).set(id, DELETED);
      },
      async snapshot() {
        guard(...TABLES);
        const snap = emptySnapshot() as Record<TableName, unknown[]>;
        for (const t of TABLES) snap[t] = await list(t);
        return snap as unknown as Snapshot;
      },
      async replaceAll(snapshot) {
        guard(...TABLES);
        const valid = validateSnapshot(snapshot);
        for (const t of TABLES) {
          o.cleared.add(t);
          o.rows.set(t, new Map((valid[t] as { id: string }[]).map((r) => [r.id, r])));
        }
      },
      // Nested: same overlay, committed with the outer transaction.
      transaction: (_tables, fn) => fn(tx),
      subscribe: (listener) => adapter.subscribe(listener),
      requestPersistence: () => adapter.requestPersistence(),
    };
    return tx;
  }

  function runTransaction<R>(tables: TableName[], fn: (tx: StorageAdapter) => Promise<R>): Promise<R> {
    return exclusive(async () => {
      const o: Overlay = { tables: new Set(tables), rows: new Map(), cleared: new Set(), open: true };
      let result: R;
      try {
        result = await withTimeLimit((async () => fn(txAdapter(o)))(), timeoutMs);
      } finally {
        o.open = false;
      }
      emit(await commit(o));
      return result;
    });
  }

  const adapter: StorageAdapter = {
    open(): Promise<void> {
      if (!opening) {
        opening = (async () => {
          await probeIndexedDB(`${dbName}__probe`);
          try {
            await db.open();
          } catch (cause) {
            throw new StorageUnavailableError(UNAVAILABLE, { cause });
          }
        })();
        opening.catch(() => {
          opening = null; // allow a retry after a failure
        });
      }
      return opening;
    },

    list: readList,

    get<T extends TableName>(name: T, id: string): Promise<Row<T> | undefined> {
      return table(name).get(id);
    },

    put: (name, row) => runTransaction([name], (tx) => tx.put(name, row)),
    putMany: (name, rows) => runTransaction([name], (tx) => tx.putMany(name, rows)),
    delete: (name, id) => runTransaction([name], (tx) => tx.delete(name, id)),
    deleteMany: (name, ids) => runTransaction([name], (tx) => tx.deleteMany(name, ids)),

    async snapshot(): Promise<Snapshot> {
      return db.transaction("r", TABLES.map((t) => db.table(t)), async () => {
        const snap = emptySnapshot() as Record<TableName, unknown[]>;
        for (const t of TABLES) snap[t] = await table(t).orderBy("id").toArray();
        return snap as unknown as Snapshot;
      });
    },

    replaceAll: (snapshot) => runTransaction([...TABLES], (tx) => tx.replaceAll(snapshot)),

    transaction: runTransaction,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async requestPersistence(): Promise<boolean> {
      try {
        const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
        if (!storage || typeof storage.persist !== "function") return false;
        return (await storage.persist()) === true;
      } catch {
        return false;
      }
    },
  };
  return adapter;
}
