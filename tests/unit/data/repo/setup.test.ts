import { beforeEach, describe, expect, it } from "vitest";
import type { StorageAdapter } from "@/data/adapter";
import { DuplicateLabelError, LabelRuleError } from "@/data/repo/labels";
import { addTransaction, createAccount, lendMoney, recordPayment } from "@/data/repo/money";
import {
  archiveItem, countDependents, createImportRule, createItem, deleteForever, deleteImportRule, restoreImportRule, renameItem, reorder,
  seedStarterSet, unarchiveItem, updateItem, updateSettings,
} from "@/data/repo/setup";
import { guessDefaults } from "@/data/localeDefaults";
import { ADAPTERS } from "./adapters";

describe.each(ADAPTERS)("%s adapter", (_name, make) => {
  let a: StorageAdapter;
  const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
  const habit = (label: string) => createItem(a, "habits", { label, kind: "build", target: 1, unit: null });
  const category = (label: string) => createItem(a, "categories", { label, color: "#fecaca", countsAsSleep: false });

  beforeEach(async () => {
    a = make();
    await a.open();
  });

  describe("seedStarterSet", () => {
    it("skips starter labels that already exist (any case, extra spaces), placing new ones after", async () => {
      await category("  sleep ");
      await habit("WATER");
      await seedStarterSet(a, "student", guessDefaults("en-US"));
      const cats = (await a.list("categories")).map((c) => c.label.trim().toLowerCase());
      expect(cats.filter((l) => l === "sleep")).toHaveLength(1);
      expect(new Set(cats).size).toBe(cats.length);
      const habits = (await a.list("habits")).map((h) => h.label.trim().toLowerCase());
      expect(new Set(habits).size).toBe(habits.length);
      const orders = (await a.list("categories")).map((c) => c.sortOrder);
      expect(new Set(orders).size).toBe(orders.length);
    });
  });

  describe("labels", () => {
    it("a time category's label can't contain “ + ” (the Hours sheet joins labels with it)", async () => {
      const MSG = "A time category's name can't contain “ + ”: backups use it to join categories. Try “&” or “and”.";
      const err = await category("Food + Family").catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LabelRuleError);
      expect((err as Error).message).toBe(MSG);
      const food = await category("Food");
      await expect(renameItem(a, "categories", food.id, "Food + Fun")).rejects.toThrow(MSG);
      expect((await a.get("categories", food.id))?.label).toBe("Food");
      await category("Food+Family"); // no spaces: never split, so allowed
      await habit("Read + Write"); // other lists don't join labels
    });

    it("create duplicate label (different case, extra spaces) throws DuplicateLabelError", async () => {
      await habit("Water");
      const err = await habit("  wAter ").catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DuplicateLabelError);
      expect((err as Error).message).toBe("A habit called “wAter” already exists");
      expect(await a.list("habits")).toHaveLength(1);
    });

    it("rename to archived item's label throws", async () => {
      const water = await habit("Water");
      const run = await habit("Run");
      await archiveItem(a, "habits", water.id);
      await expect(renameItem(a, "habits", run.id, "water")).rejects.toBeInstanceOf(DuplicateLabelError);
      expect((await a.get("habits", run.id))?.label).toBe("Run");
    });

    it("renaming to its own label with different case is allowed and trims", async () => {
      const run = await habit("Run");
      await renameItem(a, "habits", run.id, "  RUN ");
      expect((await a.get("habits", run.id))?.label).toBe("RUN");
    });

    it("accounts use name, and creating one writes the 'created' log", async () => {
      const acc = await createItem(a, "accounts", { name: "Bank", kind: "bank", balance: 50 });
      expect(await a.list("accountLogs", { eq: { accountId: acc.id } })).toMatchObject([
        { action: "created", balance: 50 },
      ]);
      await expect(createItem(a, "accounts", { name: " bank", kind: "cash", balance: 0 })).rejects.toThrow(
        "An account called “bank” already exists",
      );
      await renameItem(a, "accounts", acc.id, "Main");
      expect((await a.get("accounts", acc.id))?.name).toBe("Main");
    });

    it("updateItem refuses a clashing name too", async () => {
      await habit("Water");
      const run = await habit("Run");
      await expect(updateItem(a, "habits", run.id, { label: "water" })).rejects.toBeInstanceOf(DuplicateLabelError);
      await updateItem(a, "habits", run.id, { target: 3 });
      expect((await a.get("habits", run.id))?.target).toBe(3);
    });
  });

  describe("ordering and archive", () => {
    it("appends new rows and reorders", async () => {
      const [x, y, z] = [await category("X"), await category("Y"), await category("Z")];
      expect([x.sortOrder, y.sortOrder, z.sortOrder]).toEqual([0, 1, 2]);
      await reorder(a, "categories", [z.id, x.id, y.id]);
      const order = (await a.list("categories")).sort((p, q) => p.sortOrder - q.sortOrder).map((c) => c.label);
      expect(order).toEqual(["Z", "X", "Y"]);
    });

    it("archive hides from active list but keeps logs", async () => {
      const h = await habit("Water");
      await a.put("habitLogs", { id: `hl:2026-12-01:${h.id}`, date: "2026-12-01", habitId: h.id, count: 2, ...stamp });
      await archiveItem(a, "habits", h.id);
      expect((await a.list("habits")).filter((x) => !x.archived)).toHaveLength(0);
      expect(await a.list("habitLogs")).toHaveLength(1);
      await unarchiveItem(a, "habits", h.id);
      expect((await a.get("habits", h.id))?.archived).toBe(false);
    });
  });

  describe("delete forever", () => {
    const slot = (categoryId: string, hour: number) => ({
      id: `ts:2026-12-01:${hour}:0:${categoryId}`, date: "2026-12-01", hour, half: 0 as const, categoryId, ...stamp,
    });

    it("countDependents counts slots", async () => {
      const c = await category("Work");
      await a.putMany("timeSlots", [slot(c.id, 9), slot(c.id, 10)]);
      await createImportRule(a, { source: "calendar", match: "standup", targetId: c.id });
      expect(await countDependents(a, "categories", c.id)).toEqual([
        { table: "timeSlots", count: 2 },
        { table: "importRules", count: 1 },
      ]);
      expect(await countDependents(a, "categories", "nope")).toEqual([]);
    });

    it("deleteForever category removes its slots and rules", async () => {
      const work = await category("Work");
      const rest = await category("Rest");
      await a.putMany("timeSlots", [slot(work.id, 9), slot(rest.id, 10)]);
      await createImportRule(a, { source: "calendar", match: "standup", targetId: work.id });
      await createImportRule(a, { source: "calendar", match: "nap", targetId: rest.id });
      await deleteForever(a, "categories", work.id);
      expect(await a.get("categories", work.id)).toBeUndefined();
      expect((await a.list("timeSlots")).map((s) => s.categoryId)).toEqual([rest.id]);
      expect((await a.list("importRules")).map((r) => r.match)).toEqual(["nap"]);
    });

    it("deleteForever habit and metric remove their logs only", async () => {
      const h = await habit("Water");
      const m = await createItem(a, "metrics", { label: "Weight", unit: "kg", decimals: 1 });
      await a.put("habitLogs", { id: "hl:1", date: "2026-12-01", habitId: h.id, count: 1, ...stamp });
      await a.put("metricLogs", { id: "ml:1", date: "2026-12-01", metricId: m.id, value: 70, ...stamp });
      await deleteForever(a, "habits", h.id);
      expect(await a.list("habitLogs")).toEqual([]);
      expect(await a.list("metricLogs")).toHaveLength(1);
      await deleteForever(a, "metrics", m.id);
      expect(await a.list("metricLogs")).toEqual([]);
    });

    it("deleteForever money category uncategorises transactions and deletes its rules", async () => {
      const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 100 });
      const cat = await createItem(a, "moneyCategories", {
        label: "Food", kind: "expense", color: "#fecaca", monthlyBudget: null,
      });
      const tx = await addTransaction(a, {
        date: "2026-12-10", amount: 10, type: "expense", reimbursable: false, moneyCategoryId: cat.id,
        accountId: bank.id, toAccountId: null, note: "", importBatchId: null, importHash: null,
      });
      await createImportRule(a, { source: "bank", match: "cafe", targetId: cat.id });
      await deleteForever(a, "moneyCategories", cat.id);
      expect((await a.get("transactions", tx.id))?.moneyCategoryId).toBeNull();
      expect(await a.list("importRules")).toEqual([]);
    });

    it("deleteForever account nulls tx accountId and keeps tx", async () => {
      const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 100 });
      const sav = await createAccount(a, { name: "Savings", kind: "savings", balance: 0 });
      const base = {
        date: "2026-12-10", amount: 10, reimbursable: false, moneyCategoryId: null, note: "",
        importBatchId: null, importHash: null,
      };
      const spend = await addTransaction(a, { ...base, type: "expense", accountId: bank.id, toAccountId: null });
      const out = await addTransaction(a, { ...base, type: "transfer", accountId: bank.id, toAccountId: sav.id });
      const into = await addTransaction(a, { ...base, type: "transfer", accountId: sav.id, toAccountId: bank.id });
      const loan = await lendMoney(a, { who: "Sam", amount: 20, reason: "", date: "2026-12-10", fromAccountId: bank.id });
      const pay = await recordPayment(a, loan.id, { date: "2026-12-11", amount: 5, toAccountId: bank.id, note: "" });
      const income = await addTransaction(a, { ...base, type: "income", accountId: bank.id, toAccountId: null });
      const savingsBefore = (await a.get("accounts", sav.id))!.balance;
      expect(await countDependents(a, "accounts", bank.id)).toEqual(
        expect.arrayContaining([{ table: "transactions", count: 2 }, { table: "transfers", count: 2 }]),
      );

      await deleteForever(a, "accounts", bank.id);

      expect(await a.get("accounts", bank.id)).toBeUndefined();
      expect(await a.list("accountLogs", { eq: { accountId: bank.id } })).toEqual([]);
      expect(await a.get("transactions", spend.id)).toMatchObject({ type: "expense", accountId: null });
      expect(await a.get("transactions", income.id)).toMatchObject({ type: "income", accountId: null });
      // transfers touching the account are gone; the other account's balance is untouched
      expect(await a.get("transactions", out.id)).toBeUndefined();
      expect(await a.get("transactions", into.id)).toBeUndefined();
      expect((await a.get("receivables", loan.id))?.fromAccountId).toBeNull();
      expect((await a.get("receivablePayments", pay.id))?.toAccountId).toBeNull();
      expect((await a.get("accounts", sav.id))?.balance).toBe(savingsBefore);
    });

    it("deleteForever weekly group removes its tasks", async () => {
      const g = await createItem(a, "weeklyTaskGroups", { label: "Home", color: "#fecaca" });
      await a.put("weeklyTasks", {
        id: "t1", weekStart: "2026-12-21", groupId: g.id, text: "x", done: false, sortOrder: 0, ...stamp,
      });
      expect(await countDependents(a, "weeklyTaskGroups", g.id)).toEqual([{ table: "weeklyTasks", count: 1 }]);
      await deleteForever(a, "weeklyTaskGroups", g.id);
      expect(await a.list("weeklyTasks")).toEqual([]);
    });
  });

  describe("import rules", () => {
    it("delete returns the row and restore puts back the same id", async () => {
      const c = await category("Work");
      const rule = await createImportRule(a, { source: "calendar", match: " standup ", targetId: c.id });
      expect(rule.match).toBe("standup");
      const removed = await deleteImportRule(a, rule.id);
      expect(await a.list("importRules")).toEqual([]);
      await restoreImportRule(a, removed!);
      expect(await a.get("importRules", rule.id)).toEqual(rule);
    });
  });

  describe("updateSettings", () => {
    it("patches the settings row", async () => {
      await seedStarterSet(a, "blank", guessDefaults("en-US"));
      await updateSettings(a, { currency: "EUR", theme: "dark" });
      expect(await a.get("settings", "settings")).toMatchObject({
        currency: "EUR", theme: "dark", appName: "Realistic Tracker",
      });
    });
  });
});
