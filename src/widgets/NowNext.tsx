import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { toDateStr } from "@/lib/dates";
import { useNow } from "./useNow";

const pad = (n: number) => String(n).padStart(2, "0");

export function NowNext() {
  const fmt = useFormatters();
  const now = useNow(30_000);
  const today = toDateStr(now);
  const { data } = useRows("taskBlocks", { eq: { date: today } });
  const blocks = [...data].sort((x, y) => x.start.localeCompare(y.start) || x.sortOrder - y.sortOrder);
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const current = blocks.find((b) => b.start <= hhmm && hhmm < b.end);
  const next = blocks.find((b) => b.start > hhmm);

  if (blocks.length === 0) return <EmptyState>No task blocks today. Add some on the Day page.</EmptyState>;

  const range = (b: (typeof blocks)[number]) => {
    const at = (t: string) => fmt.clockTime(new Date(2000, 0, 1, Number(t.slice(0, 2)), Number(t.slice(3, 5))));
    return `${at(b.start)} – ${at(b.end)}`;
  };
  const row = (label: string, b: (typeof blocks)[number] | undefined, none: string) => (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      {b ? (
        <p className="text-sm">
          <span className="font-medium">{b.title}</span> <span className="text-muted-foreground">{range(b)}</span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{none}</p>
      )}
    </div>
  );
  return (
    <div className="space-y-2">
      {row("Now", current, "Nothing right now.")}
      {row("Next", next, "Nothing else today.")}
    </div>
  );
}
