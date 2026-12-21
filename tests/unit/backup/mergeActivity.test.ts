import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { exportWorkbook } from "@/backup/export";
import { prepareRestore } from "@/backup/restore";
import type { StorageAdapter } from "@/data/adapter";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { setHabitCount, setJournal, setMood } from "@/data/repo/day";
import { addTransaction, createAccount, type TxDraft } from "@/data/repo/money";
import { createItem, renameItem, seedStarterSet, updateItem } from "@/data/repo/setup";

/** Each step of a scenario happens a minute after the last, so every write has its own moment. */
let clock = Date.parse("2026-12-01T09:00:00.000Z");
const tick = () => vi.setSystemTime((clock += 60_000));

const backupOf = async (a: StorageAdapter) => {
  tick();
  const bytes = XLSX.write(exportWorkbook(await a.snapshot(), new Date()), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  tick();
  return new File([bytes], "backup.xlsx");
};

async function mergeInto(a: StorageAdapter, file: File) {
  tick();
  const plan = await prepareRestore(a, file, "merge");
  if (!plan.ok) throw new Error(JSON.stringify(plan.errors));
  expect(await plan.apply()).toEqual({ ok: true });
}

const expense = (accountId: string, amount: number, note = ""): TxDraft => ({
  date: "2026-12-05", amount, type: "expense", reimbursable: false, moneyCategoryId: null, accountId,
  toAccountId: null, note, importBatchId: null, importHash: null,
});

const balanceOf = async (a: StorageAdapter, id: string) => (await a.get("accounts", id))!.balance;

describe("merging a backup keeps balances and newer edits", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    tick();
  });
  afterEach(() => vi.useRealTimers());

  it("merge an older backup after new activity: every newer local edit survives and Bank stays at 600", async () => {
    const a = createMemoryAdapter();
    await seedStarterSet(a, "blank", guessDefaults("en-US"));
    tick();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    const water = await createItem(a, "habits", { label: "Water", kind: "build", target: 8, unit: null });
    const food = await createItem(a, "moneyCategories", { label: "Food", kind: "expense", color: "#fecaca", monthlyBudget: 100 });
    await setMood(a, "2026-12-05", 2);
    await setJournal(a, "2026-12-05", "old");
    await setHabitCount(a, "2026-12-05", water.id, 1);

    const file = await backupOf(a);

    await addTransaction(a, expense(bank.id, 400, "new laptop"));
    tick();
    await setMood(a, "2026-12-05", 5);
    await setJournal(a, "2026-12-05", "rewritten");
    await setHabitCount(a, "2026-12-05", water.id, 8);
    await updateItem(a, "moneyCategories", food.id, { monthlyBudget: 300 });
    await renameItem(a, "habits", water.id, "Hydrate");
    expect(await balanceOf(a, bank.id)).toBe(600);

    await mergeInto(a, file);

    expect(await balanceOf(a, bank.id)).toBe(600);
    expect((await a.list("transactions")).map((t) => t.note)).toEqual(["new laptop"]);
    expect((await a.list("moods"))[0].score).toBe(5);
    expect((await a.list("journal"))[0].text).toBe("rewritten");
    expect((await a.list("habitLogs"))[0].count).toBe(8);
    expect((await a.get("moneyCategories", food.id))!.monthlyBudget).toBe(300);
    expect((await a.list("habits")).map((h) => h.label)).toEqual(["Hydrate"]);
    // nothing changed the balance, so no merge entry was written
    expect((await a.list("accountLogs")).filter((l) => l.action === "merge")).toEqual([]);
  });

  it("a newer backup with a transaction this browser lacks brings both the row and its balance", async () => {
    const a = createMemoryAdapter();
    await seedStarterSet(a, "blank", guessDefaults("en-US"));
    tick();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    tick();
    const behind = createMemoryAdapter(await a.snapshot()); // this browser, before the other one moved on
    tick();
    await addTransaction(a, expense(bank.id, 200, "groceries"));
    const file = await backupOf(a);

    await mergeInto(behind, file);

    expect(await balanceOf(behind, bank.id)).toBe(800);
    expect((await behind.list("transactions")).map((t) => t.note)).toEqual(["groceries"]);
    const merges = (await behind.list("accountLogs")).filter((l) => l.action === "merge");
    expect(merges).toEqual([expect.objectContaining({ accountId: bank.id, previousBalance: 1000, balance: 800 })]);
  });

  it("two devices that each added a transaction after a common export end up with both, in either direction", async () => {
    const a = createMemoryAdapter();
    await seedStarterSet(a, "blank", guessDefaults("en-US"));
    tick();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    const card = await createAccount(a, { name: "Card", kind: "credit_card", balance: 50 });
    tick();
    const b = createMemoryAdapter(await a.snapshot()); // restored from the common export

    await addTransaction(a, expense(bank.id, 100, "on A"));
    await addTransaction(a, expense(card.id, 30, "card on A"));
    tick();
    await addTransaction(b, expense(bank.id, 50, "on B"));
    const fromA = await backupOf(a);
    const fromB = await backupOf(b);

    // B's bank row is newer: B's balance plus what only A has
    await mergeInto(a, fromB);
    expect(await balanceOf(a, bank.id)).toBe(850);
    expect(await balanceOf(a, card.id)).toBe(80);
    // A's bank row is older: B keeps its own balance and adds what only A has
    await mergeInto(b, fromA);
    expect(await balanceOf(b, bank.id)).toBe(850);
    expect(await balanceOf(b, card.id)).toBe(80);
    for (const side of [a, b]) {
      expect((await side.list("transactions")).map((t) => t.note).sort()).toEqual(["card on A", "on A", "on B"]);
    }
  });

  it("lending and payments only one side has move the balance too", async () => {
    const a = createMemoryAdapter();
    await seedStarterSet(a, "blank", guessDefaults("en-US"));
    tick();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    const file = await backupOf(a);
    const { lendMoney, recordPayment } = await import("@/data/repo/money");
    const loan = await lendMoney(a, { who: "Sam", amount: 300, reason: "", date: "2026-12-05", fromAccountId: bank.id });
    await recordPayment(a, loan.id, { date: "2026-12-06", amount: 100, toAccountId: bank.id, note: "" });
    expect(await balanceOf(a, bank.id)).toBe(800);
    await mergeInto(a, file);
    expect(await balanceOf(a, bank.id)).toBe(800);
  });
});
