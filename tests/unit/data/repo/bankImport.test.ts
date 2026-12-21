import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageAdapter } from "@/data/adapter";
import { applyBankImport, deleteImportBatch, listImportBatches } from "@/data/repo/bankImport";
import { addTransaction, createAccount, markReimbursable, recordPayment, type TxDraft } from "@/data/repo/money";
import { createImportRule } from "@/data/repo/setup";
import { parseStoredMapping, type BankMapping } from "@/imports/bankCsv";
import { ADAPTERS } from "./adapters";

const mapping: BankMapping = {
  skipRows: 0, dateColumn: "Date", dateFormat: "YYYY-MM-DD", amountMode: "signed", amountColumn: "Amount",
  negativeIsExpense: true, descriptionColumn: "Description", decimalSeparator: ".",
};

describe.each(ADAPTERS)("%s adapter", (_name, make) => {
  let a: StorageAdapter;
  let bank: string;
  const draft = (over: Partial<TxDraft> = {}): TxDraft => ({
    date: "2026-12-10", amount: 10, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: bank,
    toAccountId: null, note: "x", importBatchId: null, importHash: "aaaaaaaaaaaaaaaa", ...over,
  });

  beforeEach(async () => {
    a = make();
    bank = (await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 })).id;
  });

  it("adds every row through the money rules, under one batch id, and moves the balance", async () => {
    const result = await applyBankImport(a, {
      drafts: [draft({ importHash: "h1", amount: 30 }), draft({ importHash: "h2", amount: 100, type: "income" })],
      newRules: [], bankName: "My Bank", mapping,
    });
    expect(result.added).toBe(2);
    const txs = await a.list("transactions");
    expect(txs.map((t) => t.importHash).sort()).toEqual(["h1", "h2"]);
    expect(new Set(txs.map((t) => t.importBatchId)).size).toBe(1);
    expect(txs[0].importBatchId).toBe(result.batchId);
    expect((await a.get("accounts", bank))!.balance).toBe(1070);
  });

  it("saves new rules once per keyword and upserts the mapping by bank name", async () => {
    await createImportRule(a, { source: "bank", match: "Swiggy", targetId: "food" });
    await applyBankImport(a, {
      drafts: [draft()], bankName: " My Bank ", mapping,
      newRules: [{ match: "swiggy", targetId: "other" }, { match: "uber", targetId: "travel" }, { match: "UBER", targetId: "x" }],
    });
    expect((await a.list("importRules")).map((r) => r.match).sort()).toEqual(["Swiggy", "uber"]);

    await applyBankImport(a, { drafts: [draft({ importHash: "h9" })], newRules: [], bankName: "my bank", mapping: { ...mapping, skipRows: 3 } });
    const saved = await a.list("importMappings");
    expect(saved).toHaveLength(1);
    expect(saved[0].bankName).toBe("My Bank");
    expect(parseStoredMapping(saved[0].mapping).skipRows).toBe(3);
  });

  it("writes nothing when one row fails", async () => {
    await expect(
      applyBankImport(a, {
        drafts: [draft({ importHash: "h1" }), draft({ importHash: "h2", accountId: "gone" })],
        newRules: [{ match: "uber", targetId: "travel" }], bankName: "My Bank", mapping,
      }),
    ).rejects.toThrow();
    expect(await a.list("transactions")).toEqual([]);
    expect(await a.list("importRules")).toEqual([]);
    expect(await a.list("importMappings")).toEqual([]);
    expect((await a.get("accounts", bank))!.balance).toBe(1000);
  });

  it("applying the same drafts twice adds them once and reports what really happened", async () => {
    const drafts = [draft({ importHash: "h1", amount: 30 }), draft({ importHash: "h2", amount: 20 })];
    const first = await applyBankImport(a, { drafts, newRules: [], bankName: "B", mapping });
    const again = await applyBankImport(a, { drafts, newRules: [], bankName: "B", mapping });
    expect([first.added, first.skipped, again.added, again.skipped]).toEqual([2, 0, 0, 2]);
    expect(await a.list("transactions")).toHaveLength(2);
    expect((await a.get("accounts", bank))!.balance).toBe(950);
  });

  it("two concurrent applies of the same drafts add them once", async () => {
    const drafts = [draft({ importHash: "h1", amount: 30 })];
    const results = await Promise.allSettled([
      applyBankImport(a, { drafts, newRules: [], bankName: "B", mapping }),
      applyBankImport(a, { drafts, newRules: [], bankName: "B", mapping }),
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await a.list("transactions")).toHaveLength(1);
    expect((await a.get("accounts", bank))!.balance).toBe(970);
  });

  it("the same row on two accounts, or a refund after a purchase, is not a duplicate", async () => {
    const other = (await createAccount(a, { name: "Other", kind: "bank", balance: 0 })).id;
    await applyBankImport(a, { drafts: [draft({ importHash: "h1" })], newRules: [], bankName: "B", mapping });
    const second = await applyBankImport(a, {
      drafts: [draft({ importHash: "h1", accountId: other }), draft({ importHash: "h1", type: "income" })],
      newRules: [], bankName: "B", mapping,
    });
    expect([second.added, second.skipped]).toEqual([2, 0]);
    expect(await a.list("transactions")).toHaveLength(3);
  });

  describe("undoing an import", () => {
    it("deleteImportBatch removes just that batch and reverses its balance changes", async () => {
      await addTransaction(a, draft({ importHash: null, amount: 5 }));
      const first = await applyBankImport(a, { drafts: [draft({ importHash: "h1", amount: 30 })], newRules: [], bankName: "B", mapping });
      const second = await applyBankImport(a, {
        drafts: [draft({ importHash: "h2", amount: 40 }), draft({ importHash: "h3", amount: 200, type: "income" })],
        newRules: [], bankName: "B", mapping,
      });
      expect((await a.get("accounts", bank))!.balance).toBe(1125);
      expect(await deleteImportBatch(a, second.batchId)).toEqual({ removed: 2 });
      expect((await a.get("accounts", bank))!.balance).toBe(965);
      const left = await a.list("transactions");
      expect(left).toHaveLength(2);
      expect(left.filter((t) => t.importBatchId === first.batchId)).toHaveLength(1);
    });

    it("refuses, changing nothing, when a row was marked to get back and has payments", async () => {
      const { batchId } = await applyBankImport(a, {
        drafts: [draft({ importHash: "h1", amount: 30 }), draft({ importHash: "h2", amount: 20 })], newRules: [], bankName: "B", mapping,
      });
      const t = (await a.list("transactions")).find((x) => x.importHash === "h1")!;
      const r = await markReimbursable(a, t.id, { who: "Work" });
      await recordPayment(a, r.id, { amount: 10, date: "2026-12-11", toAccountId: null, note: "" });
      await expect(deleteImportBatch(a, batchId)).rejects.toThrow();
      expect(await a.list("transactions")).toHaveLength(2);
      expect((await a.get("accounts", bank))!.balance).toBe(950);
    });

    it("listImportBatches lists recent imports, newest first, with account and row count", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-12-10T09:00:00Z"));
        const one = await applyBankImport(a, { drafts: [draft({ importHash: "h1" })], newRules: [], bankName: "B", mapping });
        vi.setSystemTime(new Date("2026-12-12T09:00:00Z"));
        const two = await applyBankImport(a, {
          drafts: [draft({ importHash: "h2" }), draft({ importHash: "h3" })], newRules: [], bankName: "B", mapping,
        });
        await addTransaction(a, draft({ importHash: null }));
        expect(await listImportBatches(a)).toEqual([
          { batchId: two.batchId, at: "2026-12-12T09:00:00.000Z", accounts: ["Bank"], count: 2 },
          { batchId: one.batchId, at: "2026-12-10T09:00:00.000Z", accounts: ["Bank"], count: 1 },
        ]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("rows already counted in the balance", () => {
    it("by default the import moves the balance", async () => {
      await applyBankImport(a, { drafts: [draft({ importHash: "h1", amount: 30 })], newRules: [], bankName: "B", mapping });
      expect((await a.get("accounts", bank))!.balance).toBe(970);
      expect((await a.list("accountLogs")).some((l) => l.action === "import adjustment")).toBe(false);
    });

    it("keepBalance adds the rows but puts the balance back, logged as an import adjustment", async () => {
      const { batchId } = await applyBankImport(a, {
        drafts: [draft({ importHash: "h1", amount: 30 }), draft({ importHash: "h2", amount: 100, type: "income" })],
        newRules: [], bankName: "B", mapping, keepBalance: true,
      });
      expect(await a.list("transactions")).toHaveLength(2);
      expect((await a.get("accounts", bank))!.balance).toBe(1000);
      const adj = (await a.list("accountLogs")).filter((l) => l.action === "import adjustment");
      expect(adj).toHaveLength(1);
      expect(adj[0]).toMatchObject({ accountId: bank, balance: 1000, previousBalance: 1070 });
      // Undo keeps the balance where it is too.
      await deleteImportBatch(a, batchId);
      expect(await a.list("transactions")).toHaveLength(0);
      expect((await a.get("accounts", bank))!.balance).toBe(1000);
    });

    it("keepBalance writes no adjustment when the rows net to zero", async () => {
      await applyBankImport(a, {
        drafts: [draft({ importHash: "h1", amount: 30 }), draft({ importHash: "h2", amount: 30, type: "income" })],
        newRules: [], bankName: "B", mapping, keepBalance: true,
      });
      expect((await a.list("accountLogs")).some((l) => l.action === "import adjustment")).toBe(false);
      expect((await a.get("accounts", bank))!.balance).toBe(1000);
    });
  });
});
