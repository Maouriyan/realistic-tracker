import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Archived } from "./Archived";
import { Data } from "./Data";
import { ImportRules } from "./ImportRules";
import { Preferences } from "./Preferences";
import {
  AccountsEditor, CategoriesEditor, HabitsEditor, MetricsEditor, MoneyCategoriesEditor, WeeklyGroupsEditor,
} from "./SetupLists";

const SECTIONS = [
  { value: "preferences", label: "Preferences", body: <Preferences /> },
  { value: "categories", label: "Time categories", body: <CategoriesEditor /> },
  { value: "habits", label: "Habits", body: <HabitsEditor /> },
  { value: "numbers", label: "Numbers", body: <MetricsEditor /> },
  { value: "money-categories", label: "Money categories", body: <MoneyCategoriesEditor /> },
  { value: "weekly-groups", label: "Weekly groups", body: <WeeklyGroupsEditor /> },
  { value: "accounts", label: "Accounts", body: <AccountsEditor /> },
  { value: "import-rules", label: "Import rules", body: <ImportRules /> },
  { value: "archived", label: "Archived", body: <Archived /> },
  { value: "data", label: "Data", body: <Data /> },
];

export default function SettingsPage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Tabs defaultValue="preferences" className="space-y-4">
        {/* Scrolls sideways on a phone instead of wrapping into a tall block. */}
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max justify-start">
            {SECTIONS.map((s) => (
              <TabsTrigger key={s.value} value={s.value} className="h-9">{s.label}</TabsTrigger>
            ))}
          </TabsList>
        </div>
        {SECTIONS.map((s) => (
          <TabsContent key={s.value} value={s.value} className="mt-0">
            <h2 className="mb-3 text-lg font-medium">{s.label}</h2>
            {s.body}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
