import { useState } from "react";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import {
  deletePayment, deleteReceivable, restorePayment, restoreReceivable,
} from "@/data/repo/money";
import type { Row } from "@/data/schema";
import {
  RECEIVABLE_KIND_LABEL, owedEntries, peopleOf, personKey, sortOpen, totalOutstanding, type OwedEntry,
} from "@/domain/owed";
import { cleanMoney } from "@/domain/money";
import type { DateStr } from "@/lib/dates";
import { EditReceivableDialog, LendDialog, PaymentDialog } from "./OwedDialogs";

type Dialog = { kind: "lend" } | { kind: "pay" | "edit"; entry: OwedEntry } | null;

export function OwedToMe({ today }: { today: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: receivables } = useRows("receivables");
  const { data: payments } = useRows("receivablePayments");
  const { data: accounts } = useRows("accounts");
  const [tab, setTab] = useState<"open" | "settled">("open");
  const [person, setPerson] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const entries = owedEntries(receivables, payments, today);
  const open = entries.filter((e) => e.status !== "settled");
  const settled = entries.filter((e) => e.status === "settled");
  const people = peopleOf(entries);
  const selected = people.find((p) => p.key === person);
  const byPerson = (list: OwedEntry[]) => (selected ? list.filter((e) => personKey(e.receivable.who) === selected.key) : list);
  const overdue = open.filter((e) => e.status === "overdue");
  const accountName = new Map(accounts.map((x) => [x.id, x.name]));

  const openRows = sortOpen(byPerson(open));
  const settledRows = byPerson(settled).sort((x, y) => (y.receivable.settledAt ?? "").localeCompare(x.receivable.settledAt ?? ""));

  const toggle = (id: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const removeEntry = (e: OwedEntry) => {
    let deleted: Awaited<ReturnType<typeof deleteReceivable>> | undefined;
    void runWrite("the entry", async () => (deleted = await deleteReceivable(a, e.receivable.id)), {
      success: "Entry deleted",
      undo: async () => void (deleted && (await restoreReceivable(a, deleted))),
    });
  };

  const removePayment = (p: Row<"receivablePayments">) => {
    let deleted: Row<"receivablePayments"> | undefined;
    void runWrite("the payment", async () => (deleted = await deletePayment(a, p.id)), {
      success: "Payment deleted",
      undo: async () => void (deleted && (await restorePayment(a, deleted))),
    });
  };

  const renderRow = (e: OwedEntry) => {
    const r = e.receivable;
    const who = r.who.trim();
    const isOpen = expanded.has(r.id);
    return (
      <li
        key={r.id} aria-label={e.status === "settled" ? `${who} paid you back` : `${who} owes you`}
        className={`space-y-2 rounded-md border p-3 ${e.status === "overdue" ? "border-destructive bg-destructive/5" : ""}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold">{who}</span>
          <Badge variant="outline">{RECEIVABLE_KIND_LABEL[r.kind]}</Badge>
          {e.status === "overdue" && <Badge variant="destructive">Overdue</Badge>}
          {e.status === "partly" && <Badge variant="secondary">Partly paid</Badge>}
        </div>
        {r.reason && <p className="text-sm">{r.reason}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>Amount {fmt.money(r.amount)}</span>
          <span>Received {fmt.money(e.received)}</span>
          <span className="font-semibold">Still owed {fmt.money(e.outstanding)}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{fmt.date(r.date, "short")}</span>
          {r.dueDate && <span>Due {fmt.date(r.dueDate, "short")}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {e.status !== "settled" && (
            <Button size="sm" className="h-10" aria-label={`Record payment from ${who}`} onClick={() => setDialog({ kind: "pay", entry: e })}>
              Record payment
            </Button>
          )}
          {e.payments.length > 0 && (
            <Button
              variant="ghost" size="sm" className="h-10" aria-expanded={isOpen} onClick={() => toggle(r.id)}
            >
              {isOpen ? <ChevronDown /> : <ChevronRight />}
              Payments ({e.payments.length})
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Edit ${who}`} onClick={() => setDialog({ kind: "edit", entry: e })}>
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Delete ${who}`} onClick={() => removeEntry(e)}>
            <Trash2 />
          </Button>
        </div>
        {isOpen && (
          <ul className="space-y-1 border-t pt-2 text-sm">
            {e.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {fmt.date(p.date, "short")} · {fmt.money(p.amount)}
                  {p.toAccountId && ` · into ${accountName.get(p.toAccountId) ?? "an account"}`}
                  {p.note && ` · ${p.note}`}
                </span>
                <Button
                  variant="ghost" size="icon" className="h-10 w-10"
                  aria-label={`Delete payment of ${fmt.money(p.amount)} on ${fmt.date(p.date, "short")}`}
                  onClick={() => removePayment(p)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const list = (rows: OwedEntry[], empty: string) =>
    rows.length === 0 ? <EmptyState>{empty}</EmptyState> : <ul className="space-y-2">{rows.map(renderRow)}</ul>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Money people or work owe you. Mark an expense “I&apos;ll get this back” (all of it, or the others&apos; share of a split bill), or add money you lent.
      </p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-2xl font-semibold tabular-nums">Total owed to you: {fmt.money(totalOutstanding(open))}</p>
          {overdue.length > 0 && (
            <p className="text-sm font-medium text-destructive">
              {overdue.length} overdue · {fmt.money(totalOutstanding(overdue))} late
            </p>
          )}
        </div>
        <Button className="h-10" onClick={() => setDialog({ kind: "lend" })}>
          <Plus /> I lent money
        </Button>
      </div>

      {people.length > 1 && (
        <div className="max-w-xs space-y-1">
          <Label htmlFor="owed-person">Person</Label>
          <NativeSelect id="owed-person" className="h-10" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </NativeSelect>
        </div>
      )}
      {selected && (
        <p className="text-base font-medium tabular-nums">
          {selected.name} owes you: {fmt.money(cleanMoney(totalOutstanding(byPerson(open))))}
        </p>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as "open" | "settled")}>
        <TabsList>
          <TabsTrigger value="open" className="h-8">Open</TabsTrigger>
          <TabsTrigger value="settled" className="h-8">Settled</TabsTrigger>
        </TabsList>
        <TabsContent value="open">
          {list(openRows, "Nothing is owed to you right now.")}
        </TabsContent>
        <TabsContent value="settled">{list(settledRows, "Nothing settled yet. Paid-back entries show up here.")}</TabsContent>
      </Tabs>

      {dialog?.kind === "lend" && <LendDialog today={today} onClose={() => setDialog(null)} />}
      {dialog?.kind === "pay" && <PaymentDialog entry={dialog.entry} today={today} onClose={() => setDialog(null)} />}
      {dialog?.kind === "edit" && <EditReceivableDialog entry={dialog.entry} onClose={() => setDialog(null)} />}
    </div>
  );
}
