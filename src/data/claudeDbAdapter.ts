import { validateRow, validateSnapshot, type AdapterOptions, type StorageAdapter } from "./adapter";
import { createMemoryAdapter } from "./memoryAdapter";
import { TABLES, emptySnapshot, type Row, type Snapshot, type TableName } from "./schema";
import { dbErrorCode, type ClaudeDb, type DbDocSnapshot, type DbQuery, type DbQuerySnapshot } from "./claudeDb";

/**
 * Storage for the Claude artifact build: the viewer's own private `db` subtree,
 * `data/users/<id>`, which nobody else (the artifact's owner included) can read.
 *
 * Everything is loaded into a memory adapter at open(), which then serves every read and gives
 * the usual transaction and subscribe semantics. Writes go to memory first and are saved behind
 * it: each changed document is written at most once per `debounceMs`, one write in flight per
 * document, at most `concurrency` writes at a time.
 *
 * Rows are packed into documents so the store's 25,000-document cap is never near: document
 * `${table}~${period}~${shard}` holds rows of one table whose date falls in one month (one day
 * for time slots, which are many and change often), or `all` for tables without a date. A shard
 * is filled up to `maxDocBytes` (the store's limit is 256 KiB a document) before the next is
 * opened. A row stays in the document it was first put in, unless it grows past the limit.
 *
 * `meta~gen~0` holds a generation number that a restore (replaceAll) bumps, so another device
 * reloads everything instead of patching in documents one by one.
 */

export class DbUnreachableError extends Error {
  constructor(message = "Claude didn't answer in time, so your saved data couldn't be loaded.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DbUnreachableError";
  }
}

export type SyncState = "saved" | "saving" | "retrying" | "error";
export interface SyncStatus {
  state: SyncState;
  /** Documents waiting to be saved or being saved. */
  pending: number;
  /** Why saving failed, in plain words; null unless state is "error". */
  error: string | null;
}

export interface ClaudeDbAdapter extends StorageAdapter {
  status(): SyncStatus;
  onStatus(listener: (status: SyncStatus) => void): () => void;
  /** Documents read so far while open() runs. */
  onLoadProgress(listener: (docs: number) => void): () => void;
  /** Saves every pending change now. Resolves when nothing is left (or what is left failed). */
  flush(): Promise<void>;
  /** Picks up changes saved since the last look (another device, another tab). */
  syncRemote(): Promise<void>;
  /** Stops timers and page listeners. */
  dispose(): void;
}

export interface ClaudeDbOptions extends AdapterOptions {
  deviceId?: string;
  /** A changed document is written at most this often. */
  debounceMs?: number;
  /** open() gives up after this long without a definitive answer from the store. */
  loadTimeoutMs?: number;
  /** How often to look for changes from other devices (and retry failed writes). */
  pollMs?: number;
  maxDocBytes?: number;
  concurrency?: number;
  pageSize?: number;
  /** Listen to visibilitychange / pagehide and poll every pollMs. Default: true in a browser. */
  watchPage?: boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export const META_DOC_ID = "meta~gen~0";
const SEP = "~";
const MAX_RETRIES = 6;
/** Changes from other devices are looked for this far before the newest stamp seen, for clock skew. */
const CLOCK_SLACK_MS = 5 * 60_000;
const DAY_PERIOD_TABLES = new Set<TableName>(["timeSlots"]);
const TABLE_SET = new Set<string>(TABLES);
const isTable = (t: string): t is TableName => TABLE_SET.has(t);

type Op =
  | { kind: "put"; table: TableName; rows: Array<{ id: string }> }
  | { kind: "del"; table: TableName; ids: string[] }
  | { kind: "replace"; snapshot: Snapshot };

interface Doc {
  rows: Map<string, unknown>;
  bytes: number;
  /** `${t}|${dev}|${n}` of the version this copy matches, so a poll can skip what is already here. */
  ver: string | null;
}

/** Bytes of a string as UTF-8, which is how the store measures a document. */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

const entrySize = (id: string, row: unknown) => utf8Length(JSON.stringify(id)) + utf8Length(JSON.stringify(row)) + 2;

/** The document period of a row: its month (its day for time slots), or "all". */
export function periodOf(table: TableName, row: Record<string, unknown>): string {
  for (const field of ["date", "weekStart", "at"]) {
    const v = row[field];
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return DAY_PERIOD_TABLES.has(table) ? v.slice(0, 10) : v.slice(0, 7);
  }
  return "all";
}

const errorText = (code: string | null): string => {
  switch (code) {
    case "quota_exceeded":
      return "Your Claude storage for this tracker is full.";
    case "revoked":
    case "not_granted":
    case "capability_disabled":
    case "capability_removed":
      return "This page lost its connection to your saved data.";
    case "invalid_argument":
    case "transform_error":
      return "A change was too large to save.";
    default:
      return "Claude couldn't save your latest changes.";
  }
};

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function createClaudeDbAdapter(db: ClaudeDb, uid: string, options: ClaudeDbOptions = {}): ClaudeDbAdapter {
  const o = {
    deviceId: options.deviceId ?? randomId(),
    debounceMs: options.debounceMs ?? 300,
    loadTimeoutMs: options.loadTimeoutMs ?? 10_000,
    pollMs: options.pollMs ?? 60_000,
    maxDocBytes: options.maxDocBytes ?? 200 * 1024,
    concurrency: options.concurrency ?? 4,
    pageSize: options.pageSize ?? 500,
    watchPage: options.watchPage ?? typeof document !== "undefined",
    now: options.now ?? (() => Date.now()),
    sleep: options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
    random: options.random ?? Math.random,
  };
  const coll = db.collection(`data/users/${uid}`);
  const inner = createMemoryAdapter(undefined, { transactionTimeoutMs: options.transactionTimeoutMs });

  const docs = new Map<string, Doc>();
  /** `${table}~${id}` → the document that holds the row. */
  const index = new Map<string, string>();
  const sizes = new Map<string, number>();
  /** Documents to write (or to delete, when they are no longer in `docs`). */
  const dirty = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inflight = new Map<string, Promise<void>>();
  /** Documents whose last write failed for good, with the error code. Retried on the next poll. */
  const failed = new Map<string, string | null>();
  let retrying = 0;
  let gen = 0;
  let metaVer: string | null = null;
  let loaded = false;
  let opening: Promise<void> | null = null;
  let lastSeen = 0;
  let syncing = false;
  let reloading: Promise<void> | null = null;

  const statusListeners = new Set<(s: SyncStatus) => void>();
  const progressListeners = new Set<(n: number) => void>();
  let current: SyncStatus = { state: "saved", pending: 0, error: null };

  const emitStatus = () => {
    const pending = new Set([...dirty, ...inflight.keys()]).size;
    const error = failed.size ? errorText([...failed.values()][0]) : null;
    const state: SyncState = error ? "error" : retrying > 0 ? "retrying" : pending ? "saving" : "saved";
    if (state === current.state && pending === current.pending && error === current.error) return;
    current = { state, pending, error };
    for (const l of [...statusListeners]) l(current);
  };

  const rk = (table: string, id: string) => `${table}${SEP}${id}`;
  /** A document version: when, by which device, and that device's write count (two writes can share a millisecond). */
  const verOf = (body: Record<string, unknown>) => `${String(body.t)}|${String(body.dev)}|${String(body.n)}`;
  let writeSeq = 0;

  // ---- writing --------------------------------------------------------------------------

  let active = 0;
  const waiting: Array<() => void> = [];
  async function slot<T>(fn: () => Promise<T>): Promise<T> {
    while (active >= o.concurrency) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  async function withRetry(fn: () => Promise<void>): Promise<void> {
    let n = 0;
    try {
      for (;;) {
        try {
          await fn();
          return;
        } catch (err) {
          const code = dbErrorCode(err);
          if ((code !== "unavailable" && code !== "resource_exhausted") || n >= MAX_RETRIES) throw err;
          if (n === 0) {
            retrying++;
            emitStatus();
          }
          const wait = code === "unavailable" && n === 0 ? 200 + o.random() * 500 : Math.min(30_000, 1000 * 2 ** n) * (0.5 + o.random());
          n++;
          await o.sleep(wait);
        }
      }
    } finally {
      if (n > 0) {
        retrying--;
        emitStatus();
      }
    }
  }

  const bodyOf = (id: string, t: number, n: number): Record<string, unknown> | null => {
    if (id === META_DOC_ID) return { k: id, t, dev: o.deviceId, n, gen };
    const d = docs.get(id);
    return d ? { k: id, t, dev: o.deviceId, n, rows: Object.fromEntries(d.rows) } : null;
  };

  function schedule(id: string) {
    if (timers.has(id)) return;
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void flushDoc(id);
      }, o.debounceMs),
    );
  }

  function markDirty(id: string) {
    dirty.add(id);
    schedule(id);
    emitStatus();
  }

  function flushDoc(id: string): Promise<void> {
    const running = inflight.get(id);
    // After it, another caller may already have started the next write: wait for that one too.
    if (running) return running.then(() => flushDoc(id));
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    if (!dirty.has(id)) return Promise.resolve();
    const p = slot(async () => {
      // The body is taken when the write starts, so it holds every change made while it waited.
      dirty.delete(id);
      const t = o.now();
      const n = ++writeSeq;
      const body = bodyOf(id, t, n);
      const ref = coll.doc(id);
      await withRetry(() => (body ? ref.set(body) : ref.delete()));
      const ver = `${t}|${o.deviceId}|${n}`;
      if (id === META_DOC_ID) metaVer = ver;
      const d = docs.get(id);
      if (d) d.ver = ver;
      lastSeen = Math.max(lastSeen, t);
      failed.delete(id);
    })
      .catch((err: unknown) => {
        console.error(`Couldn't save ${id}`, err);
        failed.set(id, dbErrorCode(err));
      })
      .finally(() => {
        inflight.delete(id);
        if (dirty.has(id)) schedule(id);
        emitStatus();
      });
    inflight.set(id, p);
    emitStatus();
    return p;
  }

  async function flushAll(): Promise<void> {
    for (const id of failed.keys()) dirty.add(id);
    for (let round = 0; round < 20; round++) {
      const ids = [...new Set([...dirty, ...inflight.keys()])];
      if (ids.length === 0) return;
      await Promise.all(ids.map(flushDoc));
      if ([...dirty].every((id) => failed.has(id))) return;
    }
  }

  // ---- placing rows in documents -------------------------------------------------------

  function chooseDoc(table: TableName, period: string, size: number, avoid?: string): string {
    for (let shard = 0; ; shard++) {
      const id = [table, period, shard].join(SEP);
      if (id === avoid) continue;
      const d = docs.get(id);
      if (!d) {
        docs.set(id, { rows: new Map(), bytes: 0, ver: null });
        return id;
      }
      if (d.bytes + size <= o.maxDocBytes) return id;
    }
  }

  function removeRow(key: string, docId: string, id: string) {
    const d = docs.get(docId);
    if (d && d.rows.delete(id)) d.bytes -= sizes.get(key) ?? 0;
    sizes.delete(key);
    index.delete(key);
    markDirty(docId);
  }

  function place(table: TableName, id: string, value: { id: string } | undefined) {
    const key = rk(table, id);
    const cur = index.get(key);
    if (value === undefined) {
      if (cur) removeRow(key, cur, id);
      return;
    }
    const size = entrySize(id, value);
    let docId = cur;
    if (docId) {
      const d = docs.get(docId)!;
      // Grown past the limit next to its neighbours: move it to a shard with room.
      if (d.rows.size > 1 && d.bytes - (sizes.get(key) ?? 0) + size > o.maxDocBytes) {
        removeRow(key, docId, id);
        docId = chooseDoc(table, periodOf(table, value), size, docId);
      }
    } else {
      docId = chooseDoc(table, periodOf(table, value as Record<string, unknown>), size);
    }
    const d = docs.get(docId)!;
    d.bytes += size - (d.rows.has(id) ? (sizes.get(key) ?? 0) : 0);
    d.rows.set(id, value);
    sizes.set(key, size);
    index.set(key, docId);
    markDirty(docId);
  }

  function resetTo(snapshot: Snapshot) {
    for (const id of docs.keys()) dirty.add(id);
    docs.clear();
    index.clear();
    sizes.clear();
    for (const t of TABLES) for (const r of snapshot[t]) place(t, r.id, r);
    gen++;
    dirty.add(META_DOC_ID);
    for (const id of dirty) schedule(id);
    emitStatus();
  }

  function apply(op: Op) {
    if (op.kind === "put") for (const r of op.rows) place(op.table, r.id, r);
    else if (op.kind === "del") for (const id of op.ids) place(op.table, id, undefined);
    else resetTo(op.snapshot);
  }

  // ---- loading ---------------------------------------------------------------------------

  async function definitive(query: DbQuery): Promise<DbQuerySnapshot> {
    const deadline = o.now() + o.loadTimeoutMs;
    let lastError: unknown;
    for (;;) {
      const remaining = deadline - o.now();
      if (remaining <= 0) throw new DbUnreachableError(undefined, { cause: lastError });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<null>((r) => {
        timer = setTimeout(() => r(null), remaining);
      });
      try {
        const snap = await Promise.race([query.get(), limit]);
        if (snap === null) throw new DbUnreachableError();
        if (!snap.metadata.fromCache) return snap;
      } catch (err) {
        if (err instanceof DbUnreachableError) throw err;
        const code = dbErrorCode(err);
        if (code !== "unavailable" && code !== "resource_exhausted") {
          throw new DbUnreachableError("This page can't open your saved data in Claude.", { cause: err });
        }
        lastError = err;
      } finally {
        clearTimeout(timer);
      }
      await o.sleep(Math.min(500, Math.max(0, deadline - o.now())));
    }
  }

  async function readAll(): Promise<DbDocSnapshot[]> {
    const out: DbDocSnapshot[] = [];
    let last = "";
    for (;;) {
      const snap = await definitive(coll.where("k", ">", last).orderBy("k").limit(o.pageSize));
      const page = snap.docs.filter((d) => d.exists);
      out.push(...page);
      for (const l of [...progressListeners]) l(out.length);
      if (snap.docs.length < o.pageSize) return out;
      last = String(snap.docs[snap.docs.length - 1].data()?.k ?? snap.docs[snap.docs.length - 1].id);
    }
  }

  /** Rebuilds the document maps from what the store holds and returns the rows to load. */
  function build(snaps: DbDocSnapshot[]): Snapshot {
    docs.clear();
    index.clear();
    sizes.clear();
    gen = 0;
    metaVer = null;
    const snapshot = emptySnapshot() as Record<TableName, unknown[]>;
    const bodies = snaps
      .map((s) => ({ id: s.id, body: s.data() ?? {} }))
      .sort((a, b) => (Number(a.body.t) || 0) - (Number(b.body.t) || 0));
    const losers = new Set<string>();
    for (const { id, body } of bodies) {
      lastSeen = Math.max(lastSeen, Number(body.t) || 0);
      if (id === META_DOC_ID) {
        gen = Number(body.gen) || 0;
        metaVer = verOf(body);
        continue;
      }
      const rows = body.rows && typeof body.rows === "object" ? (body.rows as Record<string, unknown>) : {};
      const d: Doc = { rows: new Map(Object.entries(rows)), bytes: 0, ver: verOf(body) };
      docs.set(id, d);
      const table = id.split(SEP)[0];
      for (const [rid, raw] of d.rows) {
        const size = entrySize(rid, raw);
        d.bytes += size;
        if (!isTable(table)) continue; // a table from a newer version: kept as it is
        const key = rk(table, rid);
        const prev = index.get(key);
        if (prev) {
          // The same row in two documents (two devices created it at once): the newer one wins.
          const pd = docs.get(prev)!;
          pd.rows.delete(rid);
          pd.bytes -= sizes.get(key) ?? 0;
          losers.add(prev);
        }
        index.set(key, id);
        sizes.set(key, size);
      }
    }
    for (const [key, docId] of index) {
      const table = key.slice(0, key.indexOf(SEP)) as TableName;
      const rid = key.slice(key.indexOf(SEP) + 1);
      try {
        snapshot[table].push(validateRow(table, docs.get(docId)!.rows.get(rid)));
      } catch (err) {
        // Kept in its document untouched, so a later version that understands it still has it.
        console.warn(`Skipped an unreadable ${table} row`, err);
      }
    }
    for (const id of losers) dirty.add(id);
    return snapshot as unknown as Snapshot;
  }

  async function load() {
    const snaps = await readAll();
    const snapshot = build(snaps);
    await inner.replaceAll(snapshot);
    loaded = true;
    for (const id of dirty) schedule(id);
    emitStatus();
  }

  // ---- other devices ---------------------------------------------------------------------

  async function reloadAll() {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    dirty.clear();
    failed.clear();
    await Promise.allSettled([...inflight.values()]);
    loaded = false;
    try {
      await load();
    } finally {
      loaded = true;
    }
  }

  async function applyRemote(id: string, body: Record<string, unknown>) {
    const table = id.split(SEP)[0];
    const rows = body.rows && typeof body.rows === "object" ? (body.rows as Record<string, unknown>) : {};
    const next: Doc = { rows: new Map(Object.entries(rows)), bytes: 0, ver: verOf(body) };
    const old = docs.get(id);
    docs.set(id, next);
    for (const [rid, raw] of next.rows) next.bytes += entrySize(rid, raw);
    if (!isTable(table)) return;
    const dels: string[] = [];
    const puts: Row<TableName>[] = [];
    for (const rid of old?.rows.keys() ?? []) {
      const key = rk(table, rid);
      if (!next.rows.has(rid) && index.get(key) === id) {
        index.delete(key);
        sizes.delete(key);
        dels.push(rid);
      }
    }
    for (const [rid, raw] of next.rows) {
      const key = rk(table, rid);
      const prev = index.get(key);
      if (prev && prev !== id) {
        const pd = docs.get(prev);
        if (pd?.rows.delete(rid)) {
          pd.bytes -= sizes.get(key) ?? 0;
          markDirty(prev);
        }
      }
      index.set(key, id);
      sizes.set(key, entrySize(rid, raw));
      try {
        puts.push(validateRow(table, raw));
      } catch {
        /* unreadable: kept in the document, not shown */
      }
    }
    if (dels.length) await inner.deleteMany(table, dels);
    if (puts.length) await inner.putMany(table, puts);
  }

  async function syncRemote(): Promise<void> {
    if (!loaded || syncing || reloading) return;
    syncing = true;
    try {
      for (const id of failed.keys()) markDirty(id);
      let snap: DbQuerySnapshot;
      try {
        snap = await coll.where("t", ">", lastSeen - CLOCK_SLACK_MS).limit(1000).get();
      } catch {
        return;
      }
      if (snap.metadata.fromCache) return;
      const changed = snap.docs.filter((d) => d.exists);
      const meta = changed.find((d) => d.id === META_DOC_ID)?.data();
      const metaBusy = dirty.has(META_DOC_ID) || inflight.has(META_DOC_ID);
      if (snap.docs.length >= 1000 || (meta && !metaBusy && verOf(meta) !== metaVer && (Number(meta.gen) || 0) !== gen)) {
        reloading = reloadAll().finally(() => (reloading = null));
        await reloading;
        return;
      }
      for (const s of changed) {
        const body = s.data();
        if (!body) continue;
        lastSeen = Math.max(lastSeen, Number(body.t) || 0);
        if (s.id === META_DOC_ID) continue;
        if (dirty.has(s.id) || inflight.has(s.id)) continue; // ours is newer and about to be saved
        if (docs.get(s.id)?.ver === verOf(body)) continue;
        await applyRemote(s.id, body);
      }
    } finally {
      syncing = false;
    }
  }

  // ---- page lifecycle --------------------------------------------------------------------

  let poll: ReturnType<typeof setInterval> | null = null;
  const onVisibility = () => {
    if (document.visibilityState === "visible") void syncRemote();
    else void flushAll();
  };
  const onPageHide = () => void flushAll();
  function watch() {
    if (!o.watchPage || poll) return;
    poll = setInterval(() => void syncRemote(), o.pollMs);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
  }

  // ---- the adapter -----------------------------------------------------------------------

  const notLoaded = () => new Error("Your saved data hasn't finished loading yet, so nothing was changed.");
  /**
   * Null when writes may go ahead now. Called before the first await of each write, so the write
   * reaches the memory adapter in call order (its queue orders top-level writes and transactions).
   */
  const gate = (): Promise<void> | null => {
    if (reloading) return reloading.then(() => {
      if (!loaded) throw notLoaded();
    });
    if (!loaded) throw notLoaded();
    return null;
  };

  function recorder(tx: StorageAdapter, ops: Op[]): StorageAdapter {
    return {
      ...tx,
      async put(table, row) {
        await tx.put(table, row);
        ops.push({ kind: "put", table, rows: [validateRow(table, row)] });
      },
      async putMany(table, rows) {
        await tx.putMany(table, rows);
        ops.push({ kind: "put", table, rows: rows.map((r) => validateRow(table, r)) });
      },
      async delete(table, id) {
        await tx.delete(table, id);
        ops.push({ kind: "del", table, ids: [id] });
      },
      async deleteMany(table, ids) {
        await tx.deleteMany(table, ids);
        ops.push({ kind: "del", table, ids: [...ids] });
      },
      async replaceAll(snapshot) {
        await tx.replaceAll(snapshot);
        ops.push({ kind: "replace", snapshot: validateSnapshot(snapshot) });
      },
      transaction: (tables, fn) => tx.transaction(tables, (inner2) => fn(recorder(inner2, ops))),
    };
  }

  const adapter: ClaudeDbAdapter = {
    open() {
      if (loaded) return Promise.resolve();
      opening ??= load()
        .then(watch)
        .catch((err: unknown) => {
          opening = null;
          throw err;
        });
      return opening;
    },
    list: (table, filter) => inner.list(table, filter),
    get: (table, id) => inner.get(table, id),
    async put(table, row) {
      const g = gate();
      if (g) await g;
      await inner.put(table, row);
      apply({ kind: "put", table, rows: [validateRow(table, row)] });
    },
    async putMany(table, rows) {
      const g = gate();
      if (g) await g;
      await inner.putMany(table, rows);
      apply({ kind: "put", table, rows: rows.map((r) => validateRow(table, r)) });
    },
    async delete(table, id) {
      const g = gate();
      if (g) await g;
      await inner.delete(table, id);
      apply({ kind: "del", table, ids: [id] });
    },
    async deleteMany(table, ids) {
      const g = gate();
      if (g) await g;
      await inner.deleteMany(table, ids);
      apply({ kind: "del", table, ids: [...ids] });
    },
    snapshot: () => inner.snapshot(),
    async replaceAll(snapshot) {
      const g = gate();
      if (g) await g;
      await inner.replaceAll(snapshot);
      // Writes already on their way must land first, or one could overwrite the restored data.
      await Promise.allSettled([...inflight.values()]);
      apply({ kind: "replace", snapshot: validateSnapshot(snapshot) });
      await flushAll();
    },
    async transaction(tables, fn) {
      const g = gate();
      if (g) await g;
      const ops: Op[] = [];
      const result = await inner.transaction(tables, (tx) => fn(recorder(tx, ops)));
      const replaced = ops.some((op) => op.kind === "replace");
      if (replaced) await Promise.allSettled([...inflight.values()]);
      ops.forEach(apply);
      if (replaced) await flushAll();
      return result;
    },
    subscribe: (listener) => inner.subscribe(listener),
    async requestPersistence() {
      return true;
    },
    status: () => current,
    onStatus(listener) {
      statusListeners.add(listener);
      return () => void statusListeners.delete(listener);
    },
    onLoadProgress(listener) {
      progressListeners.add(listener);
      return () => void progressListeners.delete(listener);
    },
    flush: flushAll,
    syncRemote,
    dispose() {
      if (poll) clearInterval(poll);
      poll = null;
      if (o.watchPage) {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pagehide", onPageHide);
      }
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
  return adapter;
}
