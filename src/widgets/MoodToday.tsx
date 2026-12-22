import { MoodPicker } from "@/pages/Day/MoodPicker";
import { useToday } from "@/lib/useToday";

export function MoodToday() {
  const today = useToday();
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <p className="text-sm text-muted-foreground">How are you feeling today?</p>
      <MoodPicker date={today} compact />
    </div>
  );
}
