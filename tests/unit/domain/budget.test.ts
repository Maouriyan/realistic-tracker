import { describe, expect, it } from "vitest";
import { budgetProgress, monthSpendByCategory, spentBetween, waitingToBePaidBack } from "@/domain/budget";
import type { Row } from "@/data/schema";

const T = "2026-12-22T00:00:00.000Z";
let n = 0;
const tx = (over: Partial<Row<"transactions">>): Row<"transactions"> => ({
  id: `t${n++}`, date: "2026-12-10", amount: 10, type: "expense", reimbursable: false, moneyCategoryId: "food",
  accountId: null, toAccountId: null, note: "", importBatchId: null, importHash: null, createdAt: T, updatedAt: T, ...over,
});

describe("monthSpendByCategory", () => {
  it("sums expenses in the month by category", () => {
    const m = monthSpendByCategory(
      [tx({ amount: 10 }), tx({ amount: 5.5 }), tx({ date: "2026-11-30", amount: 99 }), tx({ moneyCategoryId: "fun", amount: 7 })],
      "2026-12",
    );
    expect(m.get("food")).toBe(15.5);
    expect(m.get("fun")).toBe(7);
  });
  it("transfers never count toward spend", () => {
    const m = monthSpendByCategory([tx({ type: "transfer", accountId: "a", toAccountId: "b", moneyCategoryId: null }), tx({ type: "income" })], "2026-12");
    expect(m.size).toBe(0);
  });
  it("uncategorised expenses keyed null", () => {
    expect(monthSpendByCategory([tx({ moneyCategoryId: null, amount: 4 })], "2026-12").get(null)).toBe(4);
  });
  it("reimbursable expense excluded from month spend", () => {
    expect(monthSpendByCategory([tx({ reimbursable: true })], "2026-12").size).toBe(0);
  });
});

describe("waitingToBePaidBack", () => {
  it("sums open reimbursements' outstanding", () => {
    const t1 = tx({ reimbursable: true, amount: 100 });
    const t2 = tx({ reimbursable: true, amount: 50 });
    const r = (id: string, transactionId: string, amount: number, kind: Row<"receivables">["kind"] = "reimbursement"): Row<"receivables"> => ({
      id, who: "Sam", kind, reason: "", amount, date: "2026-12-10", dueDate: null, fromAccountId: null,
      transactionId, settledAt: null, archived: false, createdAt: T, updatedAt: T,
    });
    const p: Row<"receivablePayments"> = { id: "p", receivableId: "r1", date: "2026-12-11", amount: 30, toAccountId: null, note: "", createdAt: T, updatedAt: T };
    const lent = r("r3", "none", 400, "lent");
    expect(waitingToBePaidBack([t1, t2], [r("r1", t1.id, 100), r("r2", t2.id, 50), lent], [p])).toBe(120);
  });
});

describe("budgetProgress", () => {
  it("only categories with a budget", () => {
    const c = (id: string, monthlyBudget: number | null): Row<"moneyCategories"> => ({
      id, label: id, kind: "expense", color: "#fff", monthlyBudget, sortOrder: 0, archived: false, createdAt: T, updatedAt: T,
    });
    const out = budgetProgress([c("food", 200), c("fun", null)], new Map([["food", 50]]));
    expect(out).toEqual([{ categoryId: "food", budget: 200, spent: 50, ratio: 0.25 }]);
  });
});

describe("spentBetween", () => {
  it("sums spending in an inclusive date range; income, transfers and reimbursables never count", () => {
    const txs = [
      tx({ date: "2026-12-07", amount: 10 }),
      tx({ date: "2026-12-13", amount: 5.5 }),
      tx({ date: "2026-12-14", amount: 99 }),
      tx({ date: "2026-12-10", amount: 40, reimbursable: true }),
      tx({ date: "2026-12-10", amount: 40, type: "income" }),
      tx({ date: "2026-12-10", amount: 40, type: "transfer", accountId: "a", toAccountId: "b" }),
    ];
    expect(spentBetween(txs, "2026-12-07", "2026-12-13")).toBe(15.5);
    expect(spentBetween(txs, "2026-12-14", "2026-12-14")).toBe(99);
  });
});
