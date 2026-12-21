import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/common/EmptyState";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { setMetric } from "@/data/repo/day";
import type { DateStr } from "@/lib/dates";
import { NumberField } from "./NumberField";

export function Numbers({ date }: { date: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: metrics, isLoading } = useRows("metrics");
  const { data: logs } = useRows("metricLogs", { eq: { date } });
  const values = new Map(logs.map((l) => [l.metricId, l.value]));
  const active = metrics.filter((m) => !m.archived).sort((x, y) => x.sortOrder - y.sortOrder);

  if (!isLoading && active.length === 0) {
    return (
      <EmptyState>
        No numbers to track yet. <Link to="/settings" className="underline">Add some in Settings</Link>.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-2">
      {active.map((m) => (
        <li key={m.id} className="flex items-center justify-between gap-3">
          <span className="min-w-0 flex-1 truncate text-sm">{m.label}</span>
          <div className="flex items-center gap-2">
            <NumberField
              label={m.label}
              className="h-10 w-28 text-right"
              value={values.get(m.id) ?? null}
              format={(n) => fmt.number(n, m.decimals)}
              onCommit={async (v) => (await runWrite(m.label, async () => { await setMetric(a, date, m.id, v); return true; })) === true}
            />
            <span className="w-12 text-xs text-muted-foreground">{m.unit}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
