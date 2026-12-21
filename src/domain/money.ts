import type { AccountKind, Row } from "@/data/schema";

/** Round to 2 decimals so repeated adds never drift (0.1 + 0.2). */
export const round2 = (x: number): number => Math.round(x * 100) / 100 + 0; // + 0 turns -0 into 0

export const isLiability = (kind: AccountKind): boolean => kind === "credit_card";

export type Direction = "out" | "in";

/**
 * The single place that decides a balance's sign: money leaving an asset lowers it, but money
 * "leaving" a credit card (spending on it) raises what is owed. Money arriving does the opposite.
 */
export function flowDelta(kind: AccountKind, direction: Direction, amount: number): number {
  const sign = (direction === "out" ? -1 : 1) * (isLiability(kind) ? -1 : 1);
  return round2(sign * amount);
}

export interface BalanceDelta {
  accountId: string;
  delta: number;
}

export function balanceDeltas(
  tx: Pick<Row<"transactions">, "type" | "amount" | "accountId" | "toAccountId">,
  kinds: Map<string, AccountKind>,
): BalanceDelta[] {
  const flow = (accountId: string | null, direction: Direction): BalanceDelta[] => {
    if (!accountId) return [];
    const kind = kinds.get(accountId);
    if (!kind) throw new Error(`Unknown account ${accountId}`);
    return [{ accountId, delta: flowDelta(kind, direction, tx.amount) }];
  };
  switch (tx.type) {
    case "expense":
      return flow(tx.accountId, "out");
    case "income":
      return flow(tx.accountId, "in");
    case "transfer":
      return [...flow(tx.accountId, "out"), ...flow(tx.toAccountId, "in")];
  }
}

export function totalsByKind(accounts: Row<"accounts">[]): Record<AccountKind, number> {
  const out: Record<AccountKind, number> = { bank: 0, cash: 0, savings: 0, credit_card: 0 };
  for (const a of accounts) out[a.kind] = round2(out[a.kind] + a.balance);
  return out;
}

/** Assets + outstanding owed to me − card balances. Archived accounts count until zeroed. */
export function netWorth(accounts: Row<"accounts">[], outstandingOwed: number): number {
  const t = totalsByKind(accounts);
  return round2(t.bank + t.cash + t.savings + outstandingOwed - t.credit_card);
}

/** bank + cash + savings, non-archived. */
export function cashOnHand(accounts: Row<"accounts">[]): number {
  return round2(
    accounts.filter((a) => !a.archived && !isLiability(a.kind)).reduce((s, a) => s + a.balance, 0),
  );
}

export function outstanding(r: Row<"receivables">, payments: Row<"receivablePayments">[]): number {
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  return Math.max(0, round2(r.amount - paid));
}

export function receivableStatus(
  r: Row<"receivables">,
  payments: Row<"receivablePayments">[],
  today: string,
): "open" | "partly" | "settled" | "overdue" {
  if (outstanding(r, payments) === 0) return "settled";
  if (r.dueDate && r.dueDate < today) return "overdue";
  return payments.length > 0 ? "partly" : "open";
}
