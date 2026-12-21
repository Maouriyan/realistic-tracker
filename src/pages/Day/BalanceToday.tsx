import { InfoButton } from "@/components/common/InfoButton";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { setDailyBalance } from "@/data/repo/day";
import { balanceCheck } from "@/domain/dailyBalance";
import { cashOnHand, isLiability, round2 } from "@/domain/money";
import type { DateStr } from "@/lib/dates";
import { NumberField } from "./NumberField";

export const BALANCE_INFO =
  "Sometimes you just don't know how much is in your account. Note your total balance once a day. The drop from yesterday shows what you really spent, even the spending you forgot to log.";

export function BalanceToday({ date }: { date: DateStr }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: balances } = useRows("dailyBalances");
  const { data: transactions } = useRows("transactions", { eq: { date } });
  const { data: accounts } = useRows("accounts");

  // Every expense that left an account counts as logged, including ones to be paid back.
  const logged = round2(transactions.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0));
  const check = balanceCheck(balances, date, logged);
  const canFill = accounts.some((x) => !x.archived && !isLiability(x.kind));
  const save = (amount: number | null) => void runWrite("your balance", () => setDailyBalance(a, date, amount));

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <NumberField
          label="Balance today"
          className="h-10 flex-1"
          value={check.today ?? null}
          format={fmt.money}
          onCommit={save}
        />
        <InfoButton label="Why note a balance?">{BALANCE_INFO}</InfoButton>
      </div>
      {canFill && (
        <button
          type="button"
          className="text-sm text-primary underline-offset-4 hover:underline"
          onClick={() => save(cashOnHand(accounts))}
        >
          Fill from accounts
        </button>
      )}
      {check.spent !== undefined && (
        <p className="text-sm text-muted-foreground">
          Spent today: {fmt.money(check.spent)} · Logged: {fmt.money(logged)}
          {check.unlogged ? ` · Unlogged: ${fmt.money(check.unlogged)}` : ""}
        </p>
      )}
      {check.received !== undefined && (
        <p className="text-sm text-muted-foreground">+ received {fmt.money(check.received)}</p>
      )}
    </div>
  );
}
