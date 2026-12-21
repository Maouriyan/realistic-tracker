import { useEffect, useRef, useState } from "react";
import { CATEGORY_PALETTE } from "@/data/palette";
import { cn } from "@/lib/utils";

/** Swatches from the shared pastel palette, plus a native colour input for a custom colour. */
export function ColorPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (color: string) => void;
  /** Names the group for screen readers, e.g. the item being coloured. */
  label: string;
}) {
  // Dragging inside the native picker fires an input event per move. Keep the pick as a draft
  // and save it once it settles: on blur, or after a short pause.
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const latest = useRef(onChange);
  latest.current = onChange;
  const differs = draft.toLowerCase() !== value.toLowerCase();
  useEffect(() => {
    if (!differs) return;
    const timer = setTimeout(() => latest.current(draft), 300);
    return () => clearTimeout(timer);
  }, [draft, differs]);
  const isCustom = !CATEGORY_PALETTE.some((c) => c.toLowerCase() === value.toLowerCase());
  return (
    <div role="group" aria-label={`Colour for ${label}`} className="flex flex-wrap items-center gap-1.5">
      {CATEGORY_PALETTE.map((c) => {
        const selected = c.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            aria-pressed={selected}
            onClick={() => onChange(c)}
            style={{ backgroundColor: c }}
            className={cn(
              "size-6 rounded-full border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
            )}
          />
        );
      })}
      <input
        type="color"
        aria-label={`Custom colour for ${label}`}
        value={/^#[0-9a-f]{6}$/i.test(draft) ? draft : "#e5e7eb"}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => differs && onChange(draft)}
        className={cn("size-6 cursor-pointer rounded-full border border-border bg-transparent p-0", isCustom && "ring-2 ring-foreground ring-offset-1 ring-offset-background")}
      />
    </div>
  );
}
