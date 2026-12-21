import { describe, it, expect, vi } from "vitest";
import { TransactionTimeoutError, ValidationError, type AdapterOptions, type StorageAdapter } from "@/data/adapter";
import { TABLES, emptySnapshot, type Row } from "@/data/schema";

const TS = "2026-01-01T00:00:00.000Z";

const category = (id: string, label = id): Row<"categories"> => ({
  id, label, color: "#cbd5e1", countsAsSleep: false, sortOrder: 0, archived: false, createdAt: TS, updatedAt: TS,
});
const habit = (id: string, kind: "build" | "avoid" = "build"): Row<"habits"> => ({
  id, label: id, kind, target: 1, unit: null, sortOrder: 0, archived: false, createdAt: TS, updatedAt: TS,
});
const mood = (date: string, score = 3): Row<"moods"> => ({
  id: `mood:${date}`, date, score, createdAt: TS, updatedAt: TS,
});
const txn = (id: string, date: string): Row<"transactions"> => ({
  id, date, amount: 5, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: null,
  toAccountId: null, note: "", importBatchId: null, importHash: null, createdAt: TS, updatedAt: TS,
});
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export function runAdapterContract(make: (options?: AdapterOptions) => Promise<StorageAdapter>) {
  async function fresh(options?: AdapterOptions) {
    const a = await make(options);
    await a.open();
    return a;
  }

  describe("StorageAdapter contract", () => {
    it("put then get returns row", async () => {
      const a = await fresh();
      await a.put("categories", category("c1", "Work"));
      expect(await a.get("categories", "c1")).toEqual(category("c1", "Work"));
      expect(await a.get("categories", "nope")).toBeUndefined();
    });

    it("list with eq filter", async () => {
      const a = await fresh();
      await a.putMany("habits", [habit("h2", "avoid"), habit("h1", "build"), habit("h3", "build")]);
      const built = await a.list("habits", { eq: { kind: "build" } });
      expect(built.map((h) => h.id)).toEqual(["h1", "h3"]);
      expect((await a.list("habits")).map((h) => h.id)).toEqual(["h1", "h2", "h3"]);
    });

    it("list with date range is inclusive", async () => {
      const a = await fresh();
      await a.putMany("moods", ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"].map((d) => mood(d)));
      const rows = await a.list("moods", { range: { field: "date", from: "2026-01-02", to: "2026-01-03" } });
      expect(rows.map((m) => m.date)).toEqual(["2026-01-02", "2026-01-03"]);
    });

    it("list combines eq and range", async () => {
      const a = await fresh();
      await a.putMany("moods", [mood("2026-01-01", 2), mood("2026-01-02", 4), mood("2026-01-03", 4)]);
      const rows = await a.list("moods", {
        eq: { score: 4 },
        range: { field: "date", from: "2026-01-01", to: "2026-01-02" },
      });
      expect(rows.map((m) => m.date)).toEqual(["2026-01-02"]);
    });

    it("put invalid row throws ValidationError and stores nothing", async () => {
      const a = await fresh();
      const bad = { ...mood("2026-01-01"), score: 9 } as Row<"moods">;
      const err = await a.put("moods", bad).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).table).toBe("moods");
      expect((err as ValidationError).issues.length).toBeGreaterThan(0);
      await expect(a.putMany("moods", [mood("2026-01-02"), bad])).rejects.toBeInstanceOf(ValidationError);
      expect(await a.list("moods")).toEqual([]);
    });

    it("put stores the parsed value, applying schema defaults", async () => {
      const a = await fresh();
      const tx = {
        id: "t1", date: "2026-01-01", amount: 5, type: "expense", moneyCategoryId: null, accountId: null,
        toAccountId: null, note: "", createdAt: TS, updatedAt: TS,
      } as unknown as Row<"transactions">;
      await a.put("transactions", tx);
      const got = await a.get("transactions", "t1");
      expect(got?.importHash).toBeNull();
      expect(got?.reimbursable).toBe(false);
    });

    it("delete and deleteMany remove rows", async () => {
      const a = await fresh();
      await a.putMany("categories", [category("c1"), category("c2"), category("c3")]);
      await a.delete("categories", "c1");
      await a.deleteMany("categories", ["c2", "missing"]);
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["c3"]);
    });

    it("transaction rolls back all writes when fn throws", async () => {
      const a = await fresh();
      await a.put("categories", category("keep"));
      const listener = vi.fn();
      a.subscribe(listener);
      await expect(
        a.transaction(["categories", "habits"], async (tx) => {
          await tx.put("categories", category("c1"));
          await tx.delete("categories", "keep");
          await tx.put("habits", habit("h1"));
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["keep"]);
      expect(await a.list("habits")).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
    });

    it("transaction rolls back when a write inside it is invalid", async () => {
      const a = await fresh();
      await expect(
        a.transaction(["categories", "moods"], async (tx) => {
          await tx.put("categories", category("c1"));
          await tx.put("moods", { ...mood("2026-01-01"), score: 0 } as Row<"moods">);
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await a.list("categories")).toEqual([]);
    });

    it("transaction returns fn's value and nested transactions join the outer one", async () => {
      const a = await fresh();
      const listener = vi.fn();
      a.subscribe(listener);
      const out = await a.transaction(["categories", "habits"], async (tx) => {
        await tx.transaction(["categories"], async (inner) => {
          await inner.put("categories", category("c1"));
        });
        await tx.put("habits", habit("h1"));
        return 42;
      });
      expect(out).toBe(42);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("transaction touching an undeclared table rejects and leaves storage unchanged", async () => {
      const a = await fresh();
      const listener = vi.fn();
      a.subscribe(listener);
      await expect(
        a.transaction(["categories"], async (tx) => {
          await tx.put("categories", category("c1"));
          await tx.put("habits", habit("h1"));
        }),
      ).rejects.toThrow();
      expect(await a.list("categories")).toEqual([]);
      expect(await a.list("habits")).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
    });

    it("transaction reading an undeclared table rejects", async () => {
      const a = await fresh();
      await expect(a.transaction(["categories"], (tx) => tx.list("habits"))).rejects.toThrow();
    });

    it("empty putMany/deleteMany do not notify", async () => {
      const a = await fresh();
      const listener = vi.fn();
      a.subscribe(listener);
      await a.putMany("habits", []);
      await a.deleteMany("habits", []);
      expect(listener).not.toHaveBeenCalled();
    });

    it("replaceAll replaces every table", async () => {
      const a = await fresh();
      await a.put("habits", habit("old"));
      await a.put("categories", category("old"));
      const snap = emptySnapshot();
      snap.categories = [category("new")];
      snap.moods = [mood("2026-02-01")];
      await a.replaceAll(snap);
      expect(await a.list("habits")).toEqual([]);
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["new"]);
      expect((await a.list("moods")).map((m) => m.id)).toEqual(["mood:2026-02-01"]);
    });

    it("replaceAll with an invalid row throws ValidationError and changes nothing", async () => {
      const a = await fresh();
      await a.put("habits", habit("old"));
      const snap = emptySnapshot();
      snap.moods = [{ ...mood("2026-02-01"), score: 99 } as Row<"moods">];
      await expect(a.replaceAll(snap)).rejects.toBeInstanceOf(ValidationError);
      expect((await a.list("habits")).map((h) => h.id)).toEqual(["old"]);
    });

    it("snapshot round-trips replaceAll", async () => {
      const a = await fresh();
      const snap = emptySnapshot();
      snap.categories = [category("a"), category("b")];
      snap.habits = [habit("h1", "avoid")];
      snap.moods = [mood("2026-03-01", 5), mood("2026-03-02", 1)];
      await a.replaceAll(snap);
      expect(await a.snapshot()).toEqual(snap);
      const b = await fresh();
      await b.replaceAll(await a.snapshot());
      expect(await b.snapshot()).toEqual(snap);
    });

    it("subscribe fires once with changed tables after a transaction touching two tables", async () => {
      const a = await fresh();
      const listener = vi.fn();
      a.subscribe(listener);
      await a.transaction(["categories", "habits"], async (tx) => {
        await tx.put("categories", category("c1"));
        await tx.put("categories", category("c2"));
        await tx.put("habits", habit("h1"));
        expect(listener).not.toHaveBeenCalled();
      });
      expect(listener).toHaveBeenCalledTimes(1);
      expect([...listener.mock.calls[0][0]].sort()).toEqual(["categories", "habits"]);
    });

    it("subscribe fires once per plain write with that table", async () => {
      const a = await fresh();
      const listener = vi.fn();
      a.subscribe(listener);
      await a.put("categories", category("c1"));
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith(["categories"]);
      await a.putMany("habits", [habit("h1"), habit("h2")]);
      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenLastCalledWith(["habits"]);
    });

    it("transaction awaiting nested async helpers between reads and writes commits", async () => {
      const a = await fresh();
      await a.put("categories", category("c0"));
      const listener = vi.fn();
      a.subscribe(listener);
      const addHabitPerCategory = async (tx: StorageAdapter) => {
        const n = (await tx.list("categories")).length;
        await tx.put("habits", habit(`h${n}`));
      };
      await a.transaction(["categories", "habits"], async (tx) => {
        const before = await tx.list("categories");
        await tick();
        await tx.put("categories", category(`c${before.length}`));
        await addHabitPerCategory(tx);
      });
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["c0", "c1"]);
      expect((await a.list("habits")).map((h) => h.id)).toEqual(["h2"]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect([...listener.mock.calls[0][0]].sort()).toEqual(["categories", "habits"]);
    });

    it("reads inside a transaction see its own pending writes", async () => {
      const a = await fresh();
      await a.putMany("moods", [mood("2026-01-01", 2), mood("2026-01-02", 3), mood("2026-01-05", 4)]);
      await a.putMany("habits", [habit("h1", "build"), habit("h3", "build")]);
      await a.putMany("transactions", [txn("t1", "2026-01-02"), txn("t2", "2026-01-03")]);
      await a.transaction(["moods", "habits", "transactions"], async (tx) => {
        await tx.put("moods", mood("2026-01-03", 4)); // new, inside the range
        await tx.put("moods", mood("2026-01-02", 4)); // changed, inside the range
        await tx.delete("moods", "mood:2026-01-01");
        await tx.put("habits", habit("h2", "build"));
        await tx.put("habits", habit("h1", "avoid"));
        await tx.deleteMany("habits", ["h3"]);
        await tx.put("transactions", txn("t1", "2026-02-01")); // moved out of January
        await tx.put("transactions", txn("t0", "2026-01-31")); // new, last day of January

        expect(await tx.get("moods", "mood:2026-01-03")).toEqual(mood("2026-01-03", 4));
        expect((await tx.get("moods", "mood:2026-01-02"))?.score).toBe(4);
        expect(await tx.get("moods", "mood:2026-01-01")).toBeUndefined();
        const jan1to4 = await tx.list("moods", { range: { field: "date", from: "2026-01-01", to: "2026-01-04" } });
        expect(jan1to4.map((m) => m.date)).toEqual(["2026-01-02", "2026-01-03"]);
        const fours = await tx.list("moods", {
          eq: { score: 4 },
          range: { field: "date", from: "2026-01-01", to: "2026-01-05" },
        });
        expect(fours.map((m) => m.date)).toEqual(["2026-01-02", "2026-01-03", "2026-01-05"]);
        expect((await tx.list("habits", { eq: { kind: "build" } })).map((h) => h.id)).toEqual(["h2"]);
        expect((await tx.list("habits")).map((h) => h.id)).toEqual(["h1", "h2"]);
        const jan = await tx.list("transactions", { range: { field: "date", from: "2026-01-01", to: "2026-01-31" } });
        expect(jan.map((t) => t.id)).toEqual(["t2", "t0"]);
      });
      expect((await a.list("moods")).map((m) => [m.date, m.score])).toEqual([
        ["2026-01-02", 4], ["2026-01-03", 4], ["2026-01-05", 4],
      ]);
      expect((await a.list("habits")).map((h) => [h.id, h.kind])).toEqual([["h1", "avoid"], ["h2", "build"]]);
    });

    it("indexed eq filters inside a transaction see rows moved in or out, deletions, and eq with range", async () => {
      const a = await fresh();
      const on = (id: string, accountId: string, date = "2026-01-10") => ({ ...txn(id, date), accountId });
      await a.putMany("transactions", [
        on("t1", "A"), on("t2", "B"), on("t3", "A"), on("t4", "A", "2026-02-10"), on("t5", "B", "2026-02-11"),
      ]);
      await a.transaction(["transactions"], async (tx) => {
        await tx.put("transactions", on("t1", "B")); // moved out of A
        await tx.put("transactions", on("t2", "A")); // moved into A
        await tx.delete("transactions", "t3"); // deleted from A
        await tx.put("transactions", on("t6", "A", "2026-02-12")); // new in A
        const ids = (rows: Row<"transactions">[]) => rows.map((t) => t.id);
        expect(ids(await tx.list("transactions", { eq: { accountId: "A" } }))).toEqual(["t2", "t4", "t6"]);
        expect(ids(await tx.list("transactions", { eq: { accountId: "B" } }))).toEqual(["t1", "t5"]);
        const febA = await tx.list("transactions", {
          eq: { accountId: "A" }, range: { field: "date", from: "2026-02-01", to: "2026-02-28" },
        });
        expect(ids(febA)).toEqual(["t4", "t6"]);
        const janA = await tx.list("transactions", {
          eq: { accountId: "A" }, range: { field: "date", from: "2026-01-01", to: "2026-01-31" },
        });
        expect(ids(janA)).toEqual(["t2"]);
      });
      expect((await a.list("transactions", { eq: { accountId: "A" } })).map((t) => t.id)).toEqual(["t2", "t4", "t6"]);
    });

    it("an eq filter on an indexed field with NaN matches nothing instead of throwing", async () => {
      const a = await fresh();
      await a.put("transactions", { ...txn("t1", "2026-01-10"), accountId: "A" });
      const nan = { accountId: Number.NaN as unknown as string };
      expect(await a.list("transactions", { eq: nan })).toEqual([]);
      await a.transaction(["transactions"], async (tx) => {
        expect(await tx.list("transactions", { eq: nan })).toEqual([]);
      });
    });

    it("a top-level put issued during a running transaction applies after it", async () => {
      const a = await fresh();
      await a.put("categories", category("c1", "Before"));
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let readDone!: () => void;
      const hasRead = new Promise<void>((r) => (readDone = r));
      const order: string[] = [];

      const running = a
        .transaction(["categories"], async (tx) => {
          const old = (await tx.get("categories", "c1"))!;
          readDone();
          await gate;
          await tx.put("categories", { ...old, label: `${old.label} (tx)` });
        })
        .then(() => order.push("tx"));
      await hasRead;
      const plain = a.put("categories", category("c1", "Plain")).then(() => order.push("put"));
      await tick();
      expect((await a.get("categories", "c1"))?.label).toBe("Before");
      release();
      await Promise.all([running, plain]);

      expect(order).toEqual(["tx", "put"]);
      expect((await a.get("categories", "c1"))?.label).toBe("Plain");
    });

    it("transaction failure after several awaits writes nothing and notifies nothing", async () => {
      const a = await fresh();
      await a.put("categories", category("keep"));
      const listener = vi.fn();
      a.subscribe(listener);
      await expect(
        a.transaction(["categories", "habits"], async (tx) => {
          await tx.put("categories", category("c1"));
          await tick();
          await tx.delete("categories", "keep");
          await tx.list("habits");
          await tick();
          await tx.put("habits", habit("h1"));
          throw new Error("late boom");
        }),
      ).rejects.toThrow("late boom");
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["keep"]);
      expect(await a.list("habits")).toEqual([]);
      expect(listener).not.toHaveBeenCalled();
    });

    it("replaceAll inside a transaction clears and refills along with the other writes", async () => {
      const a = await fresh();
      await a.putMany("habits", [habit("old1"), habit("old2")]);
      const snap = emptySnapshot();
      snap.habits = [habit("new")];
      const listener = vi.fn();
      a.subscribe(listener);
      await a.transaction([...TABLES], async (tx) => {
        await tx.replaceAll(snap);
        await tick();
        await tx.put("categories", category("c1"));
        expect((await tx.list("habits")).map((h) => h.id)).toEqual(["new"]);
        expect(await tx.get("habits", "old1")).toBeUndefined();
        expect((await tx.snapshot()).categories.map((c) => c.id)).toEqual(["c1"]);
      });
      expect((await a.list("habits")).map((h) => h.id)).toEqual(["new"]);
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["c1"]);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("reads through the outer adapter inside a callback see committed data and do not block", async () => {
      const a = await fresh();
      await a.put("categories", category("c1", "Committed"));
      const seen = await a.transaction(["categories"], async (tx) => {
        await tx.put("categories", category("c1", "Pending"));
        return [(await a.get("categories", "c1"))?.label, (await a.list("categories")).map((c) => c.id)];
      });
      expect(seen).toEqual(["Committed", ["c1"]]);
      expect((await a.get("categories", "c1"))?.label).toBe("Pending");
    });

    it("awaiting an outer-adapter write inside a callback times out instead of deadlocking", async () => {
      const a = await fresh({ transactionTimeoutMs: 50 });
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

      expect(err).toBeInstanceOf(TransactionTimeoutError);
      expect((err as Error).message).toContain("Use the transaction's adapter inside transaction()");
      // The transaction's own writes are discarded, and so is any it tries after timing out. The
      // outer write it was waiting on is saved separately once the transaction has been abandoned.
      await vi.waitFor(() => expect(outerPut.done).toBe(true));
      await expect(lateWrite).rejects.toThrow("This transaction has already finished");
      expect((await a.list("categories")).map((c) => c.id)).toEqual(["outer"]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(["categories"]);
    });

    it("unsubscribe stops notifications", async () => {
      const a = await fresh();
      const listener = vi.fn();
      const off = a.subscribe(listener);
      await a.put("categories", category("c1"));
      expect(listener).toHaveBeenCalledTimes(1);
      off();
      await a.put("categories", category("c2"));
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });
}
