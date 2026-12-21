import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import {
  REMOVED_WITH, countDependents, deleteForever, type DependentTable, labelKey, unarchiveItem, type SetupTable,
} from "@/data/repo/setup";

const GROUPS: { table: SetupTable; title: string; noun: string }[] = [
  { table: "categories", title: "Time categories", noun: "category" },
  { table: "habits", title: "Habits", noun: "habit" },
  { table: "metrics", title: "Numbers", noun: "number" },
  { table: "moneyCategories", title: "Money categories", noun: "money category" },
  { table: "weeklyTaskGroups", title: "Weekly groups", noun: "group" },
  { table: "accounts", title: "Accounts", noun: "account" },
];

/** [singular, plural] as it reads in "This also removes 312 time entries." */
const PHRASES: Partial<Record<DependentTable, [string, string]>> = {
  timeSlots: ["time entry", "time entries"],
  importRules: ["import rule", "import rules"],
  habitLogs: ["habit entry", "habit entries"],
  metricLogs: ["number entry", "number entries"],
  accountLogs: ["balance history entry", "balance history entries"],
  weeklyTasks: ["weekly task", "weekly tasks"],
  transactions: ["transaction", "transactions"],
  transfers: ["transfer", "transfers"],
  receivables: ["money-owed entry", "money-owed entries"],
  receivablePayments: ["payment received", "payments received"],
};

const KEPT_NOTE: Partial<Record<SetupTable, string>> = {
  moneyCategories: "They stay in your records, uncategorised.",
  accounts: "They stay in your records, without an account.",
};

type Dependents = { table: DependentTable; count: number }[];

function Consequences({ table, deps, number }: { table: SetupTable; deps: Dependents; number: (n: number) => string }) {
  const phrase = (d: Dependents[number]) => `${number(d.count)} ${PHRASES[d.table]?.[d.count === 1 ? 0 : 1] ?? d.table}`;
  const removed = deps.filter((d) => REMOVED_WITH[table].includes(d.table));
  const kept = deps.filter((d) => !REMOVED_WITH[table].includes(d.table));
  const join = (ds: Dependents) => ds.map(phrase).join(" and ");
  return (
    <div className="space-y-2">
      {removed.length > 0 && <p>This also removes {join(removed)}.</p>}
      {kept.length > 0 && <p>It is also used by {join(kept)}. {KEPT_NOTE[table]}</p>}
      <p>This can’t be undone.</p>
    </div>
  );
}

type Item = { id: string; label: string };

function ArchivedGroup({ table, title, noun }: (typeof GROUPS)[number]) {
  const adapter = useAdapter();
  const fmt = useFormatters();
  const items: Item[] = (useRows(table).data as unknown as ({ id: string; archived: boolean } & Record<string, unknown>)[])
    .filter((r) => r.archived)
    .map((r) => ({ id: r.id, label: String(r[labelKey(table)]) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const idBase = useId();
  const [target, setTarget] = useState<{ item: Item; deps: Dependents } | null>(null);

  if (items.length === 0) return null;
  return (
    <section aria-label={`Archived ${title.toLowerCase()}`} className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
            <span id={`${idBase}-${item.id}`} className="min-w-40 flex-1 text-sm">{item.label}</span>
            <Button
              variant="outline" className="h-10" aria-describedby={`${idBase}-${item.id}`}
              onClick={() =>
                void runWrite(noun, () => unarchiveItem(adapter, table, item.id), { success: `Restored “${item.label}”` })
              }
            >
              Restore
            </Button>
            <Button
              variant="outline" className="h-10 text-destructive" aria-describedby={`${idBase}-${item.id}`}
              onClick={async () => {
                try {
                  setTarget({ item, deps: await countDependents(adapter, table, item.id) });
                } catch (err) {
                  console.error(err);
                  toast.error(`Couldn't check what “${item.label}” is used by. Try again.`);
                }
              }}
            >
              Delete forever…
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={target ? `Delete “${target.item.label}” forever?` : "Delete forever?"}
        description={target && <Consequences table={table} deps={target.deps} number={(n) => fmt.number(n, 0)} />}
        confirmLabel="Delete forever"
        destructive
        onConfirm={() => {
          if (!target) return;
          const { item } = target;
          setTarget(null);
          void runWrite(noun, () => deleteForever(adapter, table, item.id), { success: `Deleted “${item.label}” forever` });
        }}
      />
    </section>
  );
}

export function Archived() {
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Archived items are hidden everywhere but keep their history. Restore one to use it again, or delete it for good.
      </p>
      {GROUPS.map((g) => <ArchivedGroup key={g.table} {...g} />)}
      <EmptyNote />
    </div>
  );
}

function EmptyNote() {
  const any = [
    useRows("categories").data.some((r) => r.archived),
    useRows("habits").data.some((r) => r.archived),
    useRows("metrics").data.some((r) => r.archived),
    useRows("moneyCategories").data.some((r) => r.archived),
    useRows("weeklyTaskGroups").data.some((r) => r.archived),
    useRows("accounts").data.some((r) => r.archived),
  ].some(Boolean);
  return any ? null : <p className="text-sm text-muted-foreground">Nothing is archived. Archive an item from its list and it will appear here.</p>;
}
