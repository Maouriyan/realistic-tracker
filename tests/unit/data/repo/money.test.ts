import { beforeEach, describe, expect, it } from "vitest";
import type { StorageAdapter } from "@/data/adapter";
import {
  MoneyRuleError, addReimbursableExpense, addTransaction, createAccount, deletePayment, deleteReceivable, deleteTransaction,
  restorePayment, restoreReceivable, restoreTransaction,
  lendMoney, markReimbursable, reconcileAccount, recordPayment, unmarkReimbursable, updateTransaction,
  updateReceivable, editTransaction,
  type TxDraft,
} from "@/data/repo/money";
import { DuplicateLabelError, assertUniqueLabel } from "@/data/repo/labels";
import { monthSpendByCategory } from "@/domain/budget";
import { outstanding, receivableStatus } from "@/domain/money";
import { ADAPTERS } from "./adapters";
import { seedStarterSet } from "@/data/repo/setup";
import { guessDefaults } from "@/data/localeDefaults";

describe.each(ADAPTERS)("%s adapter", (_name, make) => {
  let a: StorageAdapter;
  let bank: string, card: string, sav: string;
  const bal = async (id: string) => (await a.get("accounts", id))!.balance;
  const draft = (over: Partial<TxDraft> = {}): TxDraft => ({
    date: "2026-12-10", amount: 100, type: "expense", reimbursable: false, moneyCategoryId: "food",
    accountId: bank, toAccountId: null, note: "", importBatchId: null, importHash: null, ...over,
  });

  beforeEach(async () => {
    a = make();
    bank = (await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 })).id;
    card = (await createAccount(a, { name: "Card", kind: "credit_card", balance: 300 })).id;
    sav = (await createAccount(a, { name: "Savings", kind: "savings", balance: 500 })).id;
  });

  describe("accounts", () => {
    it("createAccount logs 'created'", async () => {
      const logs = await a.list("accountLogs", { eq: { accountId: bank } });
      expect(logs).toMatchObject([{ action: "created", balance: 1000, previousBalance: null }]);
    });
    it("refuses a duplicate name, case-insensitively, including archived", async () => {
      const acc = (await a.get("accounts", sav))!;
      await a.put("accounts", { ...acc, archived: true });
      await expect(createAccount(a, { name: "  savings ", kind: "cash", balance: 0 })).rejects.toThrow(
        "An account called “savings” already exists",
      );
    });
    it("reconcile logs previous and new", async () => {
      await reconcileAccount(a, bank, 850.5);
      expect(await bal(bank)).toBe(850.5);
      const logs = (await a.list("accountLogs", { eq: { accountId: bank } })).filter((l) => l.action === "reconciled");
      expect(logs).toMatchObject([{ balance: 850.5, previousBalance: 1000 }]);
      expect(Date.parse(logs[0].at)).not.toBeNaN();
    });
  });

  describe("assertUniqueLabel", () => {
    it("uses label for other tables, ignores exceptId", async () => {
      const now = new Date().toISOString();
      await a.put("habits", { id: "h1", label: "Water", kind: "build", target: 1, unit: null, sortOrder: 0, archived: false, createdAt: now, updatedAt: now });
      await expect(assertUniqueLabel(a, "habits", " water")).rejects.toBeInstanceOf(DuplicateLabelError);
      await expect(assertUniqueLabel(a, "habits", "Water", "h1")).resolves.toBeUndefined();
      await expect(assertUniqueLabel(a, "habits", "Walk")).resolves.toBeUndefined();
    });
  });

  describe("transactions", () => {
    it("expense lowers bank and writes one log", async () => {
      await addTransaction(a, draft());
      expect(await bal(bank)).toBe(900);
      const logs = (await a.list("accountLogs", { eq: { accountId: bank } })).filter((l) => l.action === "transaction");
      expect(logs).toMatchObject([{ balance: 900, previousBalance: 1000 }]);
    });
    it("expense on card raises owed; no account changes nothing", async () => {
      await addTransaction(a, draft({ accountId: card }));
      expect(await bal(card)).toBe(400);
      const before = (await a.list("accountLogs")).length;
      await addTransaction(a, draft({ accountId: null }));
      expect((await a.list("accountLogs")).length).toBe(before);
    });
    it("paying card bill (transfer bank→card) lowers both", async () => {
      await addTransaction(a, draft({ type: "transfer", accountId: bank, toAccountId: card, moneyCategoryId: null }));
      expect(await bal(bank)).toBe(900);
      expect(await bal(card)).toBe(200);
    });
    it("archived accounts still receive deltas", async () => {
      const acc = (await a.get("accounts", bank))!;
      await a.put("accounts", { ...acc, archived: true });
      await addTransaction(a, draft());
      expect(await bal(bank)).toBe(900);
    });
    it("rounds balances (0.1 + 0.2)", async () => {
      await reconcileAccount(a, bank, 0);
      await addTransaction(a, draft({ type: "income", amount: 0.1 }));
      await addTransaction(a, draft({ type: "income", amount: 0.2 }));
      expect(await bal(bank)).toBe(0.3);
    });
    it("update changing account moves the delta from old to new account", async () => {
      const t = await addTransaction(a, draft());
      await updateTransaction(a, t.id, draft({ accountId: sav }));
      expect(await bal(bank)).toBe(1000);
      expect(await bal(sav)).toBe(400);
    });
    it("update changing type expense→income flips the delta", async () => {
      const t = await addTransaction(a, draft());
      await updateTransaction(a, t.id, draft({ type: "income" }));
      expect(await bal(bank)).toBe(1100);
    });
    it("update with only a note change writes no extra log", async () => {
      const t = await addTransaction(a, draft());
      const n = (await a.list("accountLogs")).length;
      await updateTransaction(a, t.id, draft({ note: "lunch" }));
      expect((await a.list("accountLogs")).length).toBe(n);
    });
    it("delete restores balance and returns the row", async () => {
      const t = await addTransaction(a, draft());
      const gone = await deleteTransaction(a, t.id);
      expect(gone.transaction.id).toBe(t.id);
      expect(await bal(bank)).toBe(1000);
      expect(await a.get("transactions", t.id)).toBeUndefined();
    });
    it("failed write leaves balances unchanged", async () => {
      const failing: StorageAdapter = {
        ...a,
        transaction: (tables, fn) =>
          a.transaction(tables, (tx) =>
            fn({
              ...tx,
              put: (table, row) => (table === "accountLogs" ? Promise.reject(new Error("disk full")) : tx.put(table, row)),
            }),
          ),
      };
      await expect(addTransaction(failing, draft())).rejects.toThrow("disk full");
      expect(await bal(bank)).toBe(1000);
      expect(await a.list("transactions")).toEqual([]);
    });
  });

  describe("lending", () => {
    it("lendMoney from bank lowers bank 300 and creates open receivable 300", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: "2026-12-10", fromAccountId: bank });
      expect(await bal(bank)).toBe(700);
      expect(r.kind).toBe("lent");
      expect(outstanding(r, [])).toBe(300);
      expect(receivableStatus(r, [], "2026-12-22")).toBe("open");
      expect(await a.list("accountLogs", { eq: { accountId: bank } })).toHaveLength(2);
    });
    it("lending from a card raises owed (cash advance)", async () => {
      await lendMoney(a, { who: "Sam", amount: 50, reason: "", date: "2026-12-10", fromAccountId: card });
      expect(await bal(card)).toBe(350);
    });
    it("recordPayment 100 into bank raises bank, outstanding 200, status partly", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10", fromAccountId: bank });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: bank, note: "" });
      expect(await bal(bank)).toBe(800);
      const pays = await a.list("receivablePayments");
      const rec = (await a.get("receivables", r.id))!;
      expect(outstanding(rec, pays)).toBe(200);
      expect(receivableStatus(rec, pays, "2026-12-22")).toBe("partly");
      expect(rec.settledAt).toBeNull();
    });
    it("payment into a card lowers owed", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: card, note: "" });
      expect(await bal(card)).toBe(200);
    });
    it("recordPayment above outstanding throws with message, changes nothing", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: bank, note: "" });
      const err = await recordPayment(a, r.id, { date: "2026-12-13", amount: 200.01, toAccountId: bank, note: "" }).catch((e) => e);
      expect(err).toBeInstanceOf(MoneyRuleError);
      expect(err.message).toBe("That's more than is still owed");
      expect(await bal(bank)).toBe(1100);
      expect(await a.list("receivablePayments")).toHaveLength(1);
    });
    it("rejects zero amount", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10" });
      await expect(recordPayment(a, r.id, { date: "2026-12-12", amount: 0, toAccountId: null, note: "" })).rejects.toBeInstanceOf(MoneyRuleError);
    });
    it("final payment sets settledAt; deleting it clears it and reverses the account", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: null, note: "" });
      const last = await recordPayment(a, r.id, { date: "2026-12-13", amount: 200, toAccountId: bank, note: "" });
      expect((await a.get("receivables", r.id))!.settledAt).not.toBeNull();
      expect(await bal(bank)).toBe(1200);
      const removed = await deletePayment(a, last.id);
      expect(removed.id).toBe(last.id);
      expect(await bal(bank)).toBe(1000);
      expect((await a.get("receivables", r.id))!.settledAt).toBeNull();
    });
    it("deleteReceivable restores bank balance (lend and payments)", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10", fromAccountId: bank });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: sav, note: "" });
      const gone = await deleteReceivable(a, r.id);
      expect(gone.receivable.id).toBe(r.id);
      expect(gone.payments).toHaveLength(1);
      expect(await bal(bank)).toBe(1000);
      expect(await bal(sav)).toBe(500);
      expect(await a.list("receivables")).toEqual([]);
      expect(await a.list("receivablePayments")).toEqual([]);
    });
  });

  describe("reimbursable expenses", () => {
    it("markReimbursable links receivable and expense leaves month spend", async () => {
      const t = await addTransaction(a, draft({ note: "taxi" }));
      const r = await markReimbursable(a, t.id, { who: "Work", dueDate: "2026-12-31" });
      expect(r).toMatchObject({ kind: "reimbursement", amount: 100, transactionId: t.id, date: "2026-12-10", reason: "taxi", dueDate: "2026-12-31" });
      const tx = (await a.get("transactions", t.id))!;
      expect(tx.reimbursable).toBe(true);
      expect(monthSpendByCategory(await a.list("transactions"), "2026-12", new Map()).size).toBe(0);
      expect(await bal(bank)).toBe(900);
    });
    it("only expenses, and only once", async () => {
      const inc = await addTransaction(a, draft({ type: "income" }));
      await expect(markReimbursable(a, inc.id, { who: "X" })).rejects.toBeInstanceOf(MoneyRuleError);
      const t = await addTransaction(a, draft());
      await markReimbursable(a, t.id, { who: "X" });
      await expect(markReimbursable(a, t.id, { who: "X" })).rejects.toBeInstanceOf(MoneyRuleError);
    });
    it("unmark deletes the receivable, refused when payments exist", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await unmarkReimbursable(a, t.id);
      expect((await a.get("transactions", t.id))!.reimbursable).toBe(false);
      expect(await a.list("receivables")).toEqual([]);
      const r2 = await markReimbursable(a, t.id, { who: "X" });
      await recordPayment(a, r2.id, { date: "2026-12-12", amount: 10, toAccountId: null, note: "" });
      await expect(unmarkReimbursable(a, t.id)).rejects.toThrow("Remove the payments recorded against this first");
      expect(r.id).not.toBe(r2.id);
    });
    it("deleting expense with paid reimbursement is refused", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 10, toAccountId: bank, note: "" });
      await expect(deleteTransaction(a, t.id)).rejects.toThrow("Remove the payments recorded against this first");
      expect(await a.get("transactions", t.id)).toBeDefined();
      expect(await bal(bank)).toBe(910);
    });
    it("deleting an expense with an unpaid reimbursement deletes the receivable too", async () => {
      const t = await addTransaction(a, draft());
      await markReimbursable(a, t.id, { who: "X" });
      await deleteTransaction(a, t.id);
      expect(await a.list("receivables")).toEqual([]);
      expect(await bal(bank)).toBe(1000);
    });
    it("deleteReceivable clears reimbursable on the expense", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await deleteReceivable(a, r.id);
      expect((await a.get("transactions", t.id))!.reimbursable).toBe(false);
    });
    it("update syncs receivable amount; rejects below received; rejects type change", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 60, toAccountId: null, note: "" });
      await updateTransaction(a, t.id, draft({ amount: 80, reimbursable: true }));
      expect((await a.get("receivables", r.id))!.amount).toBe(80);
      expect((await a.get("transactions", t.id))!.reimbursable).toBe(true);
      await expect(updateTransaction(a, t.id, draft({ amount: 50 }))).rejects.toThrow(
        "This expense has already been partly paid back — the amount can't go below what you received",
      );
      await expect(updateTransaction(a, t.id, draft({ type: "income" }))).rejects.toBeInstanceOf(MoneyRuleError);
      expect(await bal(bank)).toBe(920);
    });
    it("raising the amount reopens a settled reimbursement", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 100, toAccountId: null, note: "" });
      await updateTransaction(a, t.id, draft({ amount: 120 }));
      expect((await a.get("receivables", r.id))!.settledAt).toBeNull();
    });
  });

  describe("split bills: getting part of an expense back", () => {
    it("dinner 100, flatmate owes 50: the entry is 50 and only 50 is spending", async () => {
      const { transaction, receivable } = await addReimbursableExpense(a, draft({ note: "dinner" }), { who: "Flatmate", amount: 50 });
      expect(transaction).toMatchObject({ amount: 100, reimbursable: true });
      expect(receivable).toMatchObject({ amount: 50, transactionId: transaction.id, kind: "reimbursement" });
      expect(await bal(bank)).toBe(900);
      const { reimbursedByTx } = await import("@/domain/budget");
      const back = reimbursedByTx(await a.list("receivables"));
      expect(monthSpendByCategory(await a.list("transactions"), "2026-12", back).get("food")).toBe(50);
    });

    it("the amount to get back must be above zero and at most the expense", async () => {
      const t = await addTransaction(a, draft());
      await expect(markReimbursable(a, t.id, { who: "X", amount: 0 })).rejects.toThrow("above zero");
      await expect(markReimbursable(a, t.id, { who: "X", amount: 100.01 })).rejects.toThrow("can't be more than the expense");
      expect((await markReimbursable(a, t.id, { who: "X", amount: 0.01 })).amount).toBe(0.01);
    });

    it("lowering the expense below what you'll get back is refused; a full one follows the expense", async () => {
      const split = await addReimbursableExpense(a, draft(), { who: "Flatmate", amount: 60 });
      await expect(updateTransaction(a, split.transaction.id, draft({ amount: 50 }))).rejects.toThrow(
        "The expense can't be less than what you'll get back",
      );
      await updateTransaction(a, split.transaction.id, draft({ amount: 120 }));
      expect((await a.get("receivables", split.receivable.id))!.amount).toBe(60); // a share stays the share
      const full = await addReimbursableExpense(a, draft(), { who: "Work" });
      await updateTransaction(a, full.transaction.id, draft({ amount: 70 }));
      expect((await a.get("receivables", full.receivable.id))!.amount).toBe(70);
    });

    it("an edit can change the expense and what you'll get back together", async () => {
      const split = await addReimbursableExpense(a, draft(), { who: "Flatmate", amount: 60 });
      await editTransaction(a, split.transaction.id, draft({ amount: 40 }), { getBack: 20 });
      expect((await a.get("transactions", split.transaction.id))!.amount).toBe(40);
      expect((await a.get("receivables", split.receivable.id))!.amount).toBe(20);
      await expect(editTransaction(a, split.transaction.id, draft({ amount: 40 }), { getBack: 41 })).rejects.toThrow(
        "can't be more than the expense",
      );
      const t = await addTransaction(a, draft());
      await editTransaction(a, t.id, draft(), { on: true, who: "Sam", amount: 25 });
      expect((await a.list("receivables")).find((r) => r.transactionId === t.id)!.amount).toBe(25);
    });
  });

  describe("reverse paths", () => {
    it("delete of a bank→card transfer restores both balances", async () => {
      const t = await addTransaction(a, draft({ type: "transfer", accountId: bank, toAccountId: card, moneyCategoryId: null }));
      await deleteTransaction(a, t.id);
      expect(await bal(bank)).toBe(1000);
      expect(await bal(card)).toBe(300);
    });
    it("update of a card expense moved to a bank account", async () => {
      const t = await addTransaction(a, draft({ accountId: card }));
      await updateTransaction(a, t.id, draft({ accountId: bank }));
      expect(await bal(card)).toBe(300);
      expect(await bal(bank)).toBe(900);
    });
    it("update of a transfer's toAccountId", async () => {
      const t = await addTransaction(a, draft({ type: "transfer", accountId: bank, toAccountId: card, moneyCategoryId: null }));
      await updateTransaction(a, t.id, draft({ type: "transfer", accountId: bank, toAccountId: sav, moneyCategoryId: null }));
      expect(await bal(bank)).toBe(900);
      expect(await bal(card)).toBe(300);
      expect(await bal(sav)).toBe(600);
    });
  });

  describe("undo round-trips", () => {
    const state = async () => ({
      accounts: (await a.list("accounts")).map((x) => [x.id, x.balance]),
      txs: await a.list("transactions"),
      receivables: await a.list("receivables"),
      payments: await a.list("receivablePayments"),
    });
    it("deleteTransaction → restoreTransaction (with unpaid reimbursement)", async () => {
      const t = await addTransaction(a, draft());
      await markReimbursable(a, t.id, { who: "X" });
      const before = await state();
      await restoreTransaction(a, await deleteTransaction(a, t.id));
      expect(await state()).toEqual(before);
    });
    it("deletePayment → restorePayment restores balance and settledAt", async () => {
      const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-10", fromAccountId: bank });
      const p = await recordPayment(a, r.id, { date: "2026-12-12", amount: 300, toAccountId: sav, note: "" });
      const before = await state();
      expect(before.receivables[0].settledAt).not.toBeNull();
      await restorePayment(a, await deletePayment(a, p.id));
      const after = await state();
      expect(after.accounts).toEqual(before.accounts);
      expect(after.payments).toEqual(before.payments);
      expect(after.receivables[0].settledAt).not.toBeNull();
    });
    it("deleteReceivable → restoreReceivable restores everything incl. reimbursable flag", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "X" });
      await recordPayment(a, r.id, { date: "2026-12-12", amount: 40, toAccountId: sav, note: "" });
      const l = await lendMoney(a, { who: "Sam", amount: 50, reason: "", date: "2026-12-10", fromAccountId: card });
      const before = await state();
      await restoreReceivable(a, await deleteReceivable(a, r.id));
      await restoreReceivable(a, await deleteReceivable(a, l.id));
      const after = await state();
      expect(after.accounts).toEqual(before.accounts);
      expect(after.receivables).toEqual(before.receivables.map((x) => ({ ...x })));
      expect(after.payments).toEqual(before.payments);
      expect(after.txs.map((x) => x.reimbursable)).toEqual([true]);
    });
  });

  describe("amount rounding", () => {
    it("stores amounts rounded to 2 decimals so stored == balance effect", async () => {
      const t = await addTransaction(a, draft({ amount: 10.004 + 0.1 }));
      expect(t.amount).toBe(10.1);
      const l = await lendMoney(a, { who: "S", amount: 0.1 + 0.2, reason: "", date: "2026-12-10" });
      expect(l.amount).toBe(0.3);
      const p = await recordPayment(a, l.id, { date: "2026-12-11", amount: 0.1 + 0.2, toAccountId: null, note: "" });
      expect(p.amount).toBe(0.3);
      expect((await a.get("receivables", l.id))!.settledAt).not.toBeNull();
      const u = await updateTransaction(a, t.id, draft({ amount: 0.1 + 0.2 }));
      expect(u.amount).toBe(0.3);
    });

    const useCurrency = async (currency: string) => {
      await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), currency });
    };

    it("rounds to the currency's own minor units: none for JPY", async () => {
      await useCurrency("JPY");
      const t = await addTransaction(a, draft({ amount: 1234.6 }));
      expect(t.amount).toBe(1235);
      expect(await bal(bank)).toBe(1000 - 1235);
      const acct = await createAccount(a, { name: "Wallet", kind: "cash", balance: 99.5 });
      expect(acct.balance).toBe(100);
      expect((await reconcileAccount(a, bank, 10.4)).balance).toBe(10);
      const l = await lendMoney(a, { who: "S", amount: 0.6, reason: "", date: "2026-12-10" });
      expect(l.amount).toBe(1);
    });

    it("keeps three decimals for KWD", async () => {
      await useCurrency("KWD");
      const t = await addTransaction(a, draft({ amount: 1.2345 }));
      expect(t.amount).toBe(1.235);
      expect(await bal(bank)).toBe(998.765);
      const p = await lendMoney(a, { who: "S", amount: 0.0015, reason: "", date: "2026-12-10" });
      expect(p.amount).toBe(0.002);
    });

    it("rounds halves up, without float surprises (1.005 → 1.01)", async () => {
      await useCurrency("USD");
      expect((await addTransaction(a, draft({ amount: 1.005 }))).amount).toBe(1.01);
    });
  });

  describe("addReimbursableExpense", () => {
    it("adds the expense and its reimbursement together", async () => {
      const { transaction, receivable } = await addReimbursableExpense(a, draft({ amount: 40, note: "Train" }), {
        who: "Sam", dueDate: "2026-12-31",
      });
      expect(transaction).toMatchObject({ reimbursable: true, amount: 40 });
      expect(receivable).toMatchObject({ who: "Sam", kind: "reimbursement", transactionId: transaction.id, dueDate: "2026-12-31" });
      expect(await a.get("transactions", transaction.id)).toMatchObject({ reimbursable: true });
      expect(await bal(bank)).toBe(960);
    });

    it("rolls everything back when who is empty", async () => {
      await expect(addReimbursableExpense(a, draft(), { who: "  " })).rejects.toBeInstanceOf(MoneyRuleError);
      expect(await a.list("transactions")).toHaveLength(0);
      expect(await a.list("receivables")).toHaveLength(0);
      expect(await bal(bank)).toBe(1000);
    });

    it("rolls the expense back when the reimbursement is refused", async () => {
      await expect(addReimbursableExpense(a, draft({ type: "income" }), { who: "Sam" })).rejects.toBeInstanceOf(MoneyRuleError);
      expect(await a.list("transactions")).toHaveLength(0);
      expect(await bal(bank)).toBe(1000);
    });
  });

  describe("updateReceivable", () => {
    const lend = (over = {}) => lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: "2026-12-10", fromAccountId: bank, ...over });

    it("edits who, reason and due date", async () => {
      const r = await lend();
      const next = await updateReceivable(a, r.id, { who: " Samir ", reason: "deposit", dueDate: "2026-12-30" });
      expect(next).toMatchObject({ who: "Samir", reason: "deposit", dueDate: "2026-12-30", amount: 300 });
    });
    it("refuses an amount below what has been received", async () => {
      const r = await lend();
      await recordPayment(a, r.id, { date: "2026-12-11", amount: 100, note: "" });
      await expect(updateReceivable(a, r.id, { amount: 50 })).rejects.toThrow(
      "The amount can't go below what has already been received",
    );
    });
    it("settles when the new amount equals what was received, and reopens when raised", async () => {
      const r = await lend();
      await recordPayment(a, r.id, { date: "2026-12-11", amount: 100, note: "" });
      expect((await updateReceivable(a, r.id, { amount: 100 })).settledAt).not.toBeNull();
      expect((await updateReceivable(a, r.id, { amount: 150 })).settledAt).toBeNull();
    });
    it("changing a lent amount moves the paid-from account by the difference", async () => {
      const r = await lend();
      await updateReceivable(a, r.id, { amount: 350 });
      expect(await bal(bank)).toBe(650);
    });
    it("a reimbursement's amount can be lowered to a share of the expense, never above it", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "Work" });
      expect((await updateReceivable(a, r.id, { amount: 40 })).amount).toBe(40);
      await expect(updateReceivable(a, r.id, { amount: 120 })).rejects.toThrow("can't be more than the expense");
      expect((await updateReceivable(a, r.id, { who: "Office" })).who).toBe("Office");
      expect(await bal(bank)).toBe(900); // a reimbursement never moves an account by itself
    });
    it("refuses an empty who", async () => {
      const r = await lend();
      await expect(updateReceivable(a, r.id, { who: "  " })).rejects.toBeInstanceOf(MoneyRuleError);
    });
  });

  describe("editTransaction", () => {
    it("turns reimbursable on and off with the edit, all-or-nothing", async () => {
      const t = await addTransaction(a, draft());
      await editTransaction(a, t.id, draft({ amount: 120 }), { on: true, who: "Work", dueDate: "2026-12-30" });
      const [r] = await a.list("receivables");
      expect(r).toMatchObject({ who: "Work", amount: 120, dueDate: "2026-12-30", transactionId: t.id });
      expect((await a.get("transactions", t.id))!.reimbursable).toBe(true);
      await editTransaction(a, t.id, draft({ amount: 120 }), { on: false });
      expect(await a.list("receivables")).toEqual([]);
      expect((await a.get("transactions", t.id))!.reimbursable).toBe(false);
    });
    it("refuses to turn off when payments exist and changes nothing", async () => {
      const t = await addTransaction(a, draft());
      const r = await markReimbursable(a, t.id, { who: "Work" });
      await recordPayment(a, r.id, { date: "2026-12-11", amount: 10, note: "" });
      await expect(editTransaction(a, t.id, draft({ note: "changed" }), { on: false })).rejects.toBeInstanceOf(MoneyRuleError);
      expect((await a.get("transactions", t.id))!.note).toBe("");
    });
    it("without a reimbursement choice behaves like updateTransaction", async () => {
      const t = await addTransaction(a, draft());
      await editTransaction(a, t.id, draft({ note: "x" }));
      expect((await a.get("transactions", t.id))!.note).toBe("x");
    });
  });
});
