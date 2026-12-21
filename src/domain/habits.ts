import type { Row } from "@/data/schema";
import { datesBetween, toDateStr, type DateStr } from "@/lib/dates";

type HabitLike = Pick<Row<"habits">, "kind" | "target" | "createdAt">;

export function isDone(habit: Pick<Row<"habits">, "kind" | "target">, count: number): boolean {
  return habit.kind === "avoid" ? count === 0 : count >= habit.target;
}

/** The habit's first counted day: the local date it was created. */
const startDate = (habit: Pick<Row<"habits">, "createdAt">): DateStr => toDateStr(new Date(habit.createdAt));

/**
 * Run lengths of consecutive done days from the habit's start through `today`.
 * Today is special when not done: for a build habit it is still pending (neither counted nor
 * breaking); for an avoid habit a slip today breaks the streak.
 */
export function streaks(
  habit: HabitLike,
  countsByDate: Map<DateStr, number>,
  today: DateStr,
): { current: number; best: number } {
  const start = startDate(habit);
  if (today < start) return { current: 0, best: 0 };
  let run = 0;
  let best = 0;
  for (const date of datesBetween(start, today)) {
    if (isDone(habit, countsByDate.get(date) ?? 0)) {
      run += 1;
      best = Math.max(best, run);
    } else if (date === today && habit.kind === "build") {
      // pending today: keep the run counted back from yesterday
    } else {
      run = 0;
    }
  }
  return { current: run, best };
}

export function monthGrid(
  habits: (HabitLike & { id: string })[],
  logs: Pick<Row<"habitLogs">, "date" | "habitId" | "count">[],
  month: string, // "YYYY-MM"
  today: DateStr,
): { date: DateStr; byHabit: Record<string, boolean | null> }[] {
  const counts = new Map<string, number>();
  for (const l of logs) counts.set(`${l.date}|${l.habitId}`, l.count);
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const last = toDateStr(new Date(y, m, 0));
  const starts = new Map(habits.map((h) => [h.id, startDate(h)]));
  return datesBetween(first, last).map((date) => {
    const byHabit: Record<string, boolean | null> = {};
    for (const h of habits) {
      byHabit[h.id] =
        date < starts.get(h.id)! || date > today ? null : isDone(h, counts.get(`${date}|${h.id}`) ?? 0);
    }
    return { date, byHabit };
  });
}
