import { Link } from "@tanstack/react-router";
import { Circle } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { useAdapter, useDerived, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { listWeekTasks, toggleWeekTask } from "@/data/repo/week";
import { weekStartOf } from "@/lib/dates";
import { useToday } from "@/lib/useToday";

export function WeeklyTop3() {
  const a = useAdapter();
  const today = useToday();
  const weekStartSetting = useSettings()?.weekStart ?? "mon";
  const week = weekStartOf(today, weekStartSetting);
  const { data } = useDerived(["weeklyTasks", "weeklyTaskGroups"], ["weekly-top3", week], async (a) => {
    const [tasks, groups] = await Promise.all([listWeekTasks(a, week), a.list("weeklyTaskGroups")]);
    const group = groups.filter((g) => !g.archived).sort((x, y) => x.sortOrder - y.sortOrder)[0];
    return { group, tasks: group ? tasks.filter((t) => t.groupId === group.id) : [] };
  });

  if (!data) return null;
  if (!data.group) {
    return (
      <EmptyState>
        No weekly groups yet. <Link to="/settings" className="underline">Add one in Settings</Link>, then fill it on the Week page.
      </EmptyState>
    );
  }
  if (data.tasks.length === 0) {
    return (
      <EmptyState>
        Nothing in {data.group.label} this week yet. <Link to="/week" className="underline">Add tasks on the Week page</Link>.
      </EmptyState>
    );
  }
  const undone = data.tasks.filter((t) => !t.done);
  const doneCount = data.tasks.length - undone.length;
  if (undone.length === 0) return <EmptyState>All done in {data.group.label} this week. Nice work.</EmptyState>;
  return (
    <div className="flex h-full flex-col gap-2">
      <p className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{data.group.label}</span>
        <span className="shrink-0 tabular-nums">{doneCount} of {data.tasks.length} done</span>
      </p>
      <ol className="space-y-1 text-sm">
        {undone.slice(0, 3).map((t) => (
          <li key={t.id} className="flex items-start gap-2">
            <button
              type="button" aria-label={`Mark "${t.text}" done`} title="Mark done"
              onClick={() => void runWrite("the task", () => toggleWeekTask(a, t.id, true), { success: "Task done" })}
              className="-m-1.5 shrink-0 rounded-full p-1.5 text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Circle aria-hidden className="h-4 w-4" />
            </button>
            <span className="min-w-0 pt-px">{t.text}</span>
          </li>
        ))}
      </ol>
      <Link to="/week" className="mt-auto text-xs text-primary underline-offset-4 hover:underline">Open the week</Link>
    </div>
  );
}
