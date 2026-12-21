import { useId, useState, type FormEvent } from "react";
import { Archive, ArrowDown, ArrowUp } from "lucide-react";
import { ColorPicker } from "@/components/common/ColorPicker";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAdapter, useNumberParser, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { CATEGORY_PALETTE } from "@/data/palette";
import {
  archiveItem, createItem, labelKey, renameItem, reorder, unarchiveItem, updateItem, type SetupInput,
  type SetupPatch, type SetupTable,
} from "@/data/repo/setup";
import type { NumberParser } from "@/lib/parse";

type Base = { key: string; label: string };
export type FieldSpec =
  | (Base & { type: "color" })
  | (Base & { type: "select"; options: { value: string; label: string }[] })
  | (Base & {
      type: "number"; min?: number; max?: number; integer?: boolean; nullable?: boolean; defaultValue?: number; createOnly?: boolean;
    })
  | (Base & { type: "text"; nullable?: boolean })
  | (Base & { type: "toggle" });

const NOUNS: Record<SetupTable, { one: string; many: string }> = {
  categories: { one: "category", many: "categories" },
  habits: { one: "habit", many: "habits" },
  metrics: { one: "number", many: "numbers" },
  moneyCategories: { one: "money category", many: "money categories" },
  weeklyTaskGroups: { one: "group", many: "groups" },
  accounts: { one: "account", many: "accounts" },
};

type SetupRow = { id: string; sortOrder: number; archived: boolean } & Record<string, unknown>;

const nameOf = (table: SetupTable, r: SetupRow) => String(r[labelKey(table)] ?? "");

type NumberSpec = Extract<FieldSpec, { type: "number" }>;

/** Text typed into a number box, read in the settings locale: the number (or null when blank and allowed), or what's wrong. */
function parseNumber(raw: string, f: NumberSpec, num: NumberParser): { value: number | null } | { error: string } {
  const n = num.parse(raw);
  if (n === null) return f.nullable ? { value: null } : { error: `Enter ${f.label.toLowerCase()}` };
  if (n === undefined) return { error: `${f.label}: type a number like ${f.integer ? "12" : num.example}` };
  if (f.integer && !Number.isInteger(n)) return { error: `${f.label} must be a whole number` };
  if (f.min !== undefined && n < f.min) return { error: `${f.label} can't be below ${num.toInput(f.min)}` };
  if (f.max !== undefined && n > f.max) return { error: `${f.label} can't be above ${num.toInput(f.max)}` };
  return { value: n };
}

function initialDraft(fields: FieldSpec[], count: number, num: NumberParser): Record<string, string | boolean> {
  const draft: Record<string, string | boolean> = {};
  for (const f of fields) {
    if (f.type === "color") draft[f.key] = CATEGORY_PALETTE[count % CATEGORY_PALETTE.length];
    else if (f.type === "select") draft[f.key] = f.options[0]?.value ?? "";
    else if (f.type === "number") draft[f.key] = f.defaultValue !== undefined ? num.toInput(f.defaultValue) : f.nullable ? "" : "0";
    else if (f.type === "toggle") draft[f.key] = false;
    else draft[f.key] = "";
  }
  return draft;
}

/** A setup list: inline rename and fields, reorder with up/down buttons, archive, and an add form. */
export function ListEditor({ table, fields }: { table: SetupTable; fields: FieldSpec[] }) {
  const adapter = useAdapter();
  const num = useNumberParser();
  const noun = NOUNS[table];
  const all = useRows(table).data as unknown as SetupRow[];
  const active = all
    .filter((r) => !r.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder || nameOf(table, a).localeCompare(nameOf(table, b)));

  const [name, setName] = useState("");
  const [draft, setDraft] = useState(() => initialDraft(fields, all.length, num));
  const [addError, setAddError] = useState<string | null>(null);
  const setField = (key: string, v: string | boolean) => setDraft((d) => ({ ...d, [key]: v }));

  const edit = (row: SetupRow, patch: Record<string, unknown>) =>
    runWrite(noun.one, () => updateItem(adapter, table, row.id, patch as SetupPatch<typeof table>));

  const move = (index: number, by: -1 | 1) => {
    const ids = active.map((r) => r.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    return runWrite("the new order", () => reorder(adapter, table, ids));
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const input: Record<string, unknown> = { [labelKey(table)]: name };
    for (const f of fields) {
      const v = draft[f.key];
      if (f.type === "number") {
        const n = parseNumber(String(v), f, num);
        if ("error" in n) return setAddError(n.error);
        input[f.key] = n.value;
      } else if (f.type === "text") input[f.key] = String(v).trim() === "" && f.nullable ? null : String(v).trim();
      else input[f.key] = v;
    }
    setAddError(null);
    const created = await runWrite(noun.one, () => createItem(adapter, table, input as SetupInput<typeof table>));
    if (created) {
      setName("");
      setDraft(initialDraft(fields, all.length + 1, num));
    }
  };

  return (
    <div className="space-y-4">
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {noun.many} yet. Add your first one below.</p>
      ) : (
        <ul className="space-y-2">
          {active.map((row, i) => {
            const label = nameOf(table, row);
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                <div className="flex">
                  <Button
                    variant="ghost" size="icon" className="size-10" disabled={i === 0}
                    aria-label={`Move ${label} up`} onClick={() => void move(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost" size="icon" className="size-10" disabled={i === active.length - 1}
                    aria-label={`Move ${label} down`} onClick={() => void move(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </div>
                <Input
                  key={label}
                  aria-label={`Name of ${label}`}
                  defaultValue={label}
                  className="h-10 min-w-40 flex-1"
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  onBlur={(e) => {
                    const next = e.currentTarget.value;
                    if (next.trim() === label) return;
                    if (next.trim() === "") {
                      e.currentTarget.value = label;
                      return;
                    }
                    void runWrite(noun.one, () => renameItem(adapter, table, row.id, next));
                  }}
                />
                {fields.filter((f) => !("createOnly" in f && f.createOnly)).map((f) => (
                  <FieldEditor key={f.key} field={f} row={row} owner={label} onChange={(patch) => void edit(row, patch)} />
                ))}
                <Button
                  variant="ghost" size="icon" className="size-10"
                  aria-label={`Archive ${label}`}
                  onClick={() =>
                    void runWrite(noun.one, () => archiveItem(adapter, table, row.id), {
                      success: `Archived “${label}”`,
                      undo: () => unarchiveItem(adapter, table, row.id),
                    })
                  }
                >
                  <Archive />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={(e) => void add(e)} className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-border p-2">
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-muted-foreground">
          New {noun.one} name
          <Input
            className="h-10 text-foreground"
            aria-label={`New ${noun.one} name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {fields.map((f) => (
          <AddField key={f.key} field={f} value={draft[f.key]} onChange={(v) => setField(f.key, v)} />
        ))}
        <Button type="submit" className="h-10" disabled={name.trim() === ""}>
          Add {noun.one}
        </Button>
        {addError && <p role="alert" className="w-full text-sm text-destructive">{addError}</p>}
      </form>
    </div>
  );
}

function FieldEditor({
  field: f, row, owner, onChange,
}: { field: FieldSpec; row: SetupRow; owner: string; onChange: (patch: Record<string, unknown>) => void }) {
  const aria = `${f.label} of ${owner}`;
  const value = row[f.key];
  switch (f.type) {
    case "color":
      return <ColorPicker label={owner} value={String(value)} onChange={(color) => onChange({ [f.key]: color })} />;
    case "select":
      return (
        <NativeSelect aria-label={aria} className="h-10 w-auto" value={String(value)} onChange={(e) => onChange({ [f.key]: e.target.value })}>
          {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </NativeSelect>
      );
    case "toggle":
      return (
        <label className="flex items-center gap-2 text-sm">
          <Switch aria-label={aria} checked={Boolean(value)} onCheckedChange={(on) => onChange({ [f.key]: on })} />
          {f.label}
        </label>
      );
    case "number":
      return <NumberEditor key={String(value)} field={f} aria={aria} value={value as number | null | undefined} onChange={onChange} />;
    case "text":
      return (
        <Input
          key={String(value)} aria-label={aria} placeholder={f.label} className="h-10 w-28"
          defaultValue={value === null || value === undefined ? "" : String(value)}
          onBlur={(e) => {
            const next = e.currentTarget.value.trim();
            const stored = next === "" && f.nullable ? null : next;
            if (stored !== value) onChange({ [f.key]: stored });
          }}
        />
      );
  }
}

/** An existing row's number: saved on blur; text that isn't a valid number stays, with the reason under it. */
function NumberEditor({
  field: f, aria, value, onChange,
}: { field: NumberSpec; aria: string; value: number | null | undefined; onChange: (patch: Record<string, unknown>) => void }) {
  const num = useNumberParser();
  const errorId = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col">
      <Input
        type="text" inputMode="decimal" aria-label={aria} className="h-10 w-24"
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
        defaultValue={value === null || value === undefined ? "" : num.toInput(value)}
        onBlur={(e) => {
          const n = parseNumber(e.currentTarget.value, f, num);
          if ("error" in n) return setError(n.error);
          setError(null);
          if (n.value !== value) onChange({ [f.key]: n.value });
        }}
      />
      {error && <span id={errorId} role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

function AddField({
  field: f, value, onChange,
}: { field: FieldSpec; value: string | boolean; onChange: (v: string | boolean) => void }) {
  switch (f.type) {
    case "color":
      return <ColorPicker label="the new item" value={String(value)} onChange={onChange} />;
    case "select":
      return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {f.label}
          <NativeSelect className="h-10 w-auto text-foreground" value={String(value)} onChange={(e) => onChange(e.target.value)}>
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </NativeSelect>
        </label>
      );
    case "toggle":
      return (
        <label className="flex h-10 items-center gap-2 text-sm">
          <Switch checked={Boolean(value)} onCheckedChange={onChange} />
          {f.label}
        </label>
      );
    case "number":
      return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {f.label}
          <Input type="text" inputMode="decimal" className="h-10 w-28 text-foreground" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </label>
      );
    case "text":
      return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {f.label}
          <Input className="h-10 w-28 text-foreground" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </label>
      );
  }
}
