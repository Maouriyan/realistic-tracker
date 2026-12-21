import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { streaks } from "@/domain/habits";
import { formatDuration, sleepMinutes } from "@/domain/sleep";
import { addDays, toDateStr } from "@/lib/dates";

const TOP = 5;

export function HabitStreaks() {
  const fmt = useFormatters();
  const today = toDateStr(new Date());
  const { data: allHabits } = useRows("habits");
  const habits = allHabits.filter((h) => !h.archived);
  // Streaks count from each habit's creation day, so nothing earlier than the oldest habit is needed.
  const from = habits.map((h) => toDateStr(new Date(h.createdAt))).sort()[0] ?? today;
  const { data: logs } = useRows("habitLogs", { range: { field: "date", from, to: today } });
  const { data: slotsToday } = useRows("timeSlots", { eq: { date: today } });
  const { data: slotsBefore } = useRows("timeSlots", { eq: { date: addDays(today, -1) } });
  const { data: categories } = useRows("categories");

  const counts = new Map<string, Map<string, number>>();
  for (const l of logs) {
    const m = counts.get(l.habitId) ?? new Map<string, number>();
    m.set(l.date, l.count);
    counts.set(l.habitId, m);
  }
  const ranked = habits
    .map((h) => ({ habit: h, current: streaks(h, counts.get(h.id) ?? new Map(), today).current }))
    .sort((x, y) => y.current - x.current || x.habit.sortOrder - y.habit.sortOrder)
    .slice(0, TOP);

  const sleepIds = new Set(categories.filter((c) => c.countsAsSleep).map((c) => c.id));
  const minutes = sleepMinutes(today, [...slotsBefore, ...slotsToday], sleepIds);

  return (
    <div className="space-y-2">
      {ranked.length === 0 ? (
        <EmptyState>No habits yet. Add habits in Settings to see your streaks.</EmptyState>
      ) : (
        <ul className="space-y-1 text-sm">
          {ranked.map(({ habit, current }) => (
            <li key={habit.id} className="flex justify-between gap-2">
              <span className="truncate">{habit.label}</span>
              <span className="tabular-nums text-muted-foreground">{fmt.number(current, 0)} {current === 1 ? "day" : "days"}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t pt-2 text-sm text-muted-foreground">
        Sleep last night: {minutes > 0 ? formatDuration(minutes) : "not logged"}
      </p>
    </div>
  );
}
