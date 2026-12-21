import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/common/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFormatters, useRows } from "@/data/hooks";
import { owedEntries, sortOpen, totalOutstanding, type OwedEntry } from "@/domain/owed";
import { toDateStr } from "@/lib/dates";
import { PaymentDialog } from "@/pages/Money/OwedDialogs";

const SHOWN = 5;

export function OwedToMe() {
  const fmt = useFormatters();
  const today = toDateStr(new Date());
  const { data: receivables } = useRows("receivables");
  const { data: payments } = useRows("receivablePayments");
  const [paying, setPaying] = useState<OwedEntry | null>(null);

  const open = owedEntries(receivables, payments, today).filter((e) => e.status !== "settled");
  if (open.length === 0) {
    return (
      <EmptyState>
        Nothing is owed to you right now. Lent money or expecting a refund?{" "}
        <Link to="/money" search={{ section: "owed" }} className="underline">Add it on the Money page</Link>.
      </EmptyState>
    );
  }
  const rows = sortOpen(open).slice(0, SHOWN);

  return (
    <div className="space-y-2">
      <p className="text-base font-semibold tabular-nums">Total owed to you: {fmt.money(totalOutstanding(open))}</p>
      <ul className="space-y-2">
        {rows.map((e) => {
          const who = e.receivable.who.trim();
          const overdue = e.status === "overdue";
          return (
            <li
              key={e.receivable.id} aria-label={`${who} owes you`}
              className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border p-2 text-sm ${overdue ? "border-destructive bg-destructive/5" : ""}`}
            >
              <span className="font-medium">{who}</span>
              {overdue && <Badge variant="destructive">Overdue</Badge>}
              <span className="tabular-nums">{fmt.money(e.outstanding)}</span>
              <span className="text-xs text-muted-foreground">
                {e.receivable.dueDate ? `Due ${fmt.date(e.receivable.dueDate, "short")}` : fmt.date(e.receivable.date, "short")}
              </span>
              <Button size="sm" variant="outline" className="ml-auto h-10" aria-label={`Record payment from ${who}`} onClick={() => setPaying(e)}>
                Record payment
              </Button>
            </li>
          );
        })}
      </ul>
      {open.length > rows.length && (
        <Link to="/money" search={{ section: "owed" }} className="text-sm text-primary underline-offset-4 hover:underline">
          See all {open.length}
        </Link>
      )}
      {paying && <PaymentDialog entry={paying} today={today} onClose={() => setPaying(null)} />}
    </div>
  );
}
