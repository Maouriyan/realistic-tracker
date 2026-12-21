import { Check, Minus, Plus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/common/EmptyState";
import { useAdapter, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { bumpHabit, setHabitCount } from "@/data/repo/day";
import type { Row } from "@/data/schema";
import { isDone } from "@/domain/habits";
import type { DateStr } from "@/lib/dates";
import { cn } from "@/lib/utils";

const stepBtn =
  "inline-flex h-10 w-10 items-center justify-center rounded-md border border-input bg-background hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

function counterText(h: Row<"habits">, count: number): string {
  if (h.kind === "avoid") return count === 0 ? "Clean" : `${count} ${count === 1 ? "slip" : "slips"}`;
  return `${count} / ${h.target}${h.unit ? ` ${h.unit}` : ""}`;
}

function HabitRow({ habit, count, onSet, onBump }: { habit: Row<"habits">; count: number; onSet: (n: number) => void; onBump: (delta: number) => void }) {
  const done = isDone(habit, count);
  const toggle = habit.kind === "build" && habit.target === 1;
  return (
    <li className="flex items-center justify-between gap-3">
      <span className={cn("min-w-0 flex-1 truncate text-sm", done && "text-muted-foreground")}>{habit.label}</span>
      {toggle ? (
        <button
          type="button"
          aria-label={habit.label}
          aria-pressed={done}
          onClick={() => onSet(done ? 0 : 1)}
          className={cn(
            "inline-flex h-10 w-10 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            done ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:bg-accent",
          )}
        >
          {done && <Check className="h-5 w-5" />}
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <button type="button" className={stepBtn} aria-label={`Decrease ${habit.label}`} disabled={count === 0} onClick={() => onBump(-1)}>
            <Minus className="h-4 w-4" />
          </button>
          <span
            className={cn("min-w-20 text-center text-sm tabular-nums", done && habit.kind === "build" && "font-medium text-primary")}
            aria-live="polite"
          >
            {counterText(habit, count)}
          </span>
          <button type="button" className={stepBtn} aria-label={`Increase ${habit.label}`} onClick={() => onBump(1)}>
            <Plus className="h-4 w-4" />
          </button>
        </div>
      )}
    </li>
  );
}

export function HabitList({ date }: { date: DateStr }) {
  const a = useAdapter();
  const { data: habits, isLoading } = useRows("habits");
  const { data: logs } = useRows("habitLogs", { eq: { date } });
  const counts = new Map(logs.map((l) => [l.habitId, l.count]));
  const active = habits.filter((h) => !h.archived).sort((x, y) => x.sortOrder - y.sortOrder);

  if (!isLoading && active.length === 0) {
    return (
      <EmptyState>
        No habits yet. <Link to="/settings" className="underline">Add some in Settings</Link>.
      </EmptyState>
    );
  }
  return (
    <ul className="space-y-2">
      {active.map((h) => (
        <HabitRow
          key={h.id}
          habit={h}
          count={counts.get(h.id) ?? 0}
          onSet={(n) => void runWrite("your habit", () => setHabitCount(a, date, h.id, n))}
          onBump={(d) => void runWrite("your habit", () => bumpHabit(a, date, h.id, d))}
        />
      ))}
    </ul>
  );
}
