import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { balanceCheck, loggedExpense } from "@/domain/dailyBalance";
import { addDays } from "@/lib/dates";
import { GRID_STROKE, LINE_COLOR, TICK, type DateRange } from "./helpers";
import { Panel, RangePicker } from "./shared";

/** How far before the range to look for the earlier balance a day is compared with. */
const LOOKBACK_DAYS = 31;

export function BalanceReport({ range, onRange }: { range: DateRange; onRange: (r: DateRange) => void }) {
  const fmt = useFormatters();
  const { data: balances } = useRows("dailyBalances", {
    range: { field: "date", from: addDays(range.from, -LOOKBACK_DAYS), to: range.to },
  });
  const { data: txs } = useRows("transactions", { range: { field: "date", from: range.from, to: range.to } });

  const inRange = balances.filter((b) => b.date >= range.from).sort((x, y) => x.date.localeCompare(y.date));
  const line = inRange.map((b) => ({ date: b.date, balance: b.amount }));
  const bars = inRange.map((b) => {
    const logged = loggedExpense(txs.filter((t) => t.date === b.date));
    const check = balanceCheck(balances, b.date, logged);
    // A day the balance rose has no "spent by balance"; its bar is left out rather than drawn negative.
    return { date: b.date, byBalance: check.spent, logged };
  });

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={onRange} />
      {line.length === 0 ? (
        <EmptyState>No daily balance in this range. Note your total balance on the Day page once a day.</EmptyState>
      ) : (
        <>
          <Panel title="Daily balance">
            <div className="h-56" role="img" aria-label="Line chart of daily balance">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={line}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="date" tick={TICK} tickFormatter={(d: string) => fmt.date(d, "short")} minTickGap={24} />
                  <YAxis tick={TICK} width={64} domain={["auto", "auto"]} tickFormatter={(v: number) => fmt.money(v)} />
                  <Tooltip labelFormatter={(d) => fmt.date(String(d), "long")} formatter={(v) => fmt.money(Number(v))} />
                  <Line type="monotone" dataKey="balance" name="Balance" stroke={LINE_COLOR} strokeWidth={2} dot={line.length < 40} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
          <Panel title="Spent by balance vs logged">
            <div className="h-56" role="img" aria-label="Bar chart of spend by balance against logged spend">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bars}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="date" tick={TICK} tickFormatter={(d: string) => fmt.date(d, "short")} minTickGap={24} />
                  <YAxis tick={TICK} width={64} tickFormatter={(v: number) => fmt.money(v)} />
                  <Tooltip labelFormatter={(d) => fmt.date(String(d), "long")} formatter={(v) => fmt.money(Number(v))} />
                  <Legend />
                  <Bar dataKey="byBalance" name="Spent (by balance)" fill={LINE_COLOR} />
                  <Bar dataKey="logged" name="Logged expenses" fill="var(--chart-3)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
