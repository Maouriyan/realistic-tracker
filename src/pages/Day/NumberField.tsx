import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { parseDecimal } from "@/lib/parse";

/**
 * A number box that shows the formatted value, edits the raw one, and saves on blur or Enter.
 * An empty box clears the value (null).
 */
export function NumberField({
  value, format, onCommit, label, className,
}: {
  value: number | null;
  format: (n: number) => string;
  onCommit: (value: number | null) => void;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseDecimal(draft);
    setDraft(null);
    if (parsed === undefined) {
      toast.error(`“${draft}” isn't a number`);
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      aria-label={label}
      className={className}
      value={draft ?? (value === null ? "" : format(value))}
      onFocus={() => setDraft(value === null ? "" : String(value))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}
