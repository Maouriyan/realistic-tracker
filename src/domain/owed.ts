import type { ReceivableKind, Row } from "@/data/schema";
import { outstanding, receivableStatus, cleanMoney } from "./money";

export const RECEIVABLE_KIND_LABEL: Record<ReceivableKind, string> = {
  lent: "Lent",
  reimbursement: "Reimbursement",
  other: "Other",
};

export interface OwedEntry {
  receivable: Row<"receivables">;
  payments: Row<"receivablePayments">[];
  received: number;
  outstanding: number;
  status: ReturnType<typeof receivableStatus>;
}

/** Case-insensitive, trim-insensitive identity of a person. */
export const personKey = (who: string): string => who.trim().toLowerCase();

/** Every non-archived receivable with its payments, status and amounts worked out. */
export function owedEntries(
  receivables: Row<"receivables">[],
  payments: Row<"receivablePayments">[],
  today: string,
): OwedEntry[] {
  const byReceivable = new Map<string, Row<"receivablePayments">[]>();
  for (const p of payments) byReceivable.set(p.receivableId, [...(byReceivable.get(p.receivableId) ?? []), p]);
  return receivables
    .filter((r) => !r.archived)
    .map((receivable) => {
      const own = (byReceivable.get(receivable.id) ?? []).sort((x, y) => x.date.localeCompare(y.date));
      return {
        receivable,
        payments: own,
        received: cleanMoney(own.reduce((s, p) => s + p.amount, 0)),
        outstanding: outstanding(receivable, own),
        status: receivableStatus(receivable, own, today),
      };
    });
}

/** Overdue first, then the oldest date first. */
export function sortOpen(entries: OwedEntry[]): OwedEntry[] {
  return [...entries].sort(
    (x, y) =>
      Number(y.status === "overdue") - Number(x.status === "overdue") ||
      x.receivable.date.localeCompare(y.receivable.date),
  );
}

export const totalOutstanding = (entries: OwedEntry[]): number =>
  cleanMoney(entries.reduce((s, e) => s + e.outstanding, 0));

/** Distinct people, grouped case-insensitively; shown as their most-used spelling (ties: the first alphabetically). */
export function peopleOf(entries: OwedEntry[]): { key: string; name: string }[] {
  const spellings = new Map<string, Map<string, number>>();
  for (const e of entries) {
    const name = e.receivable.who.trim();
    const key = personKey(name);
    const counts = spellings.get(key) ?? new Map<string, number>();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    spellings.set(key, counts);
  }
  return [...spellings]
    .map(([key, counts]) => ({
      key,
      name: [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0],
    }))
    .sort((x, y) => x.name.localeCompare(y.name));
}
