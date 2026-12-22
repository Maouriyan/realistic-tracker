import { Flame, Moon } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { streaks } from "@/domain/habits";
import { formatDuration, sleepMinutes } from "@/domain/sleep";
import { addDays } from "@/lib/dates";
import { useToday } from "@/lib/useToday";

const TOP = 5;

export function HabitStreaks() {
  const fmt = useFormatters();
  const today = useToday();
  const { data: allHabits } = useRows("habits");
  const habits = allHabits.filter((h) => !h.archived);
  // A habit starts on the earlier of its creation day and its first log (backfilled days count),
  // so read every log up to today.
  const { data: logs } = useRows("habitLogs", { range: { field: "date", from: "0000-01-01", to: today } });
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
    <div className="flex h-full flex-col gap-2">
      {ranked.length === 0 ? (
        <EmptyState>No habits yet. Add habits in Settings to see your streaks.</EmptyState>
      ) : (
        <ul className="divide-y text-sm">
          {ranked.map(({ habit, current }) => (
            <li key={habit.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="truncate">{habit.label}</span>
              <span className={`flex shrink-0 items-center gap-1 tabular-nums ${current > 0 ? "text-foreground" : "text-muted-foreground"}`}>
                <Flame aria-hidden className={`h-3.5 w-3.5 ${current > 0 ? "text-orange-500" : "opacity-40"}`} />
                <span>{fmt.number(current, 0)} {current === 1 ? "day" : "days"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto flex items-center gap-1.5 border-t pt-2 text-sm text-muted-foreground">
        <Moon aria-hidden className="h-3.5 w-3.5" />
        Sleep last night: {minutes > 0 ? formatDuration(minutes) : "not logged"}
      </p>
    </div>
  );
}
