import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TxForm } from "@/components/money/TxForm";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { deleteTransaction, restoreTransaction, type DeletedTransaction } from "@/data/repo/money";
import { TX_TYPES, type Row, type TxType } from "@/data/schema";
import { isValidDateStr, type DateStr } from "@/lib/dates";
import { monthRange } from "./month";

const UNCATEGORISED = "__none__";
const TYPE_NAMES: Record<TxType, string> = { expense: "Expense", income: "Income", transfer: "Transfer" };

export function Transactions({ today }: { today: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const initial = monthRange(today.slice(0, 7));
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [type, setType] = useState<TxType | "">("");
  const [category, setCategory] = useState("");
  const [account, setAccount] = useState("");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"add" | string | null>(null);
  const close = () => setMode(null);

  const rangeOk = isValidDateStr(from) && isValidDateStr(to) && from <= to;
  const { data: inRange } = useRows("transactions", { range: { field: "date", from: rangeOk ? from : initial.from, to: rangeOk ? to : initial.to } });
  const { data: categories } = useRows("moneyCategories");
  const { data: accounts } = useRows("accounts");
  const categoryName = new Map(categories.map((c) => [c.id, c.label]));
  const accountName = new Map(accounts.map((x) => [x.id, x.name]));

  const describe = (t: Row<"transactions">) =>
    [
      t.type === "transfer"
        ? `${accountName.get(t.accountId ?? "") ?? "?"} → ${accountName.get(t.toAccountId ?? "") ?? "?"}`
        : (categoryName.get(t.moneyCategoryId ?? "") ?? (t.type === "income" ? "Income" : "Expense")),
      t.note,
    ].filter(Boolean).join(" · ");

  const needle = search.trim().toLowerCase();
  const shown = (rangeOk ? inRange : [])
    .filter((t) => !type || t.type === type)
    .filter((t) =>
      category === "" ? true
      : category === UNCATEGORISED ? t.type !== "transfer" && t.moneyCategoryId === null
      : t.moneyCategoryId === category)
    .filter((t) => !account || t.accountId === account || t.toAccountId === account)
    .filter((t) => !needle || [describe(t), accountName.get(t.accountId ?? "") ?? ""].join(" ").toLowerCase().includes(needle))
    .sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt));

  const remove = (t: Row<"transactions">) => {
    let deleted: DeletedTransaction | undefined;
    void runWrite(
      "the transaction",
      async () => (deleted = await deleteTransaction(a, t.id)),
      { success: "Transaction deleted", undo: async () => void (deleted && (await restoreTransaction(a, deleted))) },
    );
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="f-from">From date</Label>
          <Input id="f-from" type="date" className="h-10" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-to">To date</Label>
          <Input id="f-to" type="date" className="h-10" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-type">Type</Label>
          <NativeSelect id="f-type" className="h-10" value={type} onChange={(e) => setType(e.target.value as TxType | "")}>
            <option value="">All types</option>
            {TX_TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-category">Category</Label>
          <NativeSelect id="f-category" className="h-10" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            <option value={UNCATEGORISED}>Uncategorised</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-account">Account</Label>
          <NativeSelect id="f-account" className="h-10" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">All accounts</option>
            {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-search">Search</Label>
          <Input id="f-search" type="search" className="h-10" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      {!rangeOk && <p role="alert" className="text-sm text-destructive">Pick a valid date range, with “From” on or before “To”.</p>}

      {mode === "add" ? (
        <TxForm date={today} onDone={close} onCancel={close} />
      ) : (
        <Button variant="outline" className="h-10" onClick={() => setMode("add")}>Add transaction</Button>
      )}

      {rangeOk && shown.length === 0 && (
        <EmptyState>
          {inRange.length === 0 ? "No transactions in this range. Add one, or widen the dates." : "Nothing matches these filters."}
        </EmptyState>
      )}
      <ul className="space-y-1">
        {shown.map((t) =>
          mode === t.id ? (
            <li key={t.id}><TxForm date={t.date} initial={t} onDone={close} onCancel={close} /></li>
          ) : (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <span className="w-16 shrink-0 text-muted-foreground">{fmt.date(t.date, "short")}</span>
              <span className="min-w-0 flex-1 truncate">
                <span>{describe(t)}</span>
                {t.accountId && <span className="ml-2 text-xs text-muted-foreground">{accountName.get(t.accountId)}</span>}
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
    </div>
  );
}
