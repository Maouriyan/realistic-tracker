import { EmptyState } from "@/components/common/EmptyState";
import { Progress } from "@/components/ui/progress";
import { useFormatters, useRows, useSettings } from "@/data/hooks";
import { budgetProgress, monthSpendByCategory, reimbursedByTx, spentBetween } from "@/domain/budget";
import { cleanMoney } from "@/domain/money";
import { addDays, weekStartOf } from "@/lib/dates";
import { monthRange } from "@/pages/Money/month";
import { useToday } from "@/lib/useToday";

export function Spending() {
  const fmt = useFormatters();
  const weekStartSetting = useSettings()?.weekStart ?? "mon";
  const today = useToday();
  const month = today.slice(0, 7);
  const weekFrom = weekStartOf(today, weekStartSetting);
  const weekTo = addDays(weekFrom, 6);
  const { from: monthFrom, to: monthTo } = monthRange(month);
  const { data: txs } = useRows("transactions", {
    range: { field: "date", from: weekFrom < monthFrom ? weekFrom : monthFrom, to: weekTo > monthTo ? weekTo : monthTo },
  });
  const { data: categories } = useRows("moneyCategories");
  const { data: receivables } = useRows("receivables");

  if (!txs.some((t) => t.type === "expense")) {
    return <EmptyState>No spending logged yet. Add an expense on the Day or Money page.</EmptyState>;
  }

  const back = reimbursedByTx(receivables);
  const spend = monthSpendByCategory(txs, month, back);
  const budgets = budgetProgress(categories.filter((c) => c.kind === "expense" && !c.archived), spend);
  const budget = cleanMoney(budgets.reduce((s, r) => s + r.budget, 0));
  const budgetSpent = cleanMoney(budgets.reduce((s, r) => s + r.spent, 0));
  const over = budgetSpent > budget;

  const rows: [string, number][] = [
    ["Today", spentBetween(txs, today, today, back)],
    ["This week", spentBetween(txs, weekFrom, weekTo, back)],
    ["This month", spentBetween(txs, monthFrom, monthTo, back)],
  ];
  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <dl className="flex justify-between gap-3">
        {rows.map(([label, value], i) => (
          <div key={label} className="min-w-0">
            <dt className="whitespace-nowrap text-xs text-muted-foreground">{label}</dt>
            <dd className={`whitespace-nowrap font-semibold tabular-nums ${i === 0 ? "text-lg" : "text-sm leading-7"}`}>{fmt.money(value)}</dd>
          </div>
        ))}
      </dl>
      {budgets.length > 0 && (
        <div className="space-y-1.5">
          <p className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>Monthly budgets</span>
            <span className={`tabular-nums ${over ? "text-destructive" : ""}`}>{fmt.money(budgetSpent)} of {fmt.money(budget)}</span>
          </p>
          <Progress
            aria-label="Month against budget"
            value={budget > 0 ? Math.min(100, Math.round((budgetSpent / budget) * 100)) : budgetSpent > 0 ? 100 : 0}
            className={over ? "h-1.5 bg-destructive/20 [&>div]:bg-destructive" : "h-1.5"}
          />
        </div>
      )}
    </div>
  );
}
