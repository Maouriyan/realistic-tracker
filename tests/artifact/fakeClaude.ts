/**
 * A stand-in for Claude's artifact runtime, injected before the page loads: window.claude.use()
 * gives db (kept in sessionStorage, so it outlives a reload), user and downloads (which records
 * the saved files). `signedOut` makes every capability resolve null, as for a signed-out visitor.
 */
export function installFakeClaude(opts: { signedOut?: boolean; visitor?: boolean }) {
  const KEY = "__fakeClaudeDb";
  const load = (): Map<string, Record<string, unknown>> => new Map(Object.entries(JSON.parse(sessionStorage.getItem(KEY) || "{}")));
  const save = (m: Map<string, Record<string, unknown>>) => sessionStorage.setItem(KEY, JSON.stringify(Object.fromEntries(m)));
  const meta = { fromCache: false, hasPendingWrites: false };
  const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const snap = (path: string, body: Record<string, unknown> | undefined) => ({
    id: path.slice(path.lastIndexOf("/") + 1), exists: !!body, data: () => (body ? copy(body) : undefined), metadata: meta,
  });
  const cmp = (a: unknown, b: unknown) => (a === b ? 0 : (a as string) < (b as string) ? -1 : 1);
  const OPS: Record<string, (c: number) => boolean> = {
    "==": (c) => c === 0, "!=": (c) => c !== 0, ">": (c) => c > 0, ">=": (c) => c >= 0, "<": (c) => c < 0, "<=": (c) => c <= 0,
  };
  type Q = { where(f: string, op: string, v: unknown): Q; orderBy(f: string, d?: string): Q; limit(n: number): Q; get(): Promise<unknown> };
  const query = (coll: string, filters: Array<[string, string, unknown]>, order: [string, string] | null, max: number | null): Q => ({
    where: (f, op, v) => query(coll, [...filters, [f, op, v]], order, max),
    orderBy: (f, d = "asc") => query(coll, filters, [f, d], max),
    limit: (n) => query(coll, filters, order, n),
    async get() {
      const m = load();
      let paths = [...m.keys()].filter((p) => p.startsWith(`${coll}/`) && !p.slice(coll.length + 1).includes("/"));
      paths = paths.filter((p) => filters.every(([f, op, v]) => m.get(p)![f] !== undefined && OPS[op](cmp(m.get(p)![f], v))));
      paths.sort((a, b) => (order ? (order[1] === "asc" ? 1 : -1) * cmp(m.get(a)![order[0]], m.get(b)![order[0]]) : cmp(a, b)));
      if (max) paths = paths.slice(0, max);
      const docs = paths.map((p) => snap(p, m.get(p)));
      return { docs, size: docs.length, empty: docs.length === 0, metadata: meta };
    },
  });
  const doc = (path: string) => ({
    id: path.slice(path.lastIndexOf("/") + 1),
    path,
    get: async () => snap(path, load().get(path)),
    async set(d: Record<string, unknown>) {
      const m = load();
      m.set(path, copy(d));
      save(m);
    },
    async delete() {
      const m = load();
      m.delete(path);
      save(m);
    },
  });
  const db = { doc, collection: (path: string) => ({ ...query(path, [], null, null), path, doc: (id: string) => doc(`${path}/${id}`) }) };
  const user = {
    id: async () => "u_fake_viewer",
    isOwner: async () => !opts.visitor,
    can: async () => (opts.visitor ? null : true),
  };
  const saved: Array<{ filename: string; size: number; head: string }> = [];
  const downloads = {
    async save({ filename, data }: { filename: string; data: Blob }) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      saved.push({ filename, size: bytes.length, head: String.fromCharCode(...bytes.slice(0, 2)) });
      return { status: "saved" };
    },
  };
  const caps: Record<string, unknown> = { db, user, downloads };
  Object.assign(window, {
    __saved: saved,
    claude: { use: async (name: string) => (opts.signedOut ? null : (caps[name] ?? null)) },
  });
}
