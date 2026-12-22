import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { HandCoins } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFormatters, useRows } from "@/data/hooks";
import { owedEntries, sortOpen, totalOutstanding, type OwedEntry } from "@/domain/owed";
import { PaymentDialog } from "@/pages/Money/OwedDialogs";
import { useToday } from "@/lib/useToday";

const SHOWN = 5;

export function OwedToMe() {
  const fmt = useFormatters();
  const today = useToday();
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
    <div className="space-y-3">
      <div>
        <p className="text-2xl font-semibold tracking-tight tabular-nums">{fmt.money(totalOutstanding(open))}</p>
        <p className="text-xs text-muted-foreground">Total owed to you · {open.length} open</p>
      </div>
      <ul className="space-y-1.5">
        {rows.map((e) => {
          const who = e.receivable.who.trim();
          const overdue = e.status === "overdue";
          return (
            <li
              key={e.receivable.id} aria-label={`${who} owes you`}
              className={`flex items-center gap-2 rounded-lg border py-1.5 pl-3 pr-1 text-sm ${overdue ? "border-destructive/60 bg-destructive/5" : "bg-background/60"}`}
            >
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{who}</span>
                  {overdue && <Badge variant="destructive">Overdue</Badge>}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {e.receivable.dueDate ? `Due ${fmt.date(e.receivable.dueDate, "short")}` : fmt.date(e.receivable.date, "short")}
                  {e.receivable.reason ? ` · ${e.receivable.reason}` : ""}
                </p>
              </div>
              <span className="font-medium tabular-nums">{fmt.money(e.outstanding)}</span>
              <Button
                size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-primary"
                aria-label={`Record payment from ${who}`} title="Record payment" onClick={() => setPaying(e)}
              >
                <HandCoins />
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
