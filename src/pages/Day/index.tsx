import type { ReactNode } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { DateNav } from "@/components/common/DateNav";
import { useFormatters } from "@/data/hooks";
import { toDateStr, type DateStr } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { BalanceToday } from "./BalanceToday";
import { DayTransactions } from "./DayTransactions";
import { HabitList } from "./HabitList";
import { HourGrid } from "./HourGrid";
import { JournalBox } from "./JournalBox";
import { MoodPicker } from "./MoodPicker";
import { Numbers } from "./Numbers";
import { TaskBlocks } from "./TaskBlocks";

function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn("space-y-3 rounded-lg border bg-card p-4 text-card-foreground", className)}>
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}

export default function DayPage() {
  const fmt = useFormatters();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { date?: string };
  const date: DateStr = search.date ?? toDateStr(new Date());
  const go = (next: DateStr) => void navigate({ to: "/day", search: { date: next } });

  // Phones stack the sections in this order; from lg the hours sit left and the rest stack right.
  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Day</h1>
        <p className="text-sm text-muted-foreground">{fmt.weekday(date)}, {fmt.date(date, "long")}</p>
        <DateNav date={date} onChange={go} />
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:[&>*:not(:first-child)]:col-start-2">
        <Section title="Hours" className="lg:row-span-7"><HourGrid key={date} date={date} /></Section>
        <Section title="Habits"><HabitList date={date} /></Section>
        <Section title="Mood"><MoodPicker date={date} /></Section>
        <Section title="Numbers"><Numbers date={date} /></Section>
        <Section title="Balance today"><BalanceToday date={date} /></Section>
        <Section title="Money"><DayTransactions key={date} date={date} /></Section>
        <Section title="Tasks"><TaskBlocks key={date} date={date} /></Section>
        <Section title="Journal"><JournalBox date={date} /></Section>
      </div>
    </div>
  );
}
