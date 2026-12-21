import { useState, type FormEvent } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/common/EmptyState";
import { useAdapter, useDerived, useFormatters, useRows, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { CATEGORY_TEXT } from "@/data/palette";
import {
  addWeekTask, deleteWeekTask, listWeekTasks, restoreWeekTask, toggleWeekTask, updateWeekTask,
} from "@/data/repo/week";
import type { Row } from "@/data/schema";
import { hoursByCategory } from "@/domain/hours";
import { addDays, toDateStr, weekStartOf, type DateStr } from "@/lib/dates";
import { useToday } from "@/lib/useToday";

function WeekTask({ task }: { task: Row<"weeklyTasks"> }) {
  const a = useAdapter();
  const remove = () => {
    let row: Row<"weeklyTasks"> | undefined;
    void runWrite("the task", async () => (row = await deleteWeekTask(a, task.id)), {
      success: "Task deleted",
      undo: async () => void (row && (await restoreWeekTask(a, row))),
    });
  };
  return (
    <li className="flex items-center gap-1">
      <span className="flex h-10 w-10 items-center justify-center">
        <Checkbox
          aria-label={`Done: ${task.text}`}
          checked={task.done}
          onCheckedChange={(v) => void runWrite("the task", () => toggleWeekTask(a, task.id, v === true))}
        />
      </span>
      <Input
        aria-label={`Task: ${task.text}`}
        key={task.text}
        defaultValue={task.text}
        className={`h-10 border-transparent shadow-none ${task.done ? "text-muted-foreground line-through" : ""}`}
        onBlur={(e) => {
          const text = e.target.value.trim();
          if (!text) e.target.value = task.text;
          else if (text !== task.text) void runWrite("the task", () => updateWeekTask(a, task.id, text));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Delete task ${task.text}`} onClick={remove}>
        <Trash2 />
      </Button>
    </li>
  );
}

function GroupColumn({ group, tasks, weekStart }: { group: Row<"weeklyTaskGroups">; tasks: Row<"weeklyTasks">[]; weekStart: DateStr }) {
  const a = useAdapter();
  const [text, setText] = useState("");
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await runWrite("the task", () => addWeekTask(a, weekStart, group.id, text))) setText("");
  };
  return (
    <section aria-label={group.label} className="space-y-2 rounded-lg border bg-card p-3 text-card-foreground">
      <h2 className="flex items-center gap-2 text-base font-medium">
        <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: group.color }} />
        {group.label}
      </h2>
      <form onSubmit={add}>
        <Input aria-label={`Add a task to ${group.label}`} className="h-10" placeholder="Add a task" value={text} onChange={(e) => setText(e.target.value)} />
      </form>
      <ul>{tasks.map((t) => <WeekTask key={t.id} task={t} />)}</ul>
    </section>
  );
}

function HoursSummary({ weekStart }: { weekStart: DateStr }) {
  const fmt = useFormatters();
  const cats = useRows("categories").data;
  const { data: slots } = useRows(
    "timeSlots", { range: { field: "date", from: weekStart, to: addDays(weekStart, 6) } }, [weekStart],
  );
  const hours = hoursByCategory(slots);
  const rows = cats.filter((c) => hours.has(c.id)).sort((x, y) => (hours.get(y.id) ?? 0) - (hours.get(x.id) ?? 0));
  const max = Math.max(0, ...rows.map((c) => hours.get(c.id) ?? 0));
  return (
    <section aria-label="Hours this week" className="space-y-2 rounded-lg border bg-card p-4 text-card-foreground">
      <h2 className="text-base font-medium">Hours this week</h2>
      {rows.length === 0 ? (
        <EmptyState>No hours logged this week yet. Fill in the hourly grid on the Day page.</EmptyState>
      ) : (
        <ul className="space-y-1">
          {rows.map((c) => {
            const h = hours.get(c.id) ?? 0;
            return (
              <li key={c.id} className="flex items-center gap-2 text-sm">
                <span className="w-28 shrink-0 truncate">{c.label}</span>
                <span className="h-5 flex-1 rounded bg-muted">
                  <span
                    className="block h-5 rounded"
                    style={{ width: `${(h / max) * 100}%`, background: c.color, color: CATEGORY_TEXT }}
                  />
                </span>
                <span className="w-16 shrink-0 text-right tabular-nums">{fmt.number(h, 1)} h</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function WeekPage() {
  const today = useToday();
  const fmt = useFormatters();
  const settings = useSettings();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string };
  const weekStart = weekStartOf(search.date ?? today, settings?.weekStart ?? "mon");
  const go = (d: DateStr) => void navigate({ to: "/week", search: { date: d } });

  const groups = useRows("weeklyTaskGroups").data.filter((g) => !g.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const { data: tasks } = useDerived(["weeklyTasks", "weeklyTaskGroups"], [weekStart], (ad) => listWeekTasks(ad, weekStart));

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Week of {fmt.date(weekStart, "long")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Previous week" onClick={() => go(addDays(weekStart, -7))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" className="h-10" onClick={() => go(toDateStr(new Date()))}>This week</Button>
          <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Next week" onClick={() => go(addDays(weekStart, 7))}>
            <ChevronRight />
          </Button>
        </div>
      </header>
      {groups.length === 0 ? (
        <EmptyState>No weekly groups yet. Add some in Settings.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => (
            <GroupColumn key={g.id} group={g} weekStart={weekStart} tasks={(tasks ?? []).filter((t) => t.groupId === g.id)} />
          ))}
        </div>
      )}
      <HoursSummary weekStart={weekStart} />
    </div>
  );
}
