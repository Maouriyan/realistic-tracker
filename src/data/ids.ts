import type { DateStr } from "@/lib/dates";

export function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const slotId = (date: DateStr, hour: number, half: 0 | 1, categoryId: string) =>
  `ts:${date}:${hour}:${half}:${categoryId}`;
export const habitLogId = (date: DateStr, habitId: string) => `hl:${date}:${habitId}`;
export const moodId = (date: DateStr) => `mood:${date}`;
export const metricLogId = (date: DateStr, metricId: string) => `ml:${date}:${metricId}`;
export const balanceId = (date: DateStr) => `bal:${date}`;
export const journalId = (date: DateStr) => `j:${date}`;
