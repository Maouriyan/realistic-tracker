import { toDateStr } from "@/lib/dates";
import { MoodPicker } from "@/pages/Day/MoodPicker";

export function MoodToday() {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">How are you feeling today?</p>
      <MoodPicker date={toDateStr(new Date())} />
    </div>
  );
}
