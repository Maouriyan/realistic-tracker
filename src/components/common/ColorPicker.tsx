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
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#e5e7eb"}
        onChange={(e) => onChange(e.target.value)}
        className={cn("size-6 cursor-pointer rounded-full border border-border bg-transparent p-0", isCustom && "ring-2 ring-foreground ring-offset-1 ring-offset-background")}
      />
    </div>
  );
}
