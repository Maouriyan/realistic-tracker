import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { balanceCheck, currentBalance, loggedExpense } from "@/domain/dailyBalance";
import { useToday } from "@/lib/useToday";

export function Balance() {
  const fmt = useFormatters();
  const today = useToday();
  const { data: balances } = useRows("dailyBalances");
  const { data: transactions } = useRows("transactions", { eq: { date: today } });
  const current = currentBalance(balances);

  if (!current) return <EmptyState>No balance noted yet. Note your balance on the Day page.</EmptyState>;

  const logged = loggedExpense(transactions);
  const check = balanceCheck(balances, today, logged);
  return (
    <div className="flex h-full flex-col justify-center gap-1">
      <p className="text-3xl font-semibold leading-tight tracking-tight tabular-nums">{fmt.money(current.amount)}</p>
      <p className="text-xs text-muted-foreground">as of {fmt.date(current.date, "short")}</p>
      {check.spent !== undefined && (
        <p className="text-xs text-muted-foreground">
          Spent today: {fmt.money(check.spent)} · Logged: {fmt.money(logged)}
          {check.unlogged ? ` · Unlogged: ${fmt.money(check.unlogged)}` : ""}
        </p>
      )}
      {check.received !== undefined && <p className="text-xs text-muted-foreground">+ received {fmt.money(check.received)}</p>}
      {check.today === undefined && <p className="text-xs text-muted-foreground">Nothing noted for today yet.</p>}
    </div>
  );
}
