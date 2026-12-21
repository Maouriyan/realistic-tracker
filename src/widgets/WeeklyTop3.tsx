import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/common/EmptyState";
import { useDerived, useSettings } from "@/data/hooks";
import { listWeekTasks } from "@/data/repo/week";
import { weekStartOf } from "@/lib/dates";
import { useToday } from "@/lib/useToday";

export function WeeklyTop3() {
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
  const undone = data.tasks.filter((t) => !t.done).slice(0, 3);
  if (undone.length === 0) return <EmptyState>All done in {data.group.label} this week. Nice work.</EmptyState>;
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{data.group.label}</p>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {undone.map((t) => <li key={t.id}>{t.text}</li>)}
      </ol>
    </div>
  );
}
