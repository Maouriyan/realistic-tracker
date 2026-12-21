import type { HTMLAttributes, ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSettings } from "@/data/hooks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, isValidDateStr, weekStartOf } from "@/lib/dates";
import { lastDays, type DateRange } from "./helpers";
import { useToday } from "@/lib/useToday";

export function Panel({ title, children, ...rest }: { title: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border bg-card p-4 text-card-foreground" {...rest}>
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}

/** Previous / next stepper for a month or a year. */
export function Stepper({ label, onPrev, onNext, what }: { label: string; onPrev: () => void; onNext: () => void; what: "month" | "year" }) {
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" aria-label={`Previous ${what}`} onClick={onPrev}>
        <ChevronLeft />
      </Button>
      <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">{label}</span>
      <Button type="button" variant="outline" size="icon" aria-label={`Next ${what}`} onClick={onNext}>
        <ChevronRight />
      </Button>
    </div>
  );
}

export function RangePicker({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  const weekStart = useSettings()?.weekStart ?? "mon";
  const today = useToday();
  const presets: [string, DateRange][] = [
    ["Today", { from: today, to: today }],
    ["This week", (() => { const s = weekStartOf(today, weekStart); return { from: s, to: addDays(s, 6) }; })()],
    ["Last 30 days", lastDays(today)],
  ];
  // An unfinished or invalid date is ignored, so a range always stays valid and ordered.
  const setFrom = (from: string) => {
    if (isValidDateStr(from)) onChange({ from, to: value.to < from ? from : value.to });
  };
  const setTo = (to: string) => {
    if (isValidDateStr(to)) onChange({ from: value.from > to ? to : value.from, to });
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex gap-1" role="group" aria-label="Quick ranges">
        {presets.map(([label, r]) => (
          <Button
            key={label} type="button" size="sm" variant={r.from === value.from && r.to === value.to ? "secondary" : "outline"}
            aria-pressed={r.from === value.from && r.to === value.to} onClick={() => onChange(r)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor="report-from" className="text-xs text-muted-foreground">From</Label>
        <Input id="report-from" type="date" className="w-40" value={value.from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="report-to" className="text-xs text-muted-foreground">To</Label>
        <Input id="report-to" type="date" className="w-40" value={value.to} onChange={(e) => setTo(e.target.value)} />
      </div>
    </div>
  );
}
