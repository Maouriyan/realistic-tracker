import type { Row } from "@/data/schema";
import type { DateStr } from "@/lib/dates";
import { cleanMoney } from "@/domain/money";

type Balance = Pick<Row<"dailyBalances">, "date" | "amount">;

export interface BalanceCheck {
  today?: number;
  previous?: { date: DateStr; amount: number };
  spent?: number;
  received?: number;
  unlogged?: number;
}

/**
 * What the balance says about `date`: spent (or received) since the nearest earlier day that has
 * an entry, and how much of the spending was not logged as expenses.
 */
export function balanceCheck(balances: Balance[], date: DateStr, loggedExpense: number): BalanceCheck {
  const todayEntry = balances.find((b) => b.date === date);
  if (!todayEntry) return {};
  const today = cleanMoney(todayEntry.amount);
  let prev: Balance | undefined;
  for (const b of balances) {
    if (b.date < date && (!prev || b.date > prev.date)) prev = b;
  }
  if (!prev) return { today };
  const previous = { date: prev.date, amount: cleanMoney(prev.amount) };
  const diff = cleanMoney(previous.amount - today);
  if (diff >= 0) return { today, previous, spent: diff, unlogged: cleanMoney(Math.max(0, diff - loggedExpense)) };
  return { today, previous, received: cleanMoney(-diff) };
}

export function currentBalance(balances: Balance[]): { date: DateStr; amount: number } | undefined {
  let latest: Balance | undefined;
  for (const b of balances) if (!latest || b.date > latest.date) latest = b;
  return latest && { date: latest.date, amount: cleanMoney(latest.amount) };
}

/** Every expense that left an account counts as logged, including ones to be paid back. */
export function loggedExpense(txs: Pick<Row<"transactions">, "type" | "amount">[]): number {
  return cleanMoney(txs.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0));
}
