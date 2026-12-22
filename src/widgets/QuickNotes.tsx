import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAdapter } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { appendJournal } from "@/data/repo/day";
import { toDateStr } from "@/lib/dates";

export function QuickNotes() {
  const a = useAdapter();
  const [text, setText] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const line = text.trim();
    if (!line) return;
    const saved = await runWrite(
      "your note",
      async () => {
        await appendJournal(a, toDateStr(new Date()), line);
        return true;
      },
      { success: "Note added to today's journal" },
    );
    // Keep the box as it is when the save failed, or when the user kept typing meanwhile.
    if (saved) setText((cur) => (cur.trim() === line ? "" : cur));
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="flex h-full flex-col gap-2">
      <Textarea
        aria-label="Quick note" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Jot something down…"
        className="min-h-0 flex-1 resize-none bg-background/60"
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Saved to today's journal with the time.</p>
        <Button type="submit" size="sm" className="h-9 shrink-0" disabled={text.trim() === ""}>Add note</Button>
      </div>
    </form>
  );
}
