import type { Row } from "@/data/schema";

type Slot = Pick<Row<"timeSlots">, "hour" | "half" | "categoryId">;

/** Each slot row is 0.5 h, so a half-hour with two categories gives 0.5 h to each. */
export function hoursByCategory(slots: Slot[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of slots) out.set(s.categoryId, (out.get(s.categoryId) ?? 0) + 0.5);
  return out;
}

/** Distinct half-hours with anything logged, in hours. */
export function loggedHours(slots: Slot[]): number {
  return new Set(slots.map((s) => `${s.hour}-${s.half}`)).size * 0.5;
}

/** Category ids per half-hour, keyed "H-h" (e.g. "9-1" is 09:30). */
export function daySlotsMap(slots: Slot[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of slots) {
    const key = `${s.hour}-${s.half}`;
    const list = out.get(key);
    if (list) list.push(s.categoryId);
    else out.set(key, [s.categoryId]);
  }
  return out;
}
