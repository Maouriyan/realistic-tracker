import { Progress } from "@/components/ui/progress";
import { useFormatters } from "@/data/hooks";
import { useNow } from "./useNow";

const DAY_MS = 86_400_000;

export function Clock() {
  const fmt = useFormatters();
  const now = useNow(1000);
  const year = now.getFullYear();
  const dayOfYear = Math.round((new Date(year, now.getMonth(), now.getDate()).getTime() - new Date(year, 0, 1).getTime()) / DAY_MS) + 1;
  const daysInYear = Math.round((new Date(year + 1, 0, 1).getTime() - new Date(year, 0, 1).getTime()) / DAY_MS);
  const pct = Math.round((dayOfYear / daysInYear) * 100);
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <p className="text-4xl font-semibold leading-none tracking-tight tabular-nums">{fmt.clockTime(now)}</p>
      <div className="space-y-1.5">
        <p className="flex justify-between text-xs text-muted-foreground">
          <span>Day {fmt.number(dayOfYear, 0)} of {fmt.number(daysInYear, 0)}</span>
          <span>{pct}% of {year}</span>
        </p>
        <Progress aria-label={`${year} so far`} value={pct} className="h-1.5" />
      </div>
    </div>
  );
}
