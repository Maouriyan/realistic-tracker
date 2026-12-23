import type { ClaudeDb, DbCollection, DbDocRef, DbDocSnapshot, DbQuery, DbQuerySnapshot } from "@/data/claudeDb";

/**
 * An in-memory stand-in for a Claude artifact's `db` capability, following its type definitions:
 * documents at even-length paths, 256 KiB bodies, queries with where/orderBy/limit (at most
 * 1000), snapshots with metadata, and error objects with a `code`. Tests can make it answer from
 * cache, delay, fail with a code, hang, or cap the number of documents.
 */
export interface FakeDbStore {
  docs: Map<string, Record<string, unknown>>;
}

export interface FakeDbControls {
  /** The next N query answers are cache-only (fromCache: true), with whatever is stored. */
  cacheAnswers: number;
  /** Errors thrown by the next calls, in order: "unavailable", "quota_exceeded", ... */
  failNext: Array<{ op: "get" | "set" | "delete" | "query"; code: string }>;
  /** Milliseconds every call waits before it is answered. */
  delayMs: number;
  /** Queries never answer while true. */
  hangQueries: boolean;
  maxDocs: number;
  /** Every completed write, in order. */
  writes: Array<{ op: "set" | "delete"; path: string; body?: Record<string, unknown> }>;
  /** The most writes to one document that were in flight at the same moment. */
  maxConcurrentPerDoc: number;
  queries: number;
}

export const newStore = (): FakeDbStore => ({ docs: new Map() });

const MAX_BODY = 256 * 1024;
const utf8 = (s: string) => new TextEncoder().encode(s).length;
const err = (code: string, message = code) => Object.assign(new Error(message), { code });
const freeze = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function createFakeDb(store: FakeDbStore = newStore()): { db: ClaudeDb; store: FakeDbStore; controls: FakeDbControls } {
  const controls: FakeDbControls = {
    cacheAnswers: 0, failNext: [], delayMs: 0, hangQueries: false, maxDocs: 25_000, writes: [], maxConcurrentPerDoc: 0, queries: 0,
  };
  const inFlight = new Map<string, number>();
  const wait = () => (controls.delayMs ? new Promise((r) => setTimeout(r, controls.delayMs)) : Promise.resolve());
  const maybeFail = (op: FakeDbControls["failNext"][number]["op"]) => {
    const i = controls.failNext.findIndex((f) => f.op === op);
    if (i >= 0) {
      const [f] = controls.failNext.splice(i, 1);
      throw err(f.code);
    }
  };
  const meta = (fromCache = false) => ({ fromCache, hasPendingWrites: false });
  const snap = (path: string, fromCache = false): DbDocSnapshot => {
    const body = store.docs.get(path);
    const id = path.slice(path.lastIndexOf("/") + 1);
    const data = body ? Object.freeze(freeze(body)) : undefined;
    return { id, exists: !!body, data: () => data, metadata: meta(fromCache) };
  };
  const checkPath = (path: string, even: boolean) => {
    const segs = path.split("/");
    if (segs.some((s) => !/^[A-Za-z0-9_\-.~:@+]+$/.test(s) || s === "." || s === "..")) throw new TypeError(`bad path ${path}`);
    if ((segs.length % 2 === 0) !== even) throw new TypeError(`wrong parity for ${path}: ${segs.length} segments`);
  };

  const docRef = (path: string): DbDocRef => {
    checkPath(path, true);
    const track = async <T>(fn: () => T): Promise<T> => {
      const n = (inFlight.get(path) ?? 0) + 1;
      inFlight.set(path, n);
      controls.maxConcurrentPerDoc = Math.max(controls.maxConcurrentPerDoc, n);
      try {
        await wait();
        return fn();
      } finally {
        inFlight.set(path, (inFlight.get(path) ?? 1) - 1);
      }
    };
    return {
      id: path.slice(path.lastIndexOf("/") + 1),
      path,
      async get() {
        await wait();
        maybeFail("get");
        return snap(path);
      },
      set(data) {
        return track(() => {
          maybeFail("set");
          if (data === null || typeof data !== "object" || Array.isArray(data)) throw err("invalid_argument", "body must be an object");
          const text = JSON.stringify(data);
          if (utf8(text) > MAX_BODY) throw err("invalid_argument", "document over 256 KiB");
          if (!store.docs.has(path) && store.docs.size >= controls.maxDocs) throw err("quota_exceeded", "documents in this artifact's database");
          store.docs.set(path, JSON.parse(text) as Record<string, unknown>);
          controls.writes.push({ op: "set", path, body: JSON.parse(text) as Record<string, unknown> });
        });
      },
      delete() {
        return track(() => {
          maybeFail("delete");
          store.docs.delete(path);
          controls.writes.push({ op: "delete", path });
        });
      },
    };
  };

  type Filter = { field: string; op: string; value: unknown };
  const compare = (a: unknown, b: unknown) => (a === b ? 0 : (a as number | string) < (b as number | string) ? -1 : 1);
  const matches = (body: Record<string, unknown>, f: Filter) => {
    const v = body[f.field];
    if (v === undefined) return false;
    const c = compare(v, f.value);
    switch (f.op) {
      case "==": return c === 0;
      case "!=": return c !== 0;
      case "<": return c < 0;
      case "<=": return c <= 0;
      case ">": return c > 0;
      case ">=": return c >= 0;
      default: throw err("invalid_argument", `operator ${f.op}`);
    }
  };

  const query = (coll: string, filters: Filter[], order: { field: string; dir: "asc" | "desc" } | null, max: number | null): DbQuery => ({
    where: (field, op, value) => {
      if (filters.length >= 10) throw err("invalid_argument", "too many filters");
      return query(coll, [...filters, { field, op, value }], order, max);
    },
    orderBy: (field, dir = "asc") => query(coll, filters, { field, dir }, max),
    limit: (n) => {
      if (n < 1 || n > 1000) throw err("invalid_argument", "limit must be 1-1000");
      return query(coll, filters, order, n);
    },
    async get(): Promise<DbQuerySnapshot> {
      controls.queries++;
      if (controls.hangQueries) return new Promise<never>(() => {});
      await wait();
      maybeFail("query");
      const fromCache = controls.cacheAnswers > 0;
      if (fromCache) controls.cacheAnswers--;
      const prefix = `${coll}/`;
      let paths = [...store.docs.keys()].filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"));
      paths = paths.filter((p) => filters.every((f) => matches(store.docs.get(p)!, f)));
      paths.sort((a, b) => {
        if (!order) return compare(a, b);
        const c = compare(store.docs.get(a)![order.field], store.docs.get(b)![order.field]);
        return order.dir === "asc" ? c : -c;
      });
      if (fromCache) paths = paths.slice(0, Math.floor(paths.length / 2)); // a stale, partial copy
      if (max !== null) paths = paths.slice(0, max);
      const docs = paths.map((p) => snap(p, fromCache));
      return { docs, size: docs.length, empty: docs.length === 0, metadata: meta(fromCache) };
    },
  });

  const collection = (path: string): DbCollection => {
    checkPath(path, false);
    return { ...query(path, [], null, null), path, doc: (id: string) => docRef(`${path}/${id}`) };
  };

  return { db: { doc: docRef, collection }, store, controls };
}
