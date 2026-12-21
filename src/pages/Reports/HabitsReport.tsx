import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { monthGrid, streaks } from "@/domain/habits";
import { toDateStr } from "@/lib/dates";
import { monthRange } from "@/pages/Money/month";
import { shiftMonth } from "./helpers";
import { Panel, Stepper } from "./shared";

export function HabitsReport() {
  const fmt = useFormatters();
  const today = toDateStr(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const { from, to } = monthRange(month);
  const { data: allHabits } = useRows("habits");
  const habits = allHabits.filter((h) => !h.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const { data: monthLogs } = useRows("habitLogs", { range: { field: "date", from, to } });
  // A streak counts from the habit's first day, so read from the earliest one up to today.
  const firstDay = habits.reduce((min, h) => { const d = toDateStr(new Date(h.createdAt)); return d < min ? d : min; }, today);
  const { data: streakLogs } = useRows("habitLogs", { range: { field: "date", from: firstDay, to: today } });

  if (habits.length === 0) return <EmptyState>No habits yet. Add some in Settings to see them here.</EmptyState>;

  const grid = monthGrid(habits, monthLogs, month, today);
  const counts = new Map<string, Map<string, number>>();
  for (const l of streakLogs) {
    const m = counts.get(l.habitId) ?? new Map<string, number>();
    m.set(l.date, l.count);
    counts.set(l.habitId, m);
  }

  return (
    <div className="space-y-4">
      <Panel title="Month grid">
        <Stepper what="month" label={fmt.monthYear(from)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />
        <div className="overflow-x-auto">
          <table aria-label={`Habits in ${fmt.monthYear(from)}`} className="border-separate border-spacing-0.5 text-xs">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 bg-card pr-2 text-left font-medium">Habit</th>
                {grid.map((d) => <th key={d.date} scope="col" className="min-w-6 text-center font-normal text-muted-foreground">{fmt.dayOfMonth(d.date)}</th>)}
              </tr>
            </thead>
            <tbody>
              {habits.map((h) => (
                <tr key={h.id}>
                  <th scope="row" className="sticky left-0 whitespace-nowrap bg-card pr-2 text-left font-normal">{h.label}</th>
                  {grid.map((d) => {
                    const v = d.byHabit[h.id];
                    return (
                      <td
                        key={d.date}
                        title={`${h.label}, ${fmt.date(d.date, "short")}: ${v === null ? "not tracked" : v ? "done" : "not done"}`}
                        className={`h-6 min-w-6 rounded-sm text-center ${v ? "bg-primary text-primary-foreground" : v === false ? "bg-muted" : ""}`}
                      >
                        {v ? "✓" : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Streaks">
        <table aria-label="Habit streaks" className="w-full max-w-md text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-1 font-medium">Habit</th>
              <th scope="col" className="py-1 text-right font-medium">Current</th>
              <th scope="col" className="py-1 text-right font-medium">Best</th>
            </tr>
          </thead>
          <tbody>
            {habits.map((h) => {
              const s = streaks(h, counts.get(h.id) ?? new Map(), today);
              return (
                <tr key={h.id} className="border-t">
                  <th scope="row" className="py-1 text-left font-normal">{h.label}</th>
                  <td className="py-1 text-right tabular-nums">{fmt.number(s.current, 0)} d</td>
                  <td className="py-1 text-right tabular-nums">{fmt.number(s.best, 0)} d</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
