import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { applyCalendarImport } from "@/data/repo/setup";
import type { Row } from "@/data/schema";
import { addDays, toDateStr } from "@/lib/dates";
import type { CalEvent } from "@/imports/ics";
import { planCalendarImport, titleKey } from "@/imports/ics";
import { CHUNK_ERROR_TEXT, isChunkLoadError, loadChunk } from "@/lib/chunks";

type Step = "pick" | "preview";
type Read = { events: CalEvent[]; existing: Row<"timeSlots">[] };

const defaultRange = () => {
  const today = toDateStr(new Date()); // read when the dialog resets, not kept live
  return { from: addDays(today, -30), to: today };
};

/** Pick an .ics file and a date range, review what gets filed where, then import it all at once. */
export function CalendarImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const adapter = useAdapter();
  const fmt = useFormatters();
  const categories = useRows("categories").data;
  const rules = useRows("importRules").data;

  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [range, setRange] = useState(defaultRange);
  const [includeAllDay, setIncludeAllDay] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [saveRule, setSaveRule] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    if (open) return;
    latest.current++;
    setStep("pick");
    setFile(null);
    setRange(defaultRange());
    setIncludeAllDay(false);
    setOverwrite(false);
    setRead(null);
    setError(null);
    setReading(false);
    setPicks({});
    setSaveRule({});
    setApplying(false);
  }, [open]);

  const rangeOk = range.from !== "" && range.to !== "" && range.from <= range.to;

  // Re-read when the file or range changes; a slower, older read never overwrites a newer one.
  useEffect(() => {
    if (!file || !rangeOk) return;
    const run = ++latest.current;
    setReading(true);
    setRead(null);
    setError(null);
    void (async () => {
      let next: Read | null = null;
      let message: string | null = null;
      try {
        const { parseIcs } = await loadChunk(() => import("@/imports/ics"));
        const events = await parseIcs(await file.text(), range);
        const existing = await adapter.list("timeSlots", { range: { field: "date", from: range.from, to: range.to } });
        next = { events, existing };
      } catch (err) {
        console.error(err);
        message =
          err instanceof Error && err.name === "IcsError" ? err.message
          : isChunkLoadError(err) ? CHUNK_ERROR_TEXT
          : "Couldn't read that file.";
      }
      if (run !== latest.current) return;
      setRead(next);
      setError(message);
      setReading(false);
    })();
  }, [file, range, rangeOk, adapter]);

  const active = useMemo(() => categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder), [categories]);
  const usableRules = useMemo(
    () => rules.filter((r) => r.source === "calendar" && active.some((c) => c.id === r.targetId)),
    [rules, active],
  );
  const labelOf = (id: string) => categories.find((c) => c.id === id)?.label ?? "(deleted)";

  // The unmatched table is built without the manual picks, so a row stays put once you choose for it.
  const { unmatchedGroups, plan } = useMemo(() => {
    if (!read) return { unmatchedGroups: [], plan: null };
    const opts = { rules: usableRules, existing: read.existing, overwrite, includeAllDay };
    const base = planCalendarImport(read.events, { ...opts, manual: {} });
    const groups = new Map<string, { title: string; events: CalEvent[] }>();
    for (const e of base.unmatched) {
      const g = groups.get(titleKey(e.title)) ?? { title: e.title, events: [] };
      g.events.push(e);
      groups.set(titleKey(e.title), g);
    }
    const manual: Record<string, string> = {};
    for (const key of groups.keys()) if (picks[key]) manual[key] = picks[key];
    return { unmatchedGroups: [...groups.entries()], plan: planCalendarImport(read.events, { ...opts, manual }) };
  }, [read, usableRules, overwrite, includeAllDay, picks]);

  const perCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of plan?.slots ?? []) counts.set(s.categoryId, (counts.get(s.categoryId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [plan]);

  const newRules = unmatchedGroups
    .filter(([key]) => saveRule[key] && picks[key])
    .map(([key, g]) => ({ match: g.title, targetId: picks[key] }));
  const canImport = !!plan && (plan.slots.length > 0 || newRules.length > 0) && !applying;

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    const done = await runWrite("your calendar import", () => applyCalendarImport(adapter, plan.slots, newRules), {
      success: `Imported ${plan.slots.length} half-hours${newRules.length ? ` and saved ${newRules.length} ${newRules.length === 1 ? "rule" : "rules"}` : ""}`,
    });
    setApplying(false);
    if (done) onOpenChange(false);
  };

  const rangeText = `${fmt.date(range.from, "long")} to ${fmt.date(range.to, "long")}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import a calendar</DialogTitle>
          <DialogDescription>
            {step === "pick" ? "Choose an .ics file exported from Google, Outlook or Apple Calendar." : "Check how events will be filed, then import."}
          </DialogDescription>
        </DialogHeader>

        {active.length === 0 ? (
          <EmptyState>Add a time category in Settings → Time categories first, then come back to import a calendar.</EmptyState>
        ) : step === "pick" ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ics-file">Calendar file</Label>
              <Input id="ics-file" type="file" accept=".ics,text/calendar" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ics-from">From</Label>
                <Input id="ics-from" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ics-to">To</Label>
                <Input id="ics-to" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <Checkbox checked={includeAllDay} onCheckedChange={(c) => setIncludeAllDay(c === true)} />
                Include all-day events (they fill the whole day)
              </label>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <Checkbox checked={overwrite} onCheckedChange={(c) => setOverwrite(c === true)} />
                Also add to hours that already have entries
              </label>
            </div>
            <div aria-live="polite" className="text-sm">
              {!rangeOk && <p className="text-destructive">Choose a start date on or before the end date.</p>}
              {reading && <p className="text-muted-foreground">Reading the file…</p>}
              {error && <p className="text-destructive">{error} Choose an .ics file to try again.</p>}
              {read && read.events.length === 0 && (
                <EmptyState>No events between {rangeText}. Widen the dates or choose another file.</EmptyState>
              )}
              {read && read.events.length > 0 && (
                <p className="text-muted-foreground">
                  Found {read.events.length} {read.events.length === 1 ? "event" : "events"} between {rangeText}.
                </p>
              )}
            </div>
          </div>
        ) : (
          plan && (
            <div className="space-y-4" aria-live="polite">
              {perCategory.length === 0 ? (
                <EmptyState>
                  Nothing will be filed yet. Choose a category for the events below, or go back and turn on all-day events or
                  adding to filled hours.
                </EmptyState>
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">What will be filed under each category</caption>
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-1 pr-2 font-medium">Category</th>
                      <th className="py-1 pl-2 text-right font-medium">Half-hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perCategory.map(([id, n]) => (
                      <tr key={id} className="border-b last:border-0">
                        <th scope="row" className="py-1 pr-2 text-left font-normal">{labelOf(id)}</th>
                        <td className="py-1 pl-2 text-right tabular-nums">{fmt.number(n, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {plan.skippedFilled > 0 && (
                <p className="text-sm text-muted-foreground">
                  {plan.skippedFilled} {plan.skippedFilled === 1 ? "half-hour" : "half-hours"} already had entries and will be left alone.
                  Go back to add to them instead.
                </p>
              )}

              {unmatchedGroups.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium">No rule matched these. Pick a category to include them.</h3>
                  <table className="w-full text-sm">
                    <caption className="sr-only">Events without a category</caption>
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1 pr-2 font-medium">Event</th>
                        <th className="px-2 py-1 font-medium">Category</th>
                        <th className="py-1 pl-2 font-medium">Keep as rule</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unmatchedGroups.map(([key, g]) => (
                        <tr key={key} className="border-b align-middle last:border-0">
                          <th scope="row" className="py-1 pr-2 text-left font-normal">
                            {g.title}
                            <span className="block text-xs text-muted-foreground">
                              {g.events.length} {g.events.length === 1 ? "event" : "events"}, first on {fmt.date(toDateStr(g.events[0].start), "short")}
                            </span>
                          </th>
                          <td className="px-2 py-1">
                            <NativeSelect
                              aria-label={`Category for ${g.title}`} className="h-10 w-auto" value={picks[key] ?? ""}
                              onChange={(e) => setPicks({ ...picks, [key]: e.target.value })}
                            >
                              <option value="">Skip these</option>
                              {active.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                            </NativeSelect>
                          </td>
                          <td className="py-1 pl-2">
                            <label className="flex min-h-10 items-center gap-2">
                              <Checkbox
                                aria-label={`Save “${g.title}” as a rule`} disabled={!picks[key]} checked={!!saveRule[key] && !!picks[key]}
                                onCheckedChange={(c) => setSaveRule({ ...saveRule, [key]: c === true })}
                              />
                              <span aria-hidden="true">Save as rule</span>
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          {step === "preview" && <Button variant="outline" onClick={() => setStep("pick")}>Back</Button>}
          {step === "pick" ? (
            <Button disabled={!read || read.events.length === 0 || reading || active.length === 0} onClick={() => setStep("preview")}>
              Preview
            </Button>
          ) : (
            <Button disabled={!canImport} onClick={() => void apply()}>Import</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
