import { Link } from "@tanstack/react-router";
import { AlertCircle } from "lucide-react";
import { useRows } from "@/data/hooks";
import { owedEntries } from "@/domain/owed";
import { useToday } from "@/lib/useToday";

/** A gentle nudge when money owed to you is past its due date. Renders nothing otherwise. */
export function OverdueBanner() {
  const today = useToday();
  const { data: receivables } = useRows("receivables");
  const { data: payments } = useRows("receivablePayments");
  const count = owedEntries(receivables, payments, today).filter((e) => e.status === "overdue").length;
  if (count === 0) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive bg-destructive/5 p-3 text-sm">
      <AlertCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
      <span>
        {count === 1 ? "1 payment owed to you is past due" : `${count} payments owed to you are past due`}
      </span>
      <Link to="/money" search={{ section: "owed" }} className="font-medium text-primary underline-offset-4 hover:underline">
        See who owes you
      </Link>
    </div>
  );
}
