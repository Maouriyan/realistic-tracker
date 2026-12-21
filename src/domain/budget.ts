import type { Row } from "@/data/schema";
import { outstanding, round2 } from "./money";

/** Money that counts as spending: expenses you will not get back. Transfers, income and reimbursables never do. */
const isSpending = (t: Row<"transactions">) => t.type === "expense" && !t.reimbursable;

/** Total spending from `from` to `to` (inclusive "YYYY-MM-DD" dates). */
export function spentBetween(txs: Row<"transactions">[], from: string, to: string): number {
  return round2(txs.reduce((s, t) => (isSpending(t) && t.date >= from && t.date <= to ? s + t.amount : s), 0));
}

/** Expense totals for a "YYYY-MM" month. Transfers and reimbursable expenses never count. */
export function monthSpendByCategory(
  txs: Row<"transactions">[],
  month: string,
): Map<string | null, number> {
  const out = new Map<string | null, number>();
  for (const t of txs) {
    if (!isSpending(t) || !t.date.startsWith(month)) continue;
    out.set(t.moneyCategoryId, round2((out.get(t.moneyCategoryId) ?? 0) + t.amount));
  }
  return out;
}

/** Outstanding on reimbursement receivables linked to a given expense. */
export function waitingToBePaidBack(
  txs: Row<"transactions">[],
  receivables: Row<"receivables">[],
  payments: Row<"receivablePayments">[],
): number {
  const txIds = new Set(txs.map((t) => t.id));
  let total = 0;
  for (const r of receivables) {
    if (r.kind !== "reimbursement" || r.archived || !r.transactionId || !txIds.has(r.transactionId)) continue;
    total += outstanding(r, payments.filter((p) => p.receivableId === r.id));
  }
  return round2(total);
}

export interface BudgetRow {
  categoryId: string;
  budget: number;
  spent: number;
  /** spent / budget; a zero budget gives 0 when nothing is spent, otherwise Infinity. */
  ratio: number;
}

export function budgetProgress(
  categories: Row<"moneyCategories">[],
  spend: Map<string | null, number>,
): BudgetRow[] {
  const out: BudgetRow[] = [];
  for (const c of categories) {
    if (c.monthlyBudget == null) continue;
    const spent = spend.get(c.id) ?? 0;
    const ratio = c.monthlyBudget > 0 ? spent / c.monthlyBudget : spent > 0 ? Infinity : 0;
    out.push({ categoryId: c.id, budget: c.monthlyBudget, spent, ratio });
  }
  return out;
}
