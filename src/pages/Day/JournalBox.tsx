import { useEffect, useRef, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { journalId } from "@/data/ids";
import { runWrite } from "@/data/mutate";
import { setJournal } from "@/data/repo/day";
import type { StorageAdapter } from "@/data/adapter";
import type { DateStr } from "@/lib/dates";

const AUTOSAVE_MS = 800;

function JournalEditor({ date, initial, a }: { date: DateStr; initial: string; a: StorageAdapter }) {
  const fmt = useFormatters();
  const [text, setText] = useState(initial);
  const latest = useRef(initial);
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const mounted = useRef(true);

  const flush = () => {
    clearTimeout(timer.current);
    if (latest.current === saved.current) return;
    const next = latest.current;
    const previous = saved.current;
    saved.current = next;
    // Once the editor has closed (you left the day), the text is no longer on screen: offer a copy.
    const failure = () =>
      mounted.current
        ? undefined
        : {
            message: `Couldn't save your journal for ${fmt.date(date, "long")}. Copy the text and paste it back there.`,
            action: { label: "Copy text", onClick: () => void navigator.clipboard?.writeText(next).catch(() => {}) },
          };
    void runWrite("your journal", async () => {
      await setJournal(a, date, next);
      return true;
    }, { failure }).then((ok) => {
      if (!ok) saved.current = previous; // failed: the next blur or pause retries
    });
  };
  // Leaving the page (or the day) saves whatever is pending.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flushRef.current();
    };
  }, []);

  return (
    <Textarea
      aria-label="Journal"
      className="min-h-32"
      placeholder="How was the day?"
      value={text}
      onChange={(e) => {
        latest.current = e.target.value;
        setText(e.target.value);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(), AUTOSAVE_MS);
      }}
      onBlur={() => flush()}
    />
  );
}

export function JournalBox({ date }: { date: DateStr }) {
  const a = useAdapter();
  const { data, isLoading } = useRows("journal", { eq: { date } });
  if (isLoading) return null;
  return <JournalEditor key={date} date={date} initial={data.find((j) => j.id === journalId(date))?.text ?? ""} a={a} />;
}
