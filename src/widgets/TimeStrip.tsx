import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { daySlotsMap, hoursByCategory, loggedHours } from "@/domain/hours";
import { useToday } from "@/lib/useToday";
import { useNow } from "./useNow";

const HALVES = Array.from({ length: 48 }, (_, i) => ({ hour: Math.floor(i / 2), half: i % 2 }));

export function TimeStrip() {
  const fmt = useFormatters();
  const today = useToday();
  const now = useNow(60_000);
  const nowPct = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
  const { data: slots } = useRows("timeSlots", { eq: { date: today } });
  const { data: categories } = useRows("categories");

  if (slots.length === 0) return <EmptyState>Nothing logged yet today. Fill in your hours on the Day page.</EmptyState>;

  const byCat = new Map(categories.map((c) => [c.id, c]));
  const order = (id: string) => byCat.get(id)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const at = daySlotsMap(slots);
  const hours = loggedHours(slots);
  const top = [...hoursByCategory(slots)].sort((x, y) => y[1] - x[1]).slice(0, 4);

  return (
    <div className="flex h-full flex-col justify-center gap-2">
      <div className="relative">
      <div className="flex h-7 overflow-hidden rounded-md bg-muted" role="img" aria-label="Today's hours, midnight to midnight">
        {HALVES.map(({ hour, half }) => {
          const ids = [...(at.get(`${hour}-${half}`) ?? [])].sort((x, y) => order(x) - order(y));
          const cat = ids.length ? byCat.get(ids[0]) : undefined;
          return (
            <span
              key={`${hour}-${half}`}
              className="flex-1"
              style={cat ? { backgroundColor: cat.color } : undefined}
              title={`${fmt.time(hour, half)}${ids.length ? ` · ${ids.map((id) => byCat.get(id)?.label ?? "Removed").join(", ")}` : ""}`}
            />
          );
        })}
      </div>
        <span aria-hidden className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground/70" style={{ left: `${nowPct}%` }} />
      </div>
      <p aria-hidden className="flex justify-between text-[10px] text-muted-foreground tabular-nums">
        {[0, 6, 12, 18, 0].map((h, i) => <span key={i}>{fmt.time(h, 0)}</span>)}
      </p>
      <div className="flex items-center gap-2">
      <ul className="flex h-6 min-w-0 flex-1 flex-wrap items-center gap-1 overflow-hidden">
        {top.map(([id, h]) => (
          <li key={id} className="shrink-0 rounded-full px-2 py-0.5 text-xs text-[#1f2937]" style={{ backgroundColor: byCat.get(id)?.color }}>
            {byCat.get(id)?.label ?? "Removed"} · {fmt.number(h, 1)} h
          </li>
        ))}
      </ul>
        <p className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
          {fmt.number(hours, Number.isInteger(hours) ? 0 : 1)} h logged
        </p>
      </div>
    </div>
  );
}
