import { describe, it, expect, vi } from "vitest";
import { createClaudeDbAdapter, DbUnreachableError, META_DOC_ID, periodOf, utf8Length, type ClaudeDbOptions } from "@/data/claudeDbAdapter";
import { emptySnapshot, type Row } from "@/data/schema";
import { createFakeDb, newStore, type FakeDbStore } from "./fakeClaudeDb";
import { runAdapterContract } from "./adapterContract";

const TS = "2026-01-01T00:00:00.000Z";
const UID = "u_test";
const COLL = `data/users/${UID}`;
const mood = (date: string, score = 3): Row<"moods"> => ({ id: `mood:${date}`, date, score, createdAt: TS, updatedAt: TS });
const journal = (date: string, text: string): Row<"journal"> => ({ id: `journal:${date}`, date, text, createdAt: TS, updatedAt: TS });
const category = (id: string, label = id): Row<"categories"> => ({
  id, label, color: "#cbd5e1", countsAsSleep: false, sortOrder: 0, archived: false, createdAt: TS, updatedAt: TS,
});

const instant = () => Promise.resolve();
const base: ClaudeDbOptions = { debounceMs: 0, watchPage: false, sleep: instant, loadTimeoutMs: 500 };

function setup(store: FakeDbStore = newStore(), options: ClaudeDbOptions = {}) {
  const fake = createFakeDb(store);
  const adapter = createClaudeDbAdapter(fake.db, UID, { ...base, ...options });
  return { ...fake, adapter };
}
const docIds = (store: FakeDbStore) => [...store.docs.keys()].map((p) => p.slice(COLL.length + 1)).sort();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

runAdapterContract(async (options) => setup(newStore(), options).adapter);

describe("claude db adapter", () => {
  it("saves into the viewer's own subtree and loads it back in a new session", async () => {
    const { adapter, store } = setup();
    await adapter.open();
    await adapter.put("moods", mood("2026-03-04", 4));
    await adapter.put("categories", category("c1", "Work"));
    await adapter.flush();
    expect(docIds(store)).toEqual(["categories~all~0", "moods~2026-03~0"]);
    expect(store.docs.get(`${COLL}/moods~2026-03~0`)).toMatchObject({ k: "moods~2026-03~0", rows: { "mood:2026-03-04": mood("2026-03-04", 4) } });

    const again = setup(store).adapter;
    await again.open();
    expect(await again.get("moods", "mood:2026-03-04")).toEqual(mood("2026-03-04", 4));
    expect(await again.list("categories")).toEqual([category("c1", "Work")]);
    expect(await again.requestPersistence()).toBe(true);
  });

  it("puts time slots in one document a day and other dated rows in one a month", () => {
    expect(periodOf("timeSlots", { date: "2026-03-04" })).toBe("2026-03-04");
    expect(periodOf("transactions", { date: "2026-03-04" })).toBe("2026-03");
    expect(periodOf("weeklyTasks", { weekStart: "2026-03-02" })).toBe("2026-03");
    expect(periodOf("accountLogs", { at: "2026-03-04T10:00:00.000Z" })).toBe("2026-03");
    expect(periodOf("settings", { weekStart: "mon" })).toBe("all");
  });

  it("opens a new shard before a document would pass the size limit, and every document stays under 256 KiB", async () => {
    const { adapter, store } = setup();
    await adapter.open();
    const big = "é".repeat(45_000); // 90 KB as UTF-8
    for (const d of ["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05"]) await adapter.put("journal", journal(d, big));
    await adapter.flush();
    expect(docIds(store)).toEqual(["journal~2026-05~0", "journal~2026-05~1", "journal~2026-05~2"]);
    for (const body of store.docs.values()) expect(utf8Length(JSON.stringify(body))).toBeLessThan(256 * 1024);

    const again = setup(store).adapter;
    await again.open();
    expect((await again.list("journal")).map((j) => j.date)).toEqual(["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05"]);
  });

  it("moves a row that grows past the limit to a shard with room", async () => {
    const { adapter, store } = setup(newStore(), { maxDocBytes: 2000 });
    await adapter.open();
    await adapter.put("journal", journal("2026-05-01", "a"));
    await adapter.put("journal", journal("2026-05-02", "b"));
    await adapter.put("journal", journal("2026-05-02", "x".repeat(1900)));
    await adapter.flush();
    const bodies = [...store.docs.values()] as Array<{ rows: Record<string, unknown> }>;
    expect(bodies.map((b) => Object.keys(b.rows).sort())).toEqual([["journal:2026-05-01"], ["journal:2026-05-02"]]);
    const again = setup(store).adapter;
    await again.open();
    expect((await again.get("journal", "journal:2026-05-02"))?.text).toHaveLength(1900);
  });

  it("ignores cache-only answers and loads only once the store answers in full", async () => {
    const store = newStore();
    const first = setup(store).adapter;
    await first.open();
    await first.putMany("moods", ["2026-01-01", "2026-01-02", "2026-02-01", "2026-03-01"].map((d) => mood(d)));
    await first.flush();

    const { adapter, controls } = setup(store);
    controls.cacheAnswers = 3;
    const writesBefore = controls.writes.length;
    await adapter.open();
    expect(await adapter.list("moods")).toHaveLength(4);
    expect(controls.writes.length).toBe(writesBefore);
  });

  it("pages through more documents than one query returns", async () => {
    const store = newStore();
    const first = setup(store).adapter;
    await first.open();
    const dates = Array.from({ length: 30 }, (_, i) => `20${10 + i}-01-01`);
    await first.putMany("moods", dates.map((d) => mood(d)));
    await first.flush();
    const { adapter, controls } = setup(store, { pageSize: 7 });
    const progress: number[] = [];
    adapter.onLoadProgress((n) => progress.push(n));
    await adapter.open();
    expect(await adapter.list("moods")).toHaveLength(30);
    expect(controls.queries).toBe(5);
    expect(progress).toEqual([7, 14, 21, 28, 30]);
  });

  it("never resolves open() with a partial or empty state when the store doesn't answer, and refuses writes", async () => {
    const store = newStore();
    const first = setup(store).adapter;
    await first.open();
    await first.put("moods", mood("2026-01-01"));
    await first.flush();

    const hung = setup(store, { loadTimeoutMs: 40 });
    hung.controls.hangQueries = true;
    await expect(hung.adapter.open()).rejects.toBeInstanceOf(DbUnreachableError);
    await expect(hung.adapter.put("moods", mood("2026-01-02"))).rejects.toThrow(/hasn't finished loading/);

    const cached = setup(store, { loadTimeoutMs: 40, sleep: async (ms) => void (await wait(Math.min(ms, 5))) });
    cached.controls.cacheAnswers = 1_000;
    await expect(cached.adapter.open()).rejects.toBeInstanceOf(DbUnreachableError);
    expect(hung.controls.writes.length + cached.controls.writes.length).toBe(0);
    expect(store.docs.size).toBe(1);

    // A retry after the store comes back loads everything.
    hung.controls.hangQueries = false;
    await hung.adapter.open();
    expect(await hung.adapter.list("moods")).toEqual([mood("2026-01-01")]);
  });

  it("reports a store refusal while loading as unreachable", async () => {
    const { adapter, controls } = setup();
    controls.failNext.push({ op: "query", code: "revoked" });
    await expect(adapter.open()).rejects.toBeInstanceOf(DbUnreachableError);
  });

  it("coalesces a burst of changes to one document into one write", async () => {
    const { adapter, controls } = setup(newStore(), { debounceMs: 30 });
    await adapter.open();
    for (let i = 1; i <= 9; i++) await adapter.put("moods", mood(`2026-04-0${i}`, (i % 5) + 1));
    expect(adapter.status().state).toBe("saving");
    await wait(80);
    expect(controls.writes.filter((w) => w.path.endsWith("moods~2026-04~0"))).toHaveLength(1);
    expect(adapter.status()).toEqual({ state: "saved", pending: 0, error: null });
  });

  it("keeps one write in flight per document and saves the latest state", async () => {
    const { adapter, controls, store } = setup();
    controls.delayMs = 15;
    await adapter.open();
    for (let i = 1; i <= 5; i++) {
      await adapter.put("moods", mood("2026-04-01", i));
      await wait(4);
    }
    await adapter.flush();
    expect(controls.maxConcurrentPerDoc).toBe(1);
    expect((store.docs.get(`${COLL}/moods~2026-04~0`) as { rows: Record<string, { score: number }> }).rows["mood:2026-04-01"].score).toBe(5);
  });

  it("saves the writes of a committed transaction and nothing from a failed one", async () => {
    const { adapter, store } = setup();
    await adapter.open();
    await adapter.transaction(["moods", "categories"], async (tx) => {
      await tx.put("moods", mood("2026-06-01"));
      await tx.transaction(["categories"], (inner) => inner.put("categories", category("c1")));
    });
    await expect(
      adapter.transaction(["moods"], async (tx) => {
        await tx.put("moods", mood("2026-07-01"));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await adapter.flush();
    expect(docIds(store)).toEqual(["categories~all~0", "moods~2026-06~0"]);
  });

  it("restore replaces what is stored, bumps the generation, and removes documents it no longer needs", async () => {
    const { adapter, store } = setup();
    await adapter.open();
    await adapter.putMany("moods", [mood("2026-01-01"), mood("2026-02-01")]);
    await adapter.put("categories", category("old"));
    await adapter.flush();

    const snap = emptySnapshot();
    snap.moods = [mood("2026-02-01", 5), mood("2026-03-01", 1)];
    await adapter.replaceAll(snap);
    expect(docIds(store)).toEqual(["meta~gen~0", "moods~2026-02~0", "moods~2026-03~0"]);
    expect(store.docs.get(`${COLL}/${META_DOC_ID}`)).toMatchObject({ gen: 1 });

    const again = setup(store).adapter;
    await again.open();
    expect(await again.list("moods")).toEqual([mood("2026-02-01", 5), mood("2026-03-01", 1)]);
    expect(await again.list("categories")).toEqual([]);
  });

  it("picks up another device's changes and deletions and tells subscribers", async () => {
    const store = newStore();
    const a = setup(store, { deviceId: "a" }).adapter;
    const b = setup(store, { deviceId: "b" }).adapter;
    await a.open();
    await a.put("moods", mood("2026-01-01"));
    await a.flush();
    await b.open();
    const heard = vi.fn();
    b.subscribe(heard);

    await a.put("moods", mood("2026-01-02", 5));
    await a.put("categories", category("c1"));
    await a.flush();
    await b.syncRemote();
    expect(await b.get("moods", "mood:2026-01-02")).toEqual(mood("2026-01-02", 5));
    expect(await b.get("categories", "c1")).toEqual(category("c1"));
    expect(heard.mock.calls.flat(2)).toEqual(expect.arrayContaining(["moods", "categories"]));

    await a.delete("moods", "mood:2026-01-01");
    await a.flush();
    await b.syncRemote();
    expect(await b.get("moods", "mood:2026-01-01")).toBeUndefined();

    // b's own write is not undone by an older copy, and a sees it.
    await b.put("moods", mood("2026-01-02", 2));
    await b.flush();
    await b.syncRemote();
    await a.syncRemote();
    expect((await a.get("moods", "mood:2026-01-02"))?.score).toBe(2);
    expect((await b.get("moods", "mood:2026-01-02"))?.score).toBe(2);
  });

  it("reloads everything when another device restored a backup", async () => {
    const store = newStore();
    const a = setup(store, { deviceId: "a" }).adapter;
    const b = setup(store, { deviceId: "b" }).adapter;
    await a.open();
    await a.putMany("moods", [mood("2026-01-01"), mood("2026-02-01")]);
    await a.flush();
    await b.open();

    const snap = emptySnapshot();
    snap.moods = [mood("2026-03-01", 4)];
    await a.replaceAll(snap);
    await a.syncRemote(); // its own restore: nothing to reload
    expect(await a.list("moods")).toEqual([mood("2026-03-01", 4)]);
    await b.syncRemote();
    expect(await b.list("moods")).toEqual([mood("2026-03-01", 4)]);
  });

  it("keeps the newer copy when two devices created the same row in different documents", async () => {
    const store = newStore();
    store.docs.set(`${COLL}/moods~2026-01~0`, { k: "moods~2026-01~0", t: 10, dev: "a", rows: { "mood:2026-01-01": mood("2026-01-01", 1) } });
    store.docs.set(`${COLL}/moods~2026-01~1`, { k: "moods~2026-01~1", t: 20, dev: "b", rows: { "mood:2026-01-01": mood("2026-01-01", 5) } });
    const { adapter } = setup(store);
    await adapter.open();
    expect((await adapter.get("moods", "mood:2026-01-01"))?.score).toBe(5);
    await adapter.flush();
    expect((store.docs.get(`${COLL}/moods~2026-01~0`) as { rows: object }).rows).toEqual({});
  });

  it("keeps rows it can't read in their document instead of dropping them", async () => {
    const store = newStore();
    store.docs.set(`${COLL}/moods~2026-01~0`, {
      k: "moods~2026-01~0", t: 1, dev: "x", rows: { "mood:2026-01-01": { id: "mood:2026-01-01", date: "2026-01-01", score: 99 } },
    });
    const { adapter } = setup(store);
    await adapter.open();
    expect(await adapter.list("moods")).toEqual([]);
    await adapter.put("moods", mood("2026-01-02"));
    await adapter.flush();
    expect(Object.keys((store.docs.get(`${COLL}/moods~2026-01~0`) as { rows: object }).rows).sort()).toEqual(["mood:2026-01-01", "mood:2026-01-02"]);
  });

  it("retries a write the store couldn't take for a moment", async () => {
    const { adapter, controls, store } = setup();
    await adapter.open();
    controls.failNext.push({ op: "set", code: "unavailable" }, { op: "set", code: "resource_exhausted" });
    await adapter.put("moods", mood("2026-01-01"));
    await adapter.flush();
    expect(store.docs.has(`${COLL}/moods~2026-01~0`)).toBe(true);
    expect(adapter.status().state).toBe("saved");
  });

  it("reports a write the store refused for good, and saves it once the store takes it again", async () => {
    const { adapter, controls, store } = setup();
    await adapter.open();
    const statuses: string[] = [];
    adapter.onStatus((s) => statuses.push(s.state));
    controls.failNext.push({ op: "set", code: "quota_exceeded" });
    await adapter.put("moods", mood("2026-01-01"));
    await adapter.flush();
    expect(adapter.status()).toMatchObject({ state: "error", error: "Your Claude storage for this tracker is full." });
    expect(statuses).toContain("error");
    expect(store.docs.size).toBe(0);

    await adapter.syncRemote(); // the regular look retries what failed
    await adapter.flush();
    expect(adapter.status().state).toBe("saved");
    expect(store.docs.has(`${COLL}/moods~2026-01~0`)).toBe(true);
  });

  it("reports a document the store rejects as too large", async () => {
    const { adapter } = setup(newStore(), { maxDocBytes: 10_000_000 });
    await adapter.open();
    await adapter.put("journal", journal("2026-01-01", "x".repeat(300 * 1024)));
    await adapter.flush();
    expect(adapter.status()).toMatchObject({ state: "error", error: "A change was too large to save." });
  });

  it("flushes pending changes when the page is hidden, and looks for changes when it is shown again", async () => {
    const store = newStore();
    const { adapter } = setup(store, { watchPage: true, debounceMs: 60_000, pollMs: 60_000 });
    await adapter.open();
    await adapter.put("moods", mood("2026-01-01"));
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(10);
    expect(store.docs.has(`${COLL}/moods~2026-01~0`)).toBe(true);

    const other = setup(store, { deviceId: "other" }).adapter;
    await other.open();
    await other.put("moods", mood("2026-01-05", 5));
    await other.flush();
    hidden.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(10);
    expect(await adapter.get("moods", "mood:2026-01-05")).toEqual(mood("2026-01-05", 5));
    hidden.mockRestore();
    adapter.dispose();
  });
});
