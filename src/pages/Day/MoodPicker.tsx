import { useAdapter, useRows } from "@/data/hooks";
import { moodId } from "@/data/ids";
import { runWrite } from "@/data/mutate";
import { setMood } from "@/data/repo/day";
import { cn } from "@/lib/utils";
import type { DateStr } from "@/lib/dates";

const FACES = ["😞", "🙁", "😐", "🙂", "😄"];

export function MoodPicker({ date, compact = false }: { date: DateStr; compact?: boolean }) {
  const a = useAdapter();
  const { data } = useRows("moods", { eq: { date } });
  const score = data.find((m) => m.id === moodId(date))?.score ?? null;

  return (
    <div role="group" aria-label="Mood" className={cn("flex", compact ? "gap-1.5" : "gap-2")}>
      {FACES.map((face, i) => {
        const value = i + 1;
        const on = score === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={`Mood ${value} of 5`}
            aria-pressed={on}
            onClick={() => void runWrite("your mood", () => setMood(a, date, on ? null : value))}
            className={cn(
              compact ? "h-11 min-w-0 flex-1 rounded-lg border text-xl transition-colors" : "h-12 min-w-12 flex-1 rounded-md border text-2xl transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "border-primary bg-primary/15" : "border-input bg-background opacity-70 hover:opacity-100",
            )}
          >
            <span aria-hidden>{face}</span>
          </button>
        );
      })}
    </div>
  );
}
