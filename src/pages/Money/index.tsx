import { useEffect, type ReactNode } from "react";
import { useSearch } from "@tanstack/react-router";
import { useFormatters, useRows } from "@/data/hooks";
import { cashOnHand, netWorth, totalsByKind } from "@/domain/money";
import { owedEntries, totalOutstanding } from "@/domain/owed";
import { toDateStr } from "@/lib/dates";
import { Accounts } from "./Accounts";
import { Budgets } from "./Budgets";
import { OwedToMe } from "./OwedToMe";
import { Transactions } from "./Transactions";

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}

function Summary({ today }: { today: string }) {
  const fmt = useFormatters();
  const { data: accounts } = useRows("accounts");
  const { data: receivables } = useRows("receivables");
  const { data: payments } = useRows("receivablePayments");
  const owed = totalOutstanding(owedEntries(receivables, payments, today).filter((e) => e.status !== "settled"));

  const tiles: [string, number][] = [
    ["Net worth", netWorth(accounts, owed)],
    ["Cash on hand", cashOnHand(accounts)],
    ["Owed to me", owed],
    ["Card debt", totalsByKind(accounts).credit_card],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, value]) => (
        <div
          key={label} role="group" aria-label={label}
          className={`rounded-lg border p-3 ${label === "Owed to me" ? "border-primary bg-primary/5" : "bg-card"}`}
        >
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold tabular-nums">{fmt.money(value)}</p>
        </div>
      ))}
    </div>
  );
}

export default function MoneyPage() {
  const fmt = useFormatters();
  const today = toDateStr(new Date());
  const month = today.slice(0, 7);
  const search = useSearch({ strict: false }) as { section?: string };

  // The dashboard's overdue banner links here with ?section=owed.
  useEffect(() => {
    if (search.section === "owed") document.getElementById("owed-to-me")?.scrollIntoView({ block: "start" });
  }, [search.section]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Money</h1>
      <Summary today={today} />
      <Section title="Owed to me" id="owed-to-me"><OwedToMe today={today} /></Section>
      <Section title="Accounts"><Accounts /></Section>
      <Section title="This month">
        <p className="text-sm text-muted-foreground">{fmt.monthYear(`${month}-01`)}</p>
        <Budgets month={month} />
      </Section>
      <Section title="Transactions"><Transactions today={today} /></Section>
    </div>
  );
}
