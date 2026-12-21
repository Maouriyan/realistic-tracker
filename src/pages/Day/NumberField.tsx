import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useNumberParser } from "@/data/hooks";

/**
 * A number box that shows the formatted value, edits the raw one, and saves on blur or Enter.
 * An empty box clears the value (null). Text that isn't a number in the settings locale stays in
 * the box with an error under it, and nothing is saved. `onCommit` resolves true once saved; if
 * the save fails, the typed text comes back into the box so it can be tried again.
 */
export function NumberField({
  value, format, onCommit, label, className,
}: {
  value: number | null;
  format: (n: number) => string;
  onCommit: (value: number | null) => Promise<boolean>;
  label: string;
  className?: string;
}) {
  const num = useNumberParser();
  const errorId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const parsed = num.parse(draft);
    if (parsed === undefined) {
      setError(`“${draft.trim()}” isn't a number. Type it like ${num.example}.`);
      return;
    }
    setError(null);
    setDraft(null);
    if (parsed === value) return;
    const typed = draft;
    void onCommit(parsed).then((saved) => {
      if (!saved) setDraft((d) => d ?? typed);
    });
  };

  return (
    <div className="min-w-0 flex-1">
      <Input
        type="text"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={className}
        value={draft ?? (value === null ? "" : format(value))}
        onFocus={() => setDraft((d) => d ?? (value === null ? "" : num.toInput(value)))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
