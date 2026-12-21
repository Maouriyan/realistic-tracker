import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdapter, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { createImportRule, deleteImportRule, restoreImportRule, updateImportRule } from "@/data/repo/setup";
import { IMPORT_SOURCES, type ImportSource } from "@/data/schema";
import { byRuleOrder } from "@/imports/rules";

const SOURCE_NAMES: Record<ImportSource, string> = { calendar: "Calendar event", bank: "Bank statement line" };
const TARGET_HELP: Record<ImportSource, string> = { calendar: "time category", bank: "money category" };

/** Rules that file imported rows automatically: text found in a title or description → a category. */
export function ImportRules() {
  const adapter = useAdapter();
  const rules = useRows("importRules").data;
  const categories = useRows("categories").data;
  const moneyCategories = useRows("moneyCategories").data;

  const targets = (source: ImportSource) =>
    (source === "calendar" ? categories : moneyCategories).map((c) => ({ id: c.id, label: c.label, archived: c.archived }));
  const targetLabel = (source: ImportSource, id: string) =>
    targets(source).find((t) => t.id === id)?.label ?? "(deleted)";

  const [source, setSource] = useState<ImportSource>("calendar");
  const [match, setMatch] = useState("");
  const [targetId, setTargetId] = useState("");
  const options = targets(source).filter((t) => !t.archived);
  const chosen = options.some((t) => t.id === targetId) ? targetId : (options[0]?.id ?? "");

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const row = await runWrite("the rule", () => createImportRule(adapter, { source, match, targetId: chosen }));
    if (row) setMatch("");
  };

  return (
    <div className="space-y-4">
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No rules yet. Add one below and imported calendar events or bank lines containing that text are filed for you.
        </p>
      ) : (
        <>
        <p className="text-sm text-muted-foreground">
          First match wins: when an event or bank line matches more than one rule, the one higher in this list is used.
        </p>
        <ul className="space-y-2">
          {/* The order rules are tried in: per source, oldest first. */}
          {[...rules]
            .sort((a, b) => IMPORT_SOURCES.indexOf(a.source) - IMPORT_SOURCES.indexOf(b.source) || byRuleOrder(a, b))
            .map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
              <span className="w-40 text-sm text-muted-foreground">{SOURCE_NAMES[r.source]}</span>
              <Input
                key={r.match} aria-label={`Keyword for rule ${r.match}`} defaultValue={r.match} className="h-10 min-w-40 flex-1"
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const next = e.currentTarget.value.trim();
                  if (next === "") e.currentTarget.value = r.match;
                  else if (next !== r.match) void runWrite("the rule", () => updateImportRule(adapter, r.id, { match: next }));
                }}
              />
              <NativeSelect
                aria-label={`Target for rule ${r.match}`} className="h-10 w-auto" value={r.targetId}
                onChange={(e) => void runWrite("the rule", () => updateImportRule(adapter, r.id, { targetId: e.target.value }))}
              >
                {targets(r.source).filter((t) => !t.archived || t.id === r.targetId).map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
                {!targets(r.source).some((t) => t.id === r.targetId) && <option value={r.targetId}>{targetLabel(r.source, r.targetId)}</option>}
              </NativeSelect>
              <Button
                variant="ghost" size="icon" className="size-10" aria-label={`Delete rule ${r.match}`}
                onClick={() =>
                  void runWrite("the rule", () => deleteImportRule(adapter, r.id), {
                    success: `Deleted rule “${r.match}”`,
                    undo: () => restoreImportRule(adapter, r),
                  })
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        </>
      )}

      <form onSubmit={(e) => void add(e)} className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-border p-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Applies to
          <NativeSelect className="h-10 w-auto text-foreground" value={source} onChange={(e) => setSource(e.target.value as ImportSource)}>
            {IMPORT_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_NAMES[s]}</option>)}
          </NativeSelect>
        </label>
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-muted-foreground">
          Text to look for
          <Input className="h-10 text-foreground" value={match} onChange={(e) => setMatch(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          File under ({TARGET_HELP[source]})
          <NativeSelect className="h-10 w-auto text-foreground" value={chosen} onChange={(e) => setTargetId(e.target.value)}>
            {options.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </NativeSelect>
        </label>
        <Button type="submit" className="h-10" disabled={match.trim() === "" || chosen === ""}>Add rule</Button>
      </form>
    </div>
  );
}
