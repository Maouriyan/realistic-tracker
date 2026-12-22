import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { hoursByCategory } from "@/domain/hours";
import { CHIP_TEXT, GRID_STROKE, TICK, type DateRange } from "./helpers";
import { Panel, RangePicker } from "./shared";

export function HoursReport({ range, onRange }: { range: DateRange; onRange: (r: DateRange) => void }) {
  const fmt = useFormatters();
  const { data: slots } = useRows("timeSlots", { range: { field: "date", from: range.from, to: range.to } });
  const { data: categories } = useRows("categories");
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = [...hoursByCategory(slots)]
    .map(([id, hours]) => ({ id, hours, label: byId.get(id)?.label ?? "Removed", color: byId.get(id)?.color ?? "#d1d5db" }))
    .sort((x, y) => y.hours - x.hours || x.label.localeCompare(y.label));
  const hoursText = (n: number) => `${fmt.number(n, 1)} h`;

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={onRange} />
      <Panel title="Hours by category">
        {totals.length === 0 ? (
          <EmptyState>Nothing logged in this range. Fill in your hours on the Day page, or pick another range.</EmptyState>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="h-64" role="img" aria-label="Pie chart of hours by category">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={totals} dataKey="hours" nameKey="label" outerRadius="85%">
                      {/* Recharts forces role="img" on every slice, so each one needs its own name. */}
                      {totals.map((t) => <Cell key={t.id} fill={t.color} aria-label={`${t.label}: ${hoursText(t.hours)}`} />)}
                    </Pie>
                    <Tooltip formatter={(v) => hoursText(Number(v))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="h-64" role="img" aria-label="Bar chart of hours by category">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={totals}>
                    <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                    <XAxis dataKey="label" tick={TICK} interval={0} angle={-35} textAnchor="end" height={80} />
                    <YAxis tick={TICK} width={36} />
                    <Tooltip formatter={(v) => hoursText(Number(v))} />
                    <Bar dataKey="hours" name="Hours">
                      {totals.map((t) => <Cell key={t.id} fill={t.color} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <ul aria-label="Hours by category" className="flex flex-wrap gap-1">
              {totals.map((t) => (
                <li key={t.id} className={`rounded-full px-2 py-0.5 text-xs ${CHIP_TEXT}`} style={{ backgroundColor: t.color }}>
                  {t.label} · {hoursText(t.hours)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}
