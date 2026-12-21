import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TxForm } from "@/components/money/TxForm";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { deleteTransaction, restoreTransaction, type DeletedTransaction } from "@/data/repo/money";
import type { Row } from "@/data/schema";
import type { DateStr } from "@/lib/dates";

export function DayTransactions({ date }: { date: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: transactions } = useRows("transactions", { eq: { date } });
  const { data: categories } = useRows("moneyCategories");
  const { data: accounts } = useRows("accounts");
  const [mode, setMode] = useState<"add" | string | null>(null); // "add", a transaction id, or closed
  const close = () => setMode(null);

  const categoryName = new Map(categories.map((c) => [c.id, c.label]));
  const accountName = new Map(accounts.map((x) => [x.id, x.name]));

  const remove = (t: Row<"transactions">) => {
    let deleted: DeletedTransaction | undefined;
    void runWrite(
      "the transaction",
      async () => (deleted = await deleteTransaction(a, t.id)),
      { success: "Transaction deleted", undo: async () => void (deleted && (await restoreTransaction(a, deleted))) },
    );
  };

  const describe = (t: Row<"transactions">) => {
    const parts = [
      t.type === "transfer" ? `${accountName.get(t.accountId ?? "") ?? "?"} → ${accountName.get(t.toAccountId ?? "") ?? "?"}`
        : (categoryName.get(t.moneyCategoryId ?? "") ?? (t.type === "income" ? "Income" : "Expense")),
      t.note,
    ];
    return parts.filter(Boolean).join(" · ");
  };

  return (
    <div className="space-y-3">
      {transactions.length === 0 && mode !== "add" && (
        <p className="text-sm text-muted-foreground">No money logged for this day.</p>
      )}
      <ul className="space-y-1">
        {transactions.map((t) =>
          mode === t.id ? (
            <li key={t.id}><TxForm date={date} initial={t} onDone={close} onCancel={close} /></li>
          ) : (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {describe(t)}
                {t.reimbursable && <span className="ml-2 rounded bg-muted px-1 text-xs">Paid back later</span>}
              </span>
              <span className="tabular-nums">
                {t.type === "income" ? "+" : t.type === "expense" ? "−" : ""}{fmt.money(t.amount)}
              </span>
              <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Edit ${describe(t)}`} onClick={() => setMode(t.id)}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Delete ${describe(t)}`} onClick={() => remove(t)}>
                <Trash2 />
              </Button>
            </li>
          ),
        )}
      </ul>
      {mode === "add" ? (
        <TxForm date={date} onDone={close} onCancel={close} />
      ) : (
        <Button variant="outline" className="h-10" onClick={() => setMode("add")}>Add transaction</Button>
      )}
    </div>
  );
}
