import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";
import type { AccountLogAction } from "@/data/schema";
import { isLiability, cleanMoney } from "@/domain/money";
import { instantRange, type DateRange } from "./helpers";
import { Panel, RangePicker } from "./shared";

const ACTION_LABEL: Record<AccountLogAction, string> = {
  created: "Created", updated: "Updated", reconciled: "Reconciled", transaction: "Transaction",
  merge: "Backup merged", "import adjustment": "Import kept balance",
};

export function AccountHistory({ range, onRange }: { range: DateRange; onRange: (r: DateRange) => void }) {
  const fmt = useFormatters();
  const { data: logs } = useRows("accountLogs", { range: { field: "at", ...instantRange(range) } });
  const { data: accounts } = useRows("accounts");
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rows = [...logs].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));

  return (
    <div className="space-y-4">
      <RangePicker value={range} onChange={onRange} />
      <Panel title="Account history">
        {rows.length === 0 ? (
          <EmptyState>No account changes in this range. Balances change when you add transactions or reconcile an account.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Account history" className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th scope="col" className="py-1 font-medium">When</th>
                  <th scope="col" className="py-1 font-medium">Account</th>
                  <th scope="col" className="py-1 font-medium">What</th>
                  <th scope="col" className="py-1 text-right font-medium">Balance</th>
                  <th scope="col" className="py-1 text-right font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const account = byId.get(l.accountId);
                  const when = new Date(l.at);
                  const change = l.previousBalance === null ? null : cleanMoney(l.balance - l.previousBalance);
                  return (
                    <tr key={l.id} className="border-t">
                      <td className="whitespace-nowrap py-1">
                        {fmt.date(`${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}`, "short")}{" "}
                        {fmt.clockTime(when)}
                      </td>
                      <td className="py-1">{account?.name ?? "Removed account"}</td>
                      <td className="py-1">{ACTION_LABEL[l.action]}</td>
                      <td className="py-1 text-right tabular-nums">
                        {fmt.money(l.balance)}{account && isLiability(account.kind) ? " owed" : ""}
                      </td>
                      <td className="py-1 text-right tabular-nums">
                        {change === null ? "—" : change > 0 ? `+${fmt.money(change)}` : fmt.money(change)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
