import { InfoButton } from "@/components/common/InfoButton";
import { useAdapter, useFormatters, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { setDailyBalance } from "@/data/repo/day";
import { balanceCheck, loggedExpense } from "@/domain/dailyBalance";
import { cashOnHand, isLiability } from "@/domain/money";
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

  const logged = loggedExpense(transactions);
  const check = balanceCheck(balances, date, logged);
  const canFill = accounts.some((x) => !x.archived && !isLiability(x.kind));
  const save = async (amount: number | null) =>
    (await runWrite("your balance", async () => { await setDailyBalance(a, date, amount); return true; })) === true;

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
          onClick={() => void save(cashOnHand(accounts))}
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
