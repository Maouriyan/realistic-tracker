import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { monthSpendByCategory, reimbursedByTx, spentBetween, waitingToBePaidBack } from "@/domain/budget";
import { monthRange } from "@/pages/Money/month";
import { CHIP_TEXT, GRID_STROKE, LINE_COLOR, TICK, shiftMonth } from "./helpers";
import { Panel, Stepper } from "./shared";
import { useToday } from "@/lib/useToday";

export function SpendingReport() {
  const fmt = useFormatters();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const windowFrom = monthRange(shiftMonth(month, -11)).from;
  const windowTo = monthRange(month).to;
  // One 12-month window serves both charts and the "waiting" figure.
  const { data: txs } = useRows("transactions", { range: { field: "date", from: windowFrom, to: windowTo } });
  const { data: receivables } = useRows("receivables", { range: { field: "date", from: windowFrom, to: windowTo } });
  const { data: payments } = useRows("receivablePayments", {
    range: { field: "date", from: windowFrom, to: windowTo > today ? windowTo : today },
  });
  const { data: categories } = useRows("moneyCategories");

  const back = reimbursedByTx(receivables);
  const byCategory = [...monthSpendByCategory(txs, month, back)]
    .map(([id, amount]) => {
      const c = categories.find((x) => x.id === id);
      return { id: id ?? "none", label: c?.label ?? "Uncategorised", color: c?.color ?? "#d1d5db", amount };
    })
    .sort((x, y) => y.amount - x.amount);
  const byMonth = Array.from({ length: 12 }, (_, i) => {
    const m = shiftMonth(month, i - 11);
    const { from, to } = monthRange(m);
    return { month: m, amount: spentBetween(txs, from, to, back) };
  });
  const waiting = waitingToBePaidBack(txs.filter((t) => t.reimbursable), receivables, payments);

  return (
    <div className="space-y-4">
      <Stepper what="month" label={fmt.monthYear(`${month}-01`)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />
      <div role="group" aria-label="Waiting to be paid back" className="rounded-lg border border-primary bg-primary/5 p-3">
        <p className="text-xs text-muted-foreground">Waiting to be paid back</p>
        <p className="text-lg font-semibold tabular-nums">{fmt.money(waiting)}</p>
        <p className="text-xs text-muted-foreground">
          What you're owed back for expenses in the 12 months to {fmt.monthYear(`${month}-01`)}, not yet repaid. The part you get back is never counted as spending; for a split bill only your share is.
        </p>
      </div>
      <Panel title="Spending by category">
        {byCategory.length === 0 ? (
          <EmptyState>No spending in {fmt.monthYear(`${month}-01`)}. Add expenses on the Money page.</EmptyState>
        ) : (
          <>
            <div className="h-56" role="img" aria-label="Bar chart of spending by category">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byCategory}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={TICK} interval={0} angle={-35} textAnchor="end" height={80} />
                  <YAxis tick={TICK} width={64} tickFormatter={(v: number) => fmt.money(v)} />
                  <Tooltip formatter={(v) => fmt.money(Number(v))} />
                  <Bar dataKey="amount" name="Spent">
                    {byCategory.map((c) => <Cell key={c.id} fill={c.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul aria-label="Spending by category" className="flex flex-wrap gap-1">
              {byCategory.map((c) => (
                <li key={c.id} className={`rounded-full px-2 py-0.5 text-xs ${CHIP_TEXT}`} style={{ backgroundColor: c.color }}>
                  {c.label} · {fmt.money(c.amount)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <Panel title="Spending by month">
        <div className="h-56" role="img" aria-label="Bar chart of spending in each of the last 12 months">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byMonth}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="month" tick={TICK} tickFormatter={(m: string) => fmt.monthShort(`${m}-01`)} />
              <YAxis tick={TICK} width={64} tickFormatter={(v: number) => fmt.money(v)} />
              <Tooltip labelFormatter={(m) => fmt.monthYear(`${m}-01`)} formatter={(v) => fmt.money(Number(v))} />
              <Bar dataKey="amount" name="Spent" fill={LINE_COLOR} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>
  );
}
