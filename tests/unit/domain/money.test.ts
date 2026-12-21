import { describe, expect, it } from "vitest";
import {
  balanceDeltas, cashOnHand, cleanMoney, isLiability, minorDigits, netWorth, outstanding, receivableStatus, roundToMinor,
  totalsByKind,
} from "@/domain/money";
import type { AccountKind, Row } from "@/data/schema";

const kinds = new Map<string, AccountKind>([["bank", "bank"], ["card", "credit_card"], ["sav", "savings"], ["cash", "cash"]]);
const T = "2026-12-22T00:00:00.000Z";
const acct = (id: string, kind: AccountKind, balance: number, archived = false): Row<"accounts"> => ({
  id, name: id, kind, balance, sortOrder: 0, archived, createdAt: T, updatedAt: T,
});
const rec = (over: Partial<Row<"receivables">> = {}): Row<"receivables"> => ({
  id: "r1", who: "Sam", kind: "lent", reason: "", amount: 500, date: "2026-12-01", dueDate: null,
  fromAccountId: null, transactionId: null, settledAt: null, archived: false, createdAt: T, updatedAt: T, ...over,
});
const pay = (amount: number): Row<"receivablePayments"> => ({
  id: `p${amount}`, receivableId: "r1", date: "2026-12-05", amount, toAccountId: null, note: "", createdAt: T, updatedAt: T,
});
const tx = (type: "expense" | "income" | "transfer", accountId: string | null, toAccountId: string | null = null) => ({
  type, amount: 100, accountId, toAccountId,
});

describe("balanceDeltas", () => {
  it("expense on asset account lowers it", () => {
    expect(balanceDeltas(tx("expense", "bank"), kinds)).toEqual([{ accountId: "bank", delta: -100 }]);
  });
  it("expense on credit card raises owed", () => {
    expect(balanceDeltas(tx("expense", "card"), kinds)).toEqual([{ accountId: "card", delta: 100 }]);
  });
  it("income to asset account raises it", () => {
    expect(balanceDeltas(tx("income", "bank"), kinds)).toEqual([{ accountId: "bank", delta: 100 }]);
  });
  it("income onto credit card lowers owed", () => {
    expect(balanceDeltas(tx("income", "card"), kinds)).toEqual([{ accountId: "card", delta: -100 }]);
  });
  it("transfer from asset lowers it", () => {
    expect(balanceDeltas(tx("transfer", "bank", "sav"), kinds)[0]).toEqual({ accountId: "bank", delta: -100 });
  });
  it("transfer from credit card raises owed", () => {
    expect(balanceDeltas(tx("transfer", "card", "bank"), kinds)[0]).toEqual({ accountId: "card", delta: 100 });
  });
  it("transfer to asset raises it", () => {
    expect(balanceDeltas(tx("transfer", "bank", "sav"), kinds)[1]).toEqual({ accountId: "sav", delta: 100 });
  });
  it("transfer to credit card lowers owed", () => {
    expect(balanceDeltas(tx("transfer", "bank", "card"), kinds)[1]).toEqual({ accountId: "card", delta: -100 });
  });
  it("a transaction with no account changes nothing", () => {
    expect(balanceDeltas(tx("expense", null), kinds)).toEqual([]);
  });
  it("rounds to 2 decimals", () => {
    const d = balanceDeltas({ type: "expense", amount: 0.1 + 0.2, accountId: "bank", toAccountId: null }, kinds);
    expect(d).toEqual([{ accountId: "bank", delta: -0.3 }]);
  });
});

describe("totals", () => {
  const accounts = [acct("b", "bank", 1000), acct("s", "savings", 500), acct("c", "credit_card", 300)];
  it("isLiability is only credit_card", () => {
    expect(isLiability("credit_card")).toBe(true);
    expect(isLiability("bank")).toBe(false);
  });
  it("netWorth = assets + owed to me - cards", () => {
    expect(netWorth(accounts, 200)).toBe(1400);
  });
  it("netWorth leaves out archived accounts", () => {
    expect(netWorth([...accounts, acct("old", "savings", 900, true), acct("oldcard", "credit_card", 70, true)], 200)).toBe(1400);
  });
  it("netWorth avoids float drift", () => {
    expect(netWorth([acct("b", "bank", 0.1), acct("x", "cash", 0.2)], 0)).toBe(0.3);
  });
  it("cashOnHand sums bank, cash and savings", () => {
    expect(cashOnHand(accounts)).toBe(1500);
  });
  it("cashOnHand skips archived", () => {
    expect(cashOnHand([...accounts, acct("old", "cash", 50, true)])).toBe(1500);
  });
  it("totalsByKind", () => {
    expect(totalsByKind(accounts)).toEqual({ bank: 1000, cash: 0, savings: 500, credit_card: 300 });
  });
});

describe("receivables", () => {
  it("outstanding 500 with payments 200+100 → 200", () => {
    expect(outstanding(rec(), [pay(200), pay(100)])).toBe(200);
  });
  it("outstanding floors at 0", () => {
    expect(outstanding(rec({ amount: 100 }), [pay(150)])).toBe(0);
  });
  it("status open, partly", () => {
    expect(receivableStatus(rec(), [], "2026-12-22")).toBe("open");
    expect(receivableStatus(rec({ dueDate: "2026-12-30" }), [pay(100)], "2026-12-22")).toBe("partly");
  });
  it("status overdue when dueDate yesterday and unpaid", () => {
    expect(receivableStatus(rec({ dueDate: "2026-12-21" }), [], "2026-12-22")).toBe("overdue");
  });
  it("due today is not overdue", () => {
    expect(receivableStatus(rec({ dueDate: "2026-12-22" }), [], "2026-12-22")).toBe("open");
  });
  it("settled when paid in full even if due date passed", () => {
    expect(receivableStatus(rec({ dueDate: "2026-12-01" }), [pay(500)], "2026-12-22")).toBe("settled");
  });
});

describe("currency minor units", () => {
  it("minorDigits comes from Intl, with 2 as the fallback", () => {
    expect([minorDigits("JPY"), minorDigits("USD"), minorDigits("INR"), minorDigits("KWD")]).toEqual([0, 2, 2, 3]);
    expect(minorDigits(undefined)).toBe(2);
    expect(minorDigits("NOT A CODE")).toBe(2);
  });
  it("roundToMinor rounds halves away from zero without float surprises", () => {
    expect(roundToMinor(1.005, 2)).toBe(1.01);
    expect(roundToMinor(-1.005, 2)).toBe(-1.01);
    expect(roundToMinor(1234.5, 0)).toBe(1235);
    expect(roundToMinor(1.2345, 3)).toBe(1.235);
    expect(Object.is(roundToMinor(-0.001, 2), 0)).toBe(true);
  });
  it("cleanMoney clears float drift but keeps a third decimal", () => {
    expect(cleanMoney(0.1 + 0.2)).toBe(0.3);
    expect(cleanMoney(1.234 + 0.001)).toBe(1.235);
  });
});
