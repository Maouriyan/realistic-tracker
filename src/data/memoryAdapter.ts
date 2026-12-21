import {
  applyFilter,
  DEFAULT_TRANSACTION_TIMEOUT_MS,
  validateRow,
  validateSnapshot,
  withTimeLimit,
  type AdapterOptions,
  type Filter,
  type StorageAdapter,
} from "./adapter";
import { TABLES, emptySnapshot, type Row, type Snapshot, type TableName } from "./schema";

type Data = Record<TableName, Map<string, unknown>>;

const emptyData = (): Data => Object.fromEntries(TABLES.map((t) => [t, new Map()])) as Data;
const cloneData = (d: Data): Data =>
  Object.fromEntries(TABLES.map((t) => [t, new Map(structuredClone([...d[t]]))])) as Data;

interface Root {
  data: Data;
  listeners: Set<(changed: TableName[]) => void>;
  /** Serialises top-level writes so a clone-and-swap transaction never loses a concurrent write. */
  queue: Promise<unknown>;
  timeoutMs: number;
}

interface Tx {
  data: Data;
  changed: Set<TableName>;
  tables: Set<TableName>;
  /** False once the transaction has finished (committed, failed or timed out). */
  open: boolean;
}

/**
 * As in the Dexie adapter, a write through the outer adapter inside a transaction callback queues
 * behind that transaction; if the callback awaits it, the transaction times out with a
 * TransactionTimeoutError (its own writes discarded) and the queued write then runs on its own.
 */
function build(root: Root, tx: Tx | null): StorageAdapter {
  const data = () => (tx ? tx.data : root.data);
  /** Like Dexie, a transaction may only touch the tables it declared (reads and writes). */
  const guard = (...tables: TableName[]) => {
    if (!tx) return;
    if (!tx.open) throw new Error("This transaction has already finished");
    for (const t of tables) {
      if (!tx.tables.has(t)) throw new Error(`Table ${t} is not part of this transaction`);
    }
  };

  const emit = (tables: TableName[]) => {
    const changed = [...new Set(tables)];
    if (changed.length === 0) return;
    for (const l of [...root.listeners]) {
      try {
        l(changed);
      } catch {
        /* a failing subscriber must not break writes */
      }
    }
  };
  const touch = (tables: TableName[]) => {
    if (tx) tables.forEach((t) => tx.changed.add(t));
    else emit(tables);
  };
  /** Run a mutation; at top level it is queued behind any running transaction. */
  const write = <R>(fn: () => R | Promise<R>): Promise<R> => {
    if (tx) return Promise.resolve().then(fn);
    const run = root.queue.then(fn, fn);
    root.queue = run.catch(() => undefined);
    return run;
  };

  const adapter: StorageAdapter = {
    async open() {},
    async list<T extends TableName>(table: T, filter?: Filter<T>) {
      guard(table);
      const rows = structuredClone([...data()[table].values()]) as Row<T>[];
      return applyFilter(rows, filter);
    },
    async get<T extends TableName>(table: T, id: string) {
      guard(table);
      const v = data()[table].get(id);
      return v === undefined ? undefined : (structuredClone(v) as Row<T>);
    },
    put(table, row) {
      return write(() => {
        guard(table);
        const v = validateRow(table, row);
        data()[table].set(v.id, v);
        touch([table]);
      });
    },
    putMany(table, rows) {
      return write(() => {
        guard(table);
        const parsed = rows.map((r) => validateRow(table, r));
        for (const v of parsed) data()[table].set(v.id, v);
        if (parsed.length) touch([table]);
      });
    },
    delete(table, id) {
      return write(() => {
        guard(table);
        data()[table].delete(id);
        touch([table]);
      });
    },
    deleteMany(table, ids) {
      return write(() => {
        guard(table);
        for (const id of ids) data()[table].delete(id);
        if (ids.length) touch([table]);
      });
    },
    async snapshot() {
      guard(...TABLES);
      const snap = emptySnapshot() as Record<TableName, unknown[]>;
      for (const t of TABLES) snap[t] = await adapter.list(t);
      return snap as unknown as Snapshot;
    },
    replaceAll(snapshot) {
      return write(() => {
        guard(...TABLES);
        const valid = validateSnapshot(snapshot);
        const next = emptyData();
        for (const t of TABLES) for (const r of valid[t]) next[t].set(r.id, r);
        if (tx) tx.data = next;
        else root.data = next;
        touch([...TABLES]);
      });
    },
    transaction<R>(tables: TableName[], fn: (t: StorageAdapter) => Promise<R>): Promise<R> {
      if (tx) return fn(adapter);
      return write(async () => {
        const inner: Tx = { data: cloneData(root.data), changed: new Set(), tables: new Set(tables), open: true };
        let result: R;
        try {
          result = await withTimeLimit((async () => fn(build(root, inner)))(), root.timeoutMs);
        } finally {
          inner.open = false;
        }
        root.data = inner.data;
        emit([...inner.changed]);
        return result;
      });
    },
    subscribe(listener) {
      root.listeners.add(listener);
      return () => void root.listeners.delete(listener);
    },
    async requestPersistence() {
      return false;
    },
  };
  return adapter;
}

export function createMemoryAdapter(initial?: Snapshot, options: AdapterOptions = {}): StorageAdapter {
  const root: Root = {
    data: emptyData(),
    listeners: new Set(),
    queue: Promise.resolve(),
    timeoutMs: options.transactionTimeoutMs ?? DEFAULT_TRANSACTION_TIMEOUT_MS,
  };
  if (initial) {
    const valid = validateSnapshot(initial);
    for (const t of TABLES) for (const r of valid[t]) root.data[t].set(r.id, r);
  }
  return build(root, null);
}
