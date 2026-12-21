import { EmptyState } from "@/components/common/EmptyState";
import { Progress } from "@/components/ui/progress";
import { useFormatters, useRows } from "@/data/hooks";
import { budgetProgress, monthSpendByCategory, reimbursedByTx, waitingToBePaidBack } from "@/domain/budget";
import { cleanMoney } from "@/domain/money";
import { monthRange } from "./month";

/** Budgets, income vs expense and "Waiting to be paid back" for one "YYYY-MM" month. */
export function Budgets({ month }: { month: string }) {
  const fmt = useFormatters();
  const { from, to } = monthRange(month);
  const { data: txs } = useRows("transactions", { range: { field: "date", from, to } });
  const { data: categories } = useRows("moneyCategories");
  const { data: receivables } = useRows("receivables");
  const { data: payments } = useRows("receivablePayments");

  const spend = monthSpendByCategory(txs, month, reimbursedByTx(receivables));
  const expenses = cleanMoney([...spend.values()].reduce((s, v) => s + v, 0));
  const income = cleanMoney(txs.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0));
  const waiting = waitingToBePaidBack(txs, receivables, payments);
  const names = new Map(categories.map((c) => [c.id, c.label]));
  const rows = budgetProgress(categories.filter((c) => c.kind === "expense" && !c.archived), spend);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <span>Income: {fmt.money(income)}</span>
        <span>Expenses: {fmt.money(expenses)}</span>
        <span className="col-span-2 font-medium">Waiting to be paid back: {fmt.money(waiting)}</span>
      </div>
      {rows.length === 0 ? (
        <EmptyState>No budgets yet. Set a monthly budget on an expense category in Settings to see progress here.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const over = r.spent > r.budget;
            const percent = Number.isFinite(r.ratio) ? Math.round(r.ratio * 100) : null;
            return (
              <li key={r.categoryId} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{names.get(r.categoryId)}</span>
                  <span className="text-muted-foreground">
                    {fmt.money(r.spent)} of {fmt.money(r.budget)}
                    {percent !== null && <> · <span>{percent}%</span></>}
                  </span>
                </div>
                <Progress
                  aria-label={`${names.get(r.categoryId)} budget`}
                  value={percent === null ? 100 : Math.min(100, percent)}
                  className={over ? "bg-destructive/20 [&>div]:bg-destructive" : undefined}
                />
                {over && <p className="text-xs text-destructive">Over by {fmt.money(cleanMoney(r.spent - r.budget))}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
