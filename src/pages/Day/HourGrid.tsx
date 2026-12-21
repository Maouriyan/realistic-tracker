import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { assignRange, clearHalves, toggleSlot } from "@/data/repo/day";
import { daySlotsMap, loggedHours } from "@/domain/hours";
import { sleepMinutes } from "@/domain/sleep";
import { addDays, type DateStr } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { CategoryChip, HourCell } from "./HourCell";
import { CELLS, halfOf, moveIndex, selectedIndexes, type Selection } from "./selection";

const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
const chipToggle = "rounded-md border px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HourGrid({ date }: { date: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: slots, isLoading } = useRows("timeSlots", { eq: { date } });
  const { data: prevSlots } = useRows("timeSlots", { eq: { date: addDays(date, -1) } });
  const { data: categories } = useRows("categories");

  const [focusIdx, setFocusIdx] = useState(0);
  const [rangeMode, setRangeMode] = useState(false);
  const [sel, setSel] = useState<Selection | null>(null);
  const [pickerIdx, setPickerIdx] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);

  const cats = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const offered = useMemo(
    () => categories.filter((c) => !c.archived).sort((x, y) => x.sortOrder - y.sortOrder),
    [categories],
  );
  const sleepIds = useMemo(() => new Set(categories.filter((c) => c.countsAsSleep).map((c) => c.id)), [categories]);
  const byHalf = useMemo(() => daySlotsMap(slots), [slots]);
  const idsAt = useCallback(
    (idx: number) => {
      const { hour, half } = halfOf(idx);
      const order = (id: string) => cats.get(id)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
      return [...(byHalf.get(`${hour}-${half}`) ?? [])].sort((x, y) => order(x) - order(y) || (x < y ? -1 : 1)).join(",");
    },
    [byHalf, cats],
  );

  const selected = useMemo(() => new Set(selectedIndexes(sel)), [sel]);
  const sleep = sleepMinutes(date, [...prevSlots, ...slots], sleepIds);
  const hours = loggedHours(slots);
  const hoursText = `${fmt.number(hours, Number.isInteger(hours) ? 0 : 1)} h logged`;

  const focusCell = (idx: number) => {
    setFocusIdx(idx);
    gridRef.current?.querySelector<HTMLElement>(`[data-idx="${idx}"]`)?.focus();
  };

  const onClick = (e: MouseEvent) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-idx]");
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    setFocusIdx(idx);
    if (rangeMode) {
      setSel((cur) =>
        !cur || cur.done || cur.rect
          ? { anchor: idx, end: idx, rect: false, done: false }
          : { ...cur, end: idx, done: true },
      );
      return;
    }
    setSel(null);
    anchorRef.current = btn;
    setPickerIdx(idx);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-idx]");
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const next = moveIndex(idx, e.key);
      if (e.shiftKey) {
        setSel((cur) => ({ anchor: cur?.rect ? cur.anchor : idx, end: next, rect: true, done: true }));
      } else if (sel?.rect) {
        setSel(null);
      }
      focusCell(next);
    } else if (e.key === "Escape") {
      setSel(null);
    } else if (e.key === "Enter" && sel?.rect && selected.size > 1) {
      e.preventDefault();
      barRef.current?.querySelector<HTMLElement>("button")?.focus();
    }
  };

  const halves = () => selectedIndexes(sel).map(halfOf);
  const finish = () => setSel(null);
  const applyToSelection = (categoryId: string) => {
    void runWrite("your hours", () => assignRange(a, date, halves(), categoryId));
    finish();
  };
  const clearSelection = () => {
    void runWrite("your hours", () => clearHalves(a, date, halves()));
    finish();
  };

  const pickerCell = pickerIdx === null ? [] : idsAt(pickerIdx).split(",").filter(Boolean);
  // Archived categories already on the half-hour stay listed so they can be removed.
  const pickerOptions = [...offered, ...pickerCell.filter((id) => cats.get(id)?.archived).map((id) => cats.get(id)!)];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          <span>Sleep: {duration(sleep)}</span> · <span>{hoursText}</span>
        </p>
        <Button
          variant="outline"
          className="h-10"
          aria-pressed={rangeMode}
          onClick={() => {
            setRangeMode((on) => !on);
            setSel(null);
          }}
        >
          Select range
        </Button>
      </div>

      {rangeMode && !sel && <p className="text-sm text-muted-foreground">Tap a start and an end half-hour.</p>}
      {sel && (
        <div
          ref={barRef}
          role="group"
          aria-label="Apply to selection"
          className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 shadow-sm"
        >
          <span className="text-sm">
            {selected.size} {selected.size === 1 ? "half-hour" : "half-hours"} selected
            {!sel.done && " — tap the end"}
          </span>
          {offered.map((c) => (
            <button key={c.id} type="button" className={chipToggle} onClick={() => applyToSelection(c.id)}>
              <CategoryChip category={c} />
            </button>
          ))}
          <Button variant="outline" className="h-10" onClick={clearSelection}>Clear</Button>
          <Button variant="ghost" className="h-10" onClick={finish}>Cancel</Button>
        </div>
      )}

      {!isLoading && slots.length === 0 && <EmptyState>Tap an hour to log what you did.</EmptyState>}

      <div ref={gridRef} role="group" aria-label="Hours" className="space-y-1" onClick={onClick} onKeyDown={onKeyDown}>
        {Array.from({ length: CELLS / 2 }, (_, hour) => (
          <div key={hour} className="flex items-stretch gap-1">
            <span className="w-14 shrink-0 self-center text-xs tabular-nums text-muted-foreground">{fmt.time(hour, 0)}</span>
            {[0, 1].map((half) => {
              const idx = hour * 2 + half;
              return (
                <HourCell
                  key={idx}
                  idx={idx}
                  time={fmt.time(hour, half)}
                  ids={idsAt(idx)}
                  cats={cats}
                  focusable={idx === focusIdx}
                  selected={selected.has(idx)}
                />
              );
            })}
          </div>
        ))}
      </div>

      <Popover open={pickerIdx !== null} onOpenChange={(open) => !open && setPickerIdx(null)}>
        <PopoverAnchor virtualRef={anchorRef} />
        <PopoverContent
          className="w-64 space-y-2 p-3"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            gridRef.current?.querySelector<HTMLElement>(`[data-idx="${focusIdx}"]`)?.focus();
          }}
        >
          {pickerIdx !== null && (
            <>
              <p className="text-sm font-medium">{fmt.time(halfOf(pickerIdx).hour, halfOf(pickerIdx).half)}</p>
              {pickerOptions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No categories yet. Add some in Settings.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {pickerOptions.map((c) => {
                    const on = pickerCell.includes(c.id);
                    const { hour, half } = halfOf(pickerIdx);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        className={cn(chipToggle, "min-h-10 min-w-10", on ? "border-primary ring-1 ring-primary" : "border-transparent opacity-80")}
                        onClick={() => void runWrite("your hours", () => toggleSlot(a, date, hour, half, c.id, !on))}
                      >
                        <CategoryChip category={c} />
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
