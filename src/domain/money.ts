import type { AccountKind, Row } from "@/data/schema";

/**
 * Clears float drift from sums of stored amounts (0.1 + 0.2 → 0.3) without dropping real digits,
 * so it is right for any currency. Amounts are rounded to the currency's minor units when written
 * (see roundToMinor); sums of those only need this.
 */
export const cleanMoney = (x: number): number => Math.round(x * 1e6) / 1e6 + 0; // + 0 turns -0 into 0

const minorCache = new Map<string, number>();
/** How many decimals the currency uses (JPY 0, USD 2, KWD 3), from Intl; 2 when unknown. */
export function minorDigits(currency: string | null | undefined): number {
  if (!currency) return 2;
  let d = minorCache.get(currency);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
    } catch {
      d = 2;
    }
    if (!Number.isInteger(d) || d! < 0 || d! > 6) d = 2;
    minorCache.set(currency, d!);
  }
  return d!;
}

/** Rounds half away from zero to `digits` decimals; the exponent form avoids 1.005 → 1.00. */
export function roundToMinor(x: number, digits: number): number {
  const r = Number(`${Math.round(Number(`${Math.abs(x)}e${digits}`))}e-${digits}`);
  return (x < 0 ? -r : r) + 0;
}

export const isLiability = (kind: AccountKind): boolean => kind === "credit_card";

export type Direction = "out" | "in";

/**
 * The single place that decides a balance's sign: money leaving an asset lowers it, but money
 * "leaving" a credit card (spending on it) raises what is owed. Money arriving does the opposite.
 */
export function flowDelta(kind: AccountKind, direction: Direction, amount: number): number {
  const sign = (direction === "out" ? -1 : 1) * (isLiability(kind) ? -1 : 1);
  return cleanMoney(sign * amount);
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
  for (const a of accounts) out[a.kind] = cleanMoney(out[a.kind] + a.balance);
  return out;
}

/** Assets + outstanding owed to me − card balances, over the accounts in use (archived ones left out). */
export function netWorth(accounts: Row<"accounts">[], outstandingOwed: number): number {
  const t = totalsByKind(accounts.filter((a) => !a.archived));
  return cleanMoney(t.bank + t.cash + t.savings + outstandingOwed - t.credit_card);
}

/** bank + cash + savings, non-archived. */
export function cashOnHand(accounts: Row<"accounts">[]): number {
  return cleanMoney(
    accounts.filter((a) => !a.archived && !isLiability(a.kind)).reduce((s, a) => s + a.balance, 0),
  );
}

export function outstanding(r: Row<"receivables">, payments: Row<"receivablePayments">[]): number {
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  return Math.max(0, cleanMoney(r.amount - paid));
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
