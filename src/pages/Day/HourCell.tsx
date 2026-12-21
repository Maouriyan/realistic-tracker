import { memo } from "react";
import { CATEGORY_TEXT } from "@/data/palette";
import type { Row } from "@/data/schema";
import { cn } from "@/lib/utils";

export const CategoryChip = ({ category }: { category: Row<"categories"> | undefined }) => (
  <span
    className="block max-w-full truncate rounded px-1 text-[11px] leading-4"
    style={{ backgroundColor: category?.color ?? "#e5e7eb", color: CATEGORY_TEXT }}
  >
    {category?.label ?? "Unknown"}
  </span>
);

/**
 * One half-hour. Takes only primitives and a stable category map, so typing elsewhere on the
 * page, or moving focus, re-renders just the cells whose own state changed.
 */
export const HourCell = memo(function HourCell({
  idx, time, ids, cats, focusable, selected,
}: {
  idx: number;
  time: string;
  /** Category ids on this half-hour, comma-separated and already ordered. */
  ids: string;
  cats: Map<string, Row<"categories">>;
  focusable: boolean;
  selected: boolean;
}) {
  const list = ids ? ids.split(",") : [];
  const label = [time, ...list.map((id) => cats.get(id)?.label ?? "Unknown")].join(", ");
  return (
    <button
      type="button"
      data-idx={idx}
      tabIndex={focusable ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        "flex min-h-10 min-w-10 flex-1 flex-col justify-center gap-0.5 overflow-hidden rounded-md border border-input bg-background px-1 py-0.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected && "ring-2 ring-primary",
      )}
    >
      {list.map((id) => (
        <CategoryChip key={id} category={cats.get(id)} />
      ))}
    </button>
  );
});
