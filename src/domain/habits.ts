import type { Row } from "@/data/schema";
import { datesBetween, toDateStr, type DateStr } from "@/lib/dates";

type HabitLike = Pick<Row<"habits">, "kind" | "target" | "createdAt">;

export function isDone(habit: Pick<Row<"habits">, "kind" | "target">, count: number): boolean {
  return habit.kind === "avoid" ? count === 0 : count >= habit.target;
}

/**
 * The habit's first counted day: the earlier of the local date it was created and its first
 * logged day, so days backfilled before the habit was added (or before onboarding) count.
 */
export function habitStartDate(habit: Pick<Row<"habits">, "createdAt">, firstLogDate?: DateStr | null): DateStr {
  const created = toDateStr(new Date(habit.createdAt));
  return firstLogDate && firstLogDate < created ? firstLogDate : created;
}

/** Each habit's earliest logged day among `logs`. */
export function firstLogDates(logs: Pick<Row<"habitLogs">, "date" | "habitId">[]): Map<string, DateStr> {
  const out = new Map<string, DateStr>();
  for (const l of logs) {
    const seen = out.get(l.habitId);
    if (!seen || l.date < seen) out.set(l.habitId, l.date);
  }
  return out;
}

const earliest = (dates: Iterable<DateStr>): DateStr | null => {
  let min: DateStr | null = null;
  for (const d of dates) if (min === null || d < min) min = d;
  return min;
};

/**
 * Run lengths of consecutive done days from the habit's start (see habitStartDate) through `today`.
 * `countsByDate` should hold every log of the habit up to today, so the start is known.
 * Today is special when not done: for a build habit it is still pending (neither counted nor
 * breaking); for an avoid habit a slip today breaks the streak.
 */
export function streaks(
  habit: HabitLike,
  countsByDate: Map<DateStr, number>,
  today: DateStr,
): { current: number; best: number } {
  const start = habitStartDate(habit, earliest(countsByDate.keys()));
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

/**
 * One row per day of `month`. `firstLogs` is each habit's first logged day overall (firstLogDates
 * over all its logs), so a habit backfilled in an earlier month starts there.
 */
export function monthGrid(
  habits: (HabitLike & { id: string })[],
  logs: Pick<Row<"habitLogs">, "date" | "habitId" | "count">[],
  month: string, // "YYYY-MM"
  today: DateStr,
  firstLogs: Map<string, DateStr>,
): { date: DateStr; byHabit: Record<string, boolean | null> }[] {
  const counts = new Map<string, number>();
  for (const l of logs) counts.set(`${l.date}|${l.habitId}`, l.count);
  const [y, m] = month.split("-").map(Number);
  const first = `${month}-01`;
  const last = toDateStr(new Date(y, m, 0));
  const inMonth = firstLogDates(logs);
  const starts = new Map(
    habits.map((h) => [h.id, habitStartDate(h, earliest([firstLogs.get(h.id), inMonth.get(h.id)].filter((d) => d !== undefined)))]),
  );
  return datesBetween(first, last).map((date) => {
    const byHabit: Record<string, boolean | null> = {};
    for (const h of habits) {
      byHabit[h.id] =
        date < starts.get(h.id)! || date > today ? null : isDone(h, counts.get(`${date}|${h.id}`) ?? 0);
    }
    return { date, byHabit };
  });
}
