import { describe, expect, it } from "vitest";
import { balanceCheck, currentBalance, loggedExpense } from "@/domain/dailyBalance";
import type { Row } from "@/data/schema";

const T = "2026-12-22T00:00:00.000Z";
const bal = (date: string, amount: number): Row<"dailyBalances"> => ({
  id: `bal:${date}`, date, amount, createdAt: T, updatedAt: T,
});

describe("balanceCheck", () => {
  it("1000 → 850 gives spent 150", () => {
    const r = balanceCheck([bal("2026-12-20", 1000), bal("2026-12-21", 850)], "2026-12-21", 0);
    expect(r.spent).toBe(150);
    expect(r.today).toBe(850);
    expect(r.previous).toEqual({ date: "2026-12-20", amount: 1000 });
    expect(r.received).toBeUndefined();
  });
  it("logged 100 gives unlogged 50", () => {
    const r = balanceCheck([bal("2026-12-20", 1000), bal("2026-12-21", 850)], "2026-12-21", 100);
    expect(r.unlogged).toBe(50);
  });
  it("unlogged never negative", () => {
    const r = balanceCheck([bal("2026-12-20", 1000), bal("2026-12-21", 850)], "2026-12-21", 400);
    expect(r.unlogged).toBe(0);
  });
  it("rise gives received", () => {
    const r = balanceCheck([bal("2026-12-20", 1000), bal("2026-12-21", 1200.5)], "2026-12-21", 0);
    expect(r.received).toBe(200.5);
    expect(r.spent).toBeUndefined();
    expect(r.unlogged).toBeUndefined();
  });
  it("equal balances → spent 0", () => {
    const r = balanceCheck([bal("2026-12-20", 500), bal("2026-12-21", 500)], "2026-12-21", 0);
    expect(r.spent).toBe(0);
    expect(r.received).toBeUndefined();
    expect(r.unlogged).toBe(0);
  });
  it("skips days without entry for previous", () => {
    const r = balanceCheck([bal("2026-12-18", 900), bal("2026-12-21", 850)], "2026-12-21", 0);
    expect(r.previous).toEqual({ date: "2026-12-18", amount: 900 });
    expect(r.spent).toBe(50);
  });
  it("no previous → spent undefined", () => {
    const r = balanceCheck([bal("2026-12-21", 850)], "2026-12-21", 0);
    expect(r.today).toBe(850);
    expect(r.previous).toBeUndefined();
    expect(r.spent).toBeUndefined();
    expect(r.unlogged).toBeUndefined();
  });
  it("no entry today → nothing derived", () => {
    const r = balanceCheck([bal("2026-12-20", 1000)], "2026-12-21", 0);
    expect(r.today).toBeUndefined();
    expect(r.spent).toBeUndefined();
    expect(r.received).toBeUndefined();
  });
  it("rounds float noise", () => {
    const r = balanceCheck([bal("2026-12-20", 0.3), bal("2026-12-21", 0.1)], "2026-12-21", 0);
    expect(r.spent).toBe(0.2);
  });
});

describe("currentBalance", () => {
  it("returns the latest entry", () => {
    expect(currentBalance([bal("2026-12-21", 1), bal("2026-12-23", 3), bal("2026-12-22", 2)]))
      .toEqual({ date: "2026-12-23", amount: 3 });
  });
  it("undefined when empty", () => {
    expect(currentBalance([])).toBeUndefined();
  });
});

describe("loggedExpense", () => {
  it("counts every expense in full, including reimbursable and split ones (the money left the account), and nothing else", () => {
    expect(loggedExpense([{ type: "expense", amount: 10.1 }, { type: "expense", amount: 0.2 }, { type: "income", amount: 50 }, { type: "transfer", amount: 5 }])).toBe(10.3);
  });
});
