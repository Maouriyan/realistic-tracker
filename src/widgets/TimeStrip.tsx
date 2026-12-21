import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { daySlotsMap, hoursByCategory, loggedHours } from "@/domain/hours";
import { toDateStr } from "@/lib/dates";

const HALVES = Array.from({ length: 48 }, (_, i) => ({ hour: Math.floor(i / 2), half: i % 2 }));

export function TimeStrip() {
  const fmt = useFormatters();
  const today = toDateStr(new Date());
  const { data: slots } = useRows("timeSlots", { eq: { date: today } });
  const { data: categories } = useRows("categories");

  if (slots.length === 0) return <EmptyState>Nothing logged yet today. Fill in your hours on the Day page.</EmptyState>;

  const byCat = new Map(categories.map((c) => [c.id, c]));
  const order = (id: string) => byCat.get(id)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const at = daySlotsMap(slots);
  const hours = loggedHours(slots);
  const top = [...hoursByCategory(slots)].sort((x, y) => y[1] - x[1]).slice(0, 4);

  return (
    <div className="space-y-2">
      <div className="flex h-6 overflow-hidden rounded-md border" role="img" aria-label="Today's hours, midnight to midnight">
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
      <p className="text-sm text-muted-foreground">{fmt.number(hours, Number.isInteger(hours) ? 0 : 1)} h logged</p>
      <ul className="flex flex-wrap gap-1">
        {top.map(([id, h]) => (
          <li key={id} className="rounded-full px-2 py-0.5 text-xs text-[#1f2937]" style={{ backgroundColor: byCat.get(id)?.color }}>
            {byCat.get(id)?.label ?? "Removed"} · {fmt.number(h, 1)} h
          </li>
        ))}
      </ul>
    </div>
  );
}
