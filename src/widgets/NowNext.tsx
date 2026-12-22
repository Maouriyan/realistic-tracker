import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { toDateStr } from "@/lib/dates";
import { useNow } from "./useNow";

const pad = (n: number) => String(n).padStart(2, "0");
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function left(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} m left` : `${m} m left`;
}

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
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const done = current ? (nowMin - minutesOf(current.start)) / Math.max(1, minutesOf(current.end) - minutesOf(current.start)) : 0;

  return (
    <div className="flex h-full flex-col justify-center gap-2.5">
      <div className="rounded-lg bg-primary/10 px-3 py-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Now</p>
        {current ? (
          <>
            <p className="truncate text-sm"><span className="font-medium">{current.title}</span></p>
            <p className="text-xs text-muted-foreground">{range(current)} · {left(minutesOf(current.end) - nowMin)}</p>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-primary/15" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(done * 100)}%` }} />
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing right now.</p>
        )}
      </div>
      <p className="flex items-baseline gap-2 truncate px-3 text-sm">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Next</span>
        {next ? (
          <span className="truncate">
            <span className="font-medium">{next.title}</span> <span className="text-muted-foreground">{range(next)}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">Nothing else today.</span>
        )}
      </p>
    </div>
  );
}
