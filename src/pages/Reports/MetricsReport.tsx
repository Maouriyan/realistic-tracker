import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import type { Row } from "@/data/schema";
import { sleepMinutes } from "@/domain/sleep";
import { addDays, datesBetween } from "@/lib/dates";
import { GRID_STROKE, LINE_COLOR, TICK, type DateRange } from "./helpers";
import { Panel, RangePicker } from "./shared";

function LineCard({ title, points, decimals, unit }: { title: string; points: { date: string; value: number }[]; decimals: number; unit: string }) {
  const fmt = useFormatters();
  const text = (n: number) => `${fmt.number(n, decimals)}${unit ? ` ${unit}` : ""}`;
  return (
    <Panel title={title}>
      <div className="h-56" role="img" aria-label={`Line chart: ${title}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points}>
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis dataKey="date" tick={TICK} tickFormatter={(d: string) => fmt.date(d, "short")} minTickGap={24} />
            <YAxis tick={TICK} width={44} domain={["auto", "auto"]} tickFormatter={(v: number) => fmt.number(v, decimals)} />
            <Tooltip labelFormatter={(d) => fmt.date(String(d), "long")} formatter={(v) => text(Number(v))} />
            <Line type="monotone" dataKey="value" name={title} stroke={LINE_COLOR} strokeWidth={2} dot={points.length < 40} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

/** Sleep hours per day, from the sleep categories' half-hours (see domain/sleep). */
function sleepPoints(range: DateRange, slots: Row<"timeSlots">[], sleepIds: Set<string>) {
  const byDate = new Map<string, Row<"timeSlots">[]>();
  for (const s of slots) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  const out: { date: string; value: number }[] = [];
  for (const date of datesBetween(range.from, range.to)) {
    const window = [...(byDate.get(addDays(date, -1)) ?? []), ...(byDate.get(date) ?? [])];
    const minutes = sleepMinutes(date, window, sleepIds);
    if (minutes > 0) out.push({ date, value: minutes / 60 });
  }
  return out;
}

export function MetricsReport({ range, onRange }: { range: DateRange; onRange: (r: DateRange) => void }) {
  const { data: logs } = useRows("metricLogs", { range: { field: "date", from: range.from, to: range.to } });
  // Sleep for a date starts at 18:00 the evening before, so read one extra day.
  const { data: slots } = useRows("timeSlots", { range: { field: "date", from: addDays(range.from, -1), to: range.to } });
  const { data: metrics } = useRows("metrics");
  const { data: categories } = useRows("categories");

  const sleepIds = new Set(categories.filter((c) => c.countsAsSleep).map((c) => c.id));
  const sleep = sleepPoints(range, slots, sleepIds);
  const cards = [...metrics]
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .map((m) => ({
      metric: m,
      points: logs.filter((l) => l.metricId === m.id).map((l) => ({ date: l.date, value: l.value })),
    }))
    .filter((c) => c.points.length > 0);

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={onRange} />
      {cards.length === 0 && sleep.length === 0 && (
        <EmptyState>No numbers or sleep in this range. Add them on the Day page, or pick another range.</EmptyState>
      )}
      {sleep.length > 0 && <LineCard title="Sleep" points={sleep} decimals={1} unit="h" />}
      {cards.map(({ metric, points }) => (
        <LineCard key={metric.id} title={metric.label} points={points} decimals={metric.decimals} unit={metric.unit} />
      ))}
    </div>
  );
}
