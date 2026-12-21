import Dexie, { type Table } from "dexie";
import {
  applyFilter,
  StorageUnavailableError,
  validateRow,
  validateSnapshot,
  type Filter,
  type StorageAdapter,
} from "./adapter";
import { TABLES, emptySnapshot, type Row, type Snapshot, type TableName } from "./schema";

/** Secondary indexes per table; every table's primary key is `id`. */
const INDEXES: Partial<Record<TableName, string[]>> = {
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

const stores = () =>
  Object.fromEntries(TABLES.map((t) => [t, ["id", ...(INDEXES[t] ?? [])].join(",")]));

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

interface Hub {
  listeners: Set<(changed: TableName[]) => void>;
}

class DexieAdapter implements StorageAdapter {
  private opening: Promise<void> | null = null;

  constructor(
    private readonly db: Dexie,
    private readonly dbName: string,
    private readonly hub: Hub,
    private readonly pending: Set<TableName> | null = null,
  ) {}

  private table<T extends TableName>(t: T): Table<Row<T>, string> {
    return this.db.table(t) as Table<Row<T>, string>;
  }

  private emit(tables: TableName[]) {
    const changed = [...new Set(tables)];
    if (changed.length === 0) return;
    for (const l of [...this.hub.listeners]) {
      try {
        l(changed);
      } catch {
        /* a failing subscriber must not break writes */
      }
    }
  }

  /** Inside a transaction, record; at top level, notify now (the write has committed). */
  private touched(tables: TableName[]) {
    if (this.pending) tables.forEach((t) => this.pending!.add(t));
    else this.emit(tables);
  }

  open(): Promise<void> {
    if (!this.opening) {
      this.opening = (async () => {
        await probeIndexedDB(`${this.dbName}__probe`);
        try {
          await this.db.open();
        } catch (cause) {
          throw new StorageUnavailableError(UNAVAILABLE, { cause });
        }
      })();
      this.opening.catch(() => {
        this.opening = null; // allow a retry after a failure
      });
    }
    return this.opening;
  }

  async list<T extends TableName>(table: T, filter?: Filter<T>): Promise<Row<T>[]> {
    const t = this.table(table);
    const range = filter?.range;
    let rows: Row<T>[];
    if (range && ((INDEXES[table] ?? []) as string[]).includes(range.field)) {
      rows = await t.where(range.field).between(range.from, range.to, true, true).toArray();
    } else {
      rows = await t.toArray();
    }
    return applyFilter(rows, filter);
  }

  get<T extends TableName>(table: T, id: string): Promise<Row<T> | undefined> {
    return this.table(table).get(id);
  }

  async put<T extends TableName>(table: T, row: Row<T>): Promise<void> {
    const v = validateRow(table, row);
    await this.table(table).put(v);
    this.touched([table]);
  }

  async putMany<T extends TableName>(table: T, rows: Row<T>[]): Promise<void> {
    const parsed = rows.map((r) => validateRow(table, r));
    if (parsed.length === 0) return;
    await this.table(table).bulkPut(parsed);
    this.touched([table]);
  }

  async delete(table: TableName, id: string): Promise<void> {
    await (this.db.table(table) as Table<unknown, string>).delete(id);
    this.touched([table]);
  }

  async deleteMany(table: TableName, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await (this.db.table(table) as Table<unknown, string>).bulkDelete(ids);
    this.touched([table]);
  }

  async snapshot(): Promise<Snapshot> {
    const tables = TABLES.map((t) => this.db.table(t));
    const run = async () => {
      const snap = emptySnapshot() as Record<TableName, unknown[]>;
      for (const t of TABLES) snap[t] = await this.table(t).orderBy("id").toArray();
      return snap as unknown as Snapshot;
    };
    return this.pending ? run() : this.db.transaction("r", tables, run);
  }

  async replaceAll(snapshot: Snapshot): Promise<void> {
    const valid = validateSnapshot(snapshot);
    const run = async () => {
      for (const t of TABLES) {
        await this.table(t).clear();
        await this.table(t).bulkPut(valid[t] as never[]);
      }
    };
    if (this.pending) await run();
    else await this.db.transaction("rw", TABLES.map((t) => this.db.table(t)), run);
    this.touched([...TABLES]);
  }

  transaction<R>(tables: TableName[], fn: (tx: StorageAdapter) => Promise<R>): Promise<R> {
    // Nested: run on the same tx, via a Dexie promise so the transaction zone survives.
    if (this.pending) return Dexie.Promise.resolve().then(() => fn(this)) as Promise<R>;
    return this.runTransaction(tables, fn);
  }

  private async runTransaction<R>(tables: TableName[], fn: (tx: StorageAdapter) => Promise<R>): Promise<R> {
    const pending = new Set<TableName>();
    const txAdapter = new DexieAdapter(this.db, this.dbName, this.hub, pending);
    const result = await this.db.transaction(
      "rw",
      [...new Set(tables)].map((t) => this.db.table(t)),
      () => fn(txAdapter),
    );
    this.emit([...pending]);
    return result;
  }

  subscribe(listener: (changed: TableName[]) => void): () => void {
    this.hub.listeners.add(listener);
    return () => void this.hub.listeners.delete(listener);
  }

  async requestPersistence(): Promise<boolean> {
    try {
      const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
      if (!storage || typeof storage.persist !== "function") return false;
      return (await storage.persist()) === true;
    } catch {
      return false;
    }
  }
}

export function createDexieAdapter(dbName = "realistic-tracker"): StorageAdapter {
  const db = new Dexie(dbName);
  db.version(1).stores(stores());
  return new DexieAdapter(db, dbName, { listeners: new Set() });
}
