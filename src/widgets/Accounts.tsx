import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import { cashOnHand } from "@/domain/money";

export function Accounts() {
  const fmt = useFormatters();
  const { data } = useRows("accounts");
  const accounts = data.filter((x) => !x.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  if (accounts.length === 0) return <EmptyState>No accounts yet. Add your bank, cash or cards on the Money page.</EmptyState>;
  return (
    <div className="space-y-2">
      <ul className="space-y-1 text-sm">
        {accounts.map((x) => (
          <li key={x.id} className="flex justify-between gap-2">
            <span className="truncate">{x.name}</span>
            <span className={`tabular-nums ${x.kind === "credit_card" ? "text-destructive" : ""}`}>
              {fmt.money(x.kind === "credit_card" ? -x.balance : x.balance)}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-t pt-1 text-sm font-medium">
        <span>Cash on hand</span>
        <span className="tabular-nums">{fmt.money(cashOnHand(data.filter((x) => !x.archived)))}</span>
      </p>
    </div>
  );
}
