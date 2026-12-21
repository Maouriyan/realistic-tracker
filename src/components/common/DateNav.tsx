import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, isValidDateStr, toDateStr, type DateStr } from "@/lib/dates";

/** Previous / Today / Next buttons and a native date picker. */
export function DateNav({ date, onChange }: { date: DateStr; onChange: (date: DateStr) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Previous day" onClick={() => onChange(addDays(date, -1))}>
        <ChevronLeft />
      </Button>
      <Button variant="outline" className="h-10" onClick={() => onChange(toDateStr(new Date()))}>
        Today
      </Button>
      <Button variant="outline" size="icon" className="h-10 w-10" aria-label="Next day" onClick={() => onChange(addDays(date, 1))}>
        <ChevronRight />
      </Button>
      <Input
        type="date"
        aria-label="Go to date"
        className="h-10 w-auto"
        value={date}
        onChange={(e) => isValidDateStr(e.target.value) && onChange(e.target.value)}
      />
    </div>
  );
}
