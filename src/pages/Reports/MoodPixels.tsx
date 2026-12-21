import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { Panel, Stepper } from "./shared";
import { useToday } from "@/lib/useToday";

const FACES = ["😞", "🙁", "😐", "🙂", "😄"];
/** Pastel, low to high; dark text sits on them like on category chips. */
const SCORE_COLORS = ["#fca5a5", "#fdba74", "#fde68a", "#bef264", "#86efac"];
const pad = (n: number) => String(n).padStart(2, "0");

export function MoodPixels() {
  const today = useToday();
  const fmt = useFormatters();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data: moods } = useRows("moods", { range: { field: "date", from: `${year}-01-01`, to: `${year}-12-31` } });
  const scores = new Map(moods.map((m) => [m.date, m.score]));

  return (
    <Panel title="Year in pixels">
      <Stepper what="year" label={String(year)} onPrev={() => setYear(year - 1)} onNext={() => setYear(year + 1)} />
      {moods.length === 0 && <EmptyState>No mood logged in {year}. Pick a face on the Day page and it will show up here.</EmptyState>}
      {/* The 365 squares are decorative for screen readers (hover titles stay); this line is their summary. */}
      <p id="mood-pixels-summary" className="sr-only">
        {moods.length === 0
          ? `No mood logged in ${year}.`
          : `${moods.length} ${moods.length === 1 ? "day" : "days"} logged in ${year}, average mood ${fmt.number(moods.reduce((s, m) => s + m.score, 0) / moods.length, 1)} out of 5. Colours: red is 1, green is 5.`}
      </p>
      <div className="overflow-x-auto">
        <div role="group" aria-label={`Mood by day, ${year}`} aria-describedby="mood-pixels-summary" className="min-w-[32rem] space-y-0.5">
          {Array.from({ length: 12 }, (_, m) => {
            const days = new Date(year, m + 1, 0).getDate();
            return (
              <div key={m} className="grid items-center gap-0.5" style={{ gridTemplateColumns: "2.5rem repeat(31, minmax(0, 1fr))" }}>
                <span className="text-xs text-muted-foreground">{fmt.monthShort(`${year}-${pad(m + 1)}-01`)}</span>
                {Array.from({ length: days }, (_, i) => {
                  const date = `${year}-${pad(m + 1)}-${pad(i + 1)}`;
                  const score = scores.get(date);
                  const title = `${fmt.date(date, "short")}: ${score ?? "not logged"}`;
                  return (
                    <span
                      key={date} data-pixel data-filled={score !== undefined} aria-hidden="true" title={title}
                      className={`aspect-square rounded-sm ${score === undefined ? "bg-muted/60" : ""} ${date === today ? "ring-1 ring-ring" : ""}`}
                      style={score === undefined ? undefined : { backgroundColor: SCORE_COLORS[score - 1] }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      <ul aria-label="Mood colours" className="flex flex-wrap gap-1 text-xs">
        {FACES.map((face, i) => (
          <li key={face} className="rounded-full px-2 py-0.5 text-[#1f2937]" style={{ backgroundColor: SCORE_COLORS[i] }}>
            <span aria-hidden>{face}</span> {i + 1}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
