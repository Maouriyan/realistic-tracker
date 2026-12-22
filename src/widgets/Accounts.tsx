import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { cashOnHand } from "@/domain/money";

export function Accounts() {
  const fmt = useFormatters();
  const { data } = useRows("accounts");
  const accounts = data.filter((x) => !x.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  if (accounts.length === 0) return <EmptyState>No accounts yet. Add your bank, cash or cards on the Money page.</EmptyState>;
  return (
    <div className="flex h-full flex-col gap-2">
      <div>
        <p className="text-2xl font-semibold tracking-tight tabular-nums">{fmt.money(cashOnHand(data.filter((x) => !x.archived)))}</p>
        <p className="text-xs text-muted-foreground">Cash on hand</p>
      </div>
      <ul className="divide-y text-sm">
        {accounts.map((x) => (
          <li key={x.id} className="flex justify-between gap-2 py-1.5">
            <span className="truncate text-muted-foreground">{x.name}</span>
            <span className={`tabular-nums ${x.kind === "credit_card" ? "text-destructive" : ""}`}>
              {fmt.money(x.kind === "credit_card" ? -x.balance : x.balance)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
