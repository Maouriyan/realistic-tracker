import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFormatters, useRows, useSettings } from "@/data/hooks";
import { CATEGORY_TEXT } from "@/data/palette";
import { hoursByCategory } from "@/domain/hours";
import { addDays, datesBetween, parseDateStr, toDateStr, weekStartOf, type DateStr } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useToday } from "@/lib/useToday";

/** Calm red → green, scores 1–5. */
const MOOD_COLORS = ["#e57373", "#f0a07a", "#e8cf6e", "#a5cf7a", "#5fb878"] as const;

const firstOfMonth = (s: DateStr) => `${s.slice(0, 7)}-01`;
const addMonths = (s: DateStr, n: number): DateStr => {
  const d = parseDateStr(firstOfMonth(s));
  d.setMonth(d.getMonth() + n);
  return toDateStr(d);
};

export default function CalendarPage() {
  const fmt = useFormatters();
  const settings = useSettings();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string };
  const today = useToday();
  const month = firstOfMonth(search.date ?? today);
  const go = (d: DateStr) => void navigate({ to: "/calendar", search: { date: d } });

  const gridStart = weekStartOf(month, settings?.weekStart ?? "mon");
  const gridEnd = addDays(gridStart, 41);
  const days = datesBetween(gridStart, gridEnd);

  // One range query per table for the whole visible grid.
  const range = { field: "date" as const, from: gridStart, to: gridEnd };
  const moods = useRows("moods", { range }, [gridStart]).data;
  const slots = useRows("timeSlots", { range }, [gridStart]).data;
  const cats = useRows("categories").data;

  const moodOf = new Map(moods.map((m) => [m.date, m.score]));
  const slotsOf = new Map<string, typeof slots>();
  for (const s of slots) {
    const l = slotsOf.get(s.date);
    if (l) l.push(s);
    else slotsOf.set(s.date, [s]);
  }
  const catById = new Map(cats.map((c) => [c.id, c]));

  const topCats = (date: DateStr) => {
    const h = hoursByCategory(slotsOf.get(date) ?? []);
    return [...h.entries()]
      .map(([id, hours]) => ({ cat: catById.get(id), hours }))
      .filter((x): x is { cat: NonNullable<typeof x.cat>; hours: number } => !!x.cat)
      .sort((x, y) => y.hours - x.hours)
      .slice(0, 3);
  };

  const weeks = Array.from({ length: 6 }, (_, i) => days.slice(i * 7, i * 7 + 7));

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
        <p className="text-sm text-muted-foreground">{fmt.monthYear(month)}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Previous month" onClick={() => go(addMonths(month, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" className="h-10" onClick={() => go(today)}>Today</Button>
          <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Next month" onClick={() => go(addMonths(month, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </header>
      <div className="overflow-x-auto">
        <div role="grid" aria-label={fmt.monthYear(month)} className="min-w-[34rem] space-y-1">
          <div className="grid grid-cols-[repeat(7,minmax(0,1fr))_3.5rem] gap-1" role="row">
            {days.slice(0, 7).map((d) => (
              <div key={d} role="columnheader" className="px-1 text-xs font-medium text-muted-foreground">
                {fmt.weekdayShort(d)}
              </div>
            ))}
            <div role="columnheader" className="sr-only">Week</div>
          </div>
          {weeks.map((row) => (
            <div key={row[0]} role="row" className="grid grid-cols-[repeat(7,minmax(0,1fr))_3.5rem] gap-1">
              {row.map((d) => {
                const mood = moodOf.get(d);
                const top = topCats(d);
                const total = top.reduce((n, x) => n + x.hours, 0);
                return (
                  <div key={d} role="gridcell" className="contents">
                  <Link
                    to="/day"
                    search={{ date: d }}
                    aria-label={fmt.date(d, "long")}
                    aria-current={d === today ? "date" : undefined}
                    data-date={d}
                    className={cn(
                      "flex min-h-16 flex-col justify-between rounded-md border p-1 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      d.slice(0, 7) !== month.slice(0, 7) && "bg-muted/40 text-muted-foreground",
                      d === today && "border-primary ring-1 ring-primary",
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span className={cn(d === today && "font-semibold")}>{fmt.dayOfMonth(d)}</span>
                      {mood !== undefined && (
                        <span
                          role="img"
                          aria-label={`Mood ${mood} of 5`}
                          className="h-3 w-3 rounded-full"
                          style={{ background: MOOD_COLORS[mood - 1] }}
                        />
                      )}
                    </span>
                    {top.length > 0 && (
                      <span aria-hidden className="flex h-2 overflow-hidden rounded" style={{ color: CATEGORY_TEXT }}>
                        {top.map((x) => (
                          <span key={x.cat.id} title={x.cat.label} style={{ width: `${(x.hours / total) * 100}%`, background: x.cat.color }} />
                        ))}
                      </span>
                    )}
                  </Link>
                  </div>
                );
              })}
              <div role="gridcell" className="contents">
                <Button asChild variant="ghost" className="h-auto min-h-10 px-1 text-xs">
                  <Link to="/week" search={{ date: row[0] }} aria-label={`Open week of ${fmt.date(row[0], "long")}`}>Week</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
