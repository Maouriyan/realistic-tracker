import { useFormatters } from "@/data/hooks";
import { toDateStr } from "@/lib/dates";
import { useNow } from "./useNow";

export function Clock() {
  const fmt = useFormatters();
  const now = useNow(1000);
  const today = toDateStr(now);
  return (
    <div className="flex h-full flex-col items-center justify-center text-center">
      <p className="text-3xl font-semibold tabular-nums">{fmt.clockTime(now)}</p>
      <p className="text-sm text-muted-foreground">{fmt.weekday(today)}, {fmt.date(today, "long")}</p>
    </div>
  );
}
