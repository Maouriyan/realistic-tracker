import type { Half } from "@/data/repo/day";

/** Half-hour index 0–47: hour * 2 + half. */
export const CELLS = 48;
export const halfOf = (idx: number): Half => ({ hour: idx >> 1, half: (idx & 1) as 0 | 1 });

/**
 * A selection of half-hours.
 * - `rect: false` (tapped start and end): every half-hour from the first to the last, in time order.
 * - `rect: true` (Shift+arrows): the block of rows and columns between anchor and end.
 * `done` is false while a tapped range is still waiting for its end.
 */
export type Selection = { anchor: number; end: number; rect: boolean; done: boolean };

export function selectedIndexes(sel: Selection | null): number[] {
  if (!sel) return [];
  const out: number[] = [];
  if (!sel.rect) {
    const [lo, hi] = sel.anchor <= sel.end ? [sel.anchor, sel.end] : [sel.end, sel.anchor];
    for (let i = lo; i <= hi; i++) out.push(i);
    return out;
  }
  const [r1, r2] = [sel.anchor >> 1, sel.end >> 1].sort((x, y) => x - y);
  const [c1, c2] = [sel.anchor & 1, sel.end & 1].sort((x, y) => x - y);
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(r * 2 + c);
  return out;
}

/** Arrow keys: up/down move an hour, left/right switch between the two halves of the hour. */
export function moveIndex(idx: number, key: string): number {
  switch (key) {
    case "ArrowUp": return idx - 2 >= 0 ? idx - 2 : idx;
    case "ArrowDown": return idx + 2 < CELLS ? idx + 2 : idx;
    case "ArrowLeft": return idx & ~1;
    case "ArrowRight": return idx | 1;
    default: return idx;
  }
}
