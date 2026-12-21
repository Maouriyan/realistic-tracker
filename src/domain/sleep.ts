import type { Row } from "@/data/schema";
import { addDays, type DateStr } from "@/lib/dates";

/**
 * Sleep for `date`: half-hours from 18:00 the previous day up to (not including) 18:00 on `date`.
 * Each half-hour counts 30 minutes once, however many sleep categories it carries.
 */
export function sleepMinutes(
  date: DateStr,
  slots: Row<"timeSlots">[],
  sleepCategoryIds: Set<string>,
): number {
  const prev = addDays(date, -1);
  const halves = new Set<string>();
  for (const s of slots) {
    if (!sleepCategoryIds.has(s.categoryId)) continue;
    const inWindow = (s.date === prev && s.hour >= 18) || (s.date === date && s.hour < 18);
    if (inWindow) halves.add(`${s.date}|${s.hour}|${s.half}`);
  }
  return halves.size * 30;
}

/** "7 h 30 m" */
export const formatDuration = (minutes: number): string => `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
