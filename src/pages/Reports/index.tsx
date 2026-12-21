import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AccountHistory } from "./AccountHistory";
import { BalanceReport } from "./BalanceReport";
import { HabitsReport } from "./HabitsReport";
import { HoursReport } from "./HoursReport";
import { MetricsReport } from "./MetricsReport";
import { MoodPixels } from "./MoodPixels";
import { RawTables } from "./RawTables";
import { SpendingReport } from "./SpendingReport";
import { lastDays, type DateRange } from "./helpers";
import { useToday } from "@/lib/useToday";

export default function ReportsPage() {
  const today = useToday();
  // One range shared by the tabs that take a range; month and year tabs keep their own.
  const [range, setRange] = useState<DateRange>(() => lastDays(today));
  const shared = { range, onRange: setRange };
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      <Tabs defaultValue="hours" className="space-y-4">
        <div className="overflow-x-auto">
          <TabsList>
            <TabsTrigger value="hours">Hours</TabsTrigger>
            <TabsTrigger value="numbers">Numbers</TabsTrigger>
            <TabsTrigger value="habits">Habits</TabsTrigger>
            <TabsTrigger value="mood">Mood</TabsTrigger>
            <TabsTrigger value="balance">Balance</TabsTrigger>
            <TabsTrigger value="spending">Spending</TabsTrigger>
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="raw">Raw</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="hours"><HoursReport {...shared} /></TabsContent>
        <TabsContent value="numbers"><MetricsReport {...shared} /></TabsContent>
        <TabsContent value="habits"><HabitsReport /></TabsContent>
        <TabsContent value="mood"><MoodPixels /></TabsContent>
        <TabsContent value="balance"><BalanceReport {...shared} /></TabsContent>
        <TabsContent value="spending"><SpendingReport /></TabsContent>
        <TabsContent value="accounts"><AccountHistory {...shared} /></TabsContent>
        <TabsContent value="raw"><RawTables {...shared} /></TabsContent>
      </Tabs>
    </section>
  );
}
