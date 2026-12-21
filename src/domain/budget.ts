import type { Row } from "@/data/schema";
import { outstanding, cleanMoney } from "./money";

/** How much of each expense you'll get back: transaction id → its reimbursement's amount. */
export type ReimbursedByTx = ReadonlyMap<string, number>;

/** Every reimbursement entry linked to an expense, settled or archived ones included (they still aren't spending). */
export function reimbursedByTx(receivables: Pick<Row<"receivables">, "transactionId" | "amount">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of receivables) if (r.transactionId) out.set(r.transactionId, cleanMoney((out.get(r.transactionId) ?? 0) + r.amount));
  return out;
}

/**
 * The single rule for what an entry adds to spending: an expense counts in full, less the part
 * you'll get back (a split bill counts only your share). Income and transfers are never spending.
 * An expense flagged as paid back whose entry isn't in `reimbursed` counts as nothing.
 */
export function spendingAmount(t: Pick<Row<"transactions">, "id" | "type" | "amount" | "reimbursable">, reimbursed: ReimbursedByTx): number {
  if (t.type !== "expense") return 0;
  const back = reimbursed.get(t.id);
  if (back === undefined) return t.reimbursable ? 0 : t.amount;
  return Math.max(0, cleanMoney(t.amount - back));
}

/** Total spending from `from` to `to` (inclusive "YYYY-MM-DD" dates). */
export function spentBetween(txs: Row<"transactions">[], from: string, to: string, reimbursed: ReimbursedByTx): number {
  return cleanMoney(txs.reduce((s, t) => (t.date >= from && t.date <= to ? s + spendingAmount(t, reimbursed) : s), 0));
}

/** Spending per category for a "YYYY-MM" month. A category whose spending is all paid back is left out. */
export function monthSpendByCategory(
  txs: Row<"transactions">[],
  month: string,
  reimbursed: ReimbursedByTx,
): Map<string | null, number> {
  const out = new Map<string | null, number>();
  for (const t of txs) {
    const spent = t.date.startsWith(month) ? spendingAmount(t, reimbursed) : 0;
    if (spent > 0) out.set(t.moneyCategoryId, cleanMoney((out.get(t.moneyCategoryId) ?? 0) + spent));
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
  return cleanMoney(total);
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
