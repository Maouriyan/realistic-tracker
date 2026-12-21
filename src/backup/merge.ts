import { habitLogId, metricLogId, slotId } from "@/data/ids";
import { TABLES, emptySnapshot, type Snapshot, type TableName } from "@/data/schema";
import type { DateStr } from "@/lib/dates";

export type MergeCounts = { added: number; updated: number; unchanged: number };
export type MergeSummary = Record<TableName, MergeCounts>;

type Stamped = { id: string; createdAt: string; updatedAt: string };

/** Setup tables that rows link to, and the field holding the label that identifies an item. */
const LABEL_FIELD = {
  categories: "label",
  habits: "label",
  metrics: "label",
  moneyCategories: "label",
  weeklyTaskGroups: "label",
  accounts: "name",
} as const;
type SetupTable = keyof typeof LABEL_FIELD;
const SETUP_TABLES = Object.keys(LABEL_FIELD) as SetupTable[];

const norm = (s: string) => s.trim().toLowerCase();
const labelOf = (table: SetupTable, row: unknown) => norm(String((row as Record<string, unknown>)[LABEL_FIELD[table]]));

/** A string of every column but the two stamps, in a fixed key order, for comparing content. */
function contentKey(row: object): string {
  const rest = Object.fromEntries(Object.entries(row).filter(([k]) => k !== "createdAt" && k !== "updatedAt"));
  return JSON.stringify(rest, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/**
 * An incoming setup item or account can match a current one by label while carrying another id.
 * Re-point it at the current id everywhere in the incoming snapshot, including natural-key ids
 * that embed an id, so its logs attach to the current item instead of duplicating or dangling.
 */
function remapIncoming(current: Snapshot, incoming: Snapshot): Snapshot {
  const out: Snapshot = { ...incoming };
  const ids = new Map<SetupTable, Map<string, string>>();

  for (const table of SETUP_TABLES) {
    const have = new Set(current[table].map((r) => r.id));
    // A current id the backup also carries is that same item, possibly renamed; it is never a label match
    // for a different incoming row, or two incoming rows would end up sharing one id.
    const incomingIds = new Set(incoming[table].map((r) => r.id));
    const byLabel = new Map<string, string>();
    for (const r of current[table]) if (!incomingIds.has(r.id)) byLabel.set(labelOf(table, r), r.id);
    const map = new Map<string, string>();
    ids.set(table, map);
    (out as Record<SetupTable, Stamped[]>)[table] = (incoming[table] as Stamped[]).map((r) => {
      if (have.has(r.id)) return r;
      const match = byLabel.get(labelOf(table, r));
      if (!match) return r;
      map.set(r.id, match);
      return { ...r, id: match };
    });
  }

  const to = (table: SetupTable, id: string) => ids.get(table)!.get(id) ?? id;
  const toNullable = (table: SetupTable, id: string | null) => (id === null ? null : to(table, id));

  out.timeSlots = incoming.timeSlots.map((r) => {
    const categoryId = to("categories", r.categoryId);
    return { ...r, categoryId, id: slotId(r.date as DateStr, r.hour, r.half, categoryId) };
  });
  out.habitLogs = incoming.habitLogs.map((r) => {
    const habitId = to("habits", r.habitId);
    return { ...r, habitId, id: habitLogId(r.date as DateStr, habitId) };
  });
  out.metricLogs = incoming.metricLogs.map((r) => {
    const metricId = to("metrics", r.metricId);
    return { ...r, metricId, id: metricLogId(r.date as DateStr, metricId) };
  });
  out.accountLogs = incoming.accountLogs.map((r) => ({ ...r, accountId: to("accounts", r.accountId) }));
  out.transactions = incoming.transactions.map((r) => ({
    ...r,
    moneyCategoryId: toNullable("moneyCategories", r.moneyCategoryId),
    accountId: toNullable("accounts", r.accountId),
    toAccountId: toNullable("accounts", r.toAccountId),
  }));
  out.receivables = incoming.receivables.map((r) => ({ ...r, fromAccountId: toNullable("accounts", r.fromAccountId) }));
  out.receivablePayments = incoming.receivablePayments.map((r) => ({ ...r, toAccountId: toNullable("accounts", r.toAccountId) }));
  out.weeklyTasks = incoming.weeklyTasks.map((r) => ({ ...r, groupId: to("weeklyTaskGroups", r.groupId) }));
  out.importRules = incoming.importRules.map((r) => ({
    ...r,
    targetId: to(r.source === "calendar" ? "categories" : "moneyCategories", r.targetId),
  }));
  return out;
}

/**
 * Combines the current data with a backup. Rows match by id; a setup item or account also matches
 * by label (trimmed, case-insensitive). When both sides have a row, the incoming one wins if its
 * `updatedAt` is empty or newer. Rows only on the current side are kept. Balances come with the
 * winning Accounts row; transactions are not re-applied.
 */
export function merge(current: Snapshot, incoming: Snapshot): { result: Snapshot; summary: MergeSummary } {
  // The data is being used, so a restored settings row is never "not onboarded".
  const settled: Snapshot = { ...incoming, settings: incoming.settings.map((s) => ({ ...s, onboarded: true })) };
  const source = remapIncoming(current, settled);
  const result = emptySnapshot();
  const summary = {} as MergeSummary;

  for (const table of TABLES) {
    const rows = [...(current[table] as Stamped[])];
    const position = new Map(rows.map((r, i) => [r.id, i] as const));
    const counts: MergeCounts = { added: 0, updated: 0, unchanged: 0 };
    for (const inc of source[table] as Stamped[]) {
      const at = position.get(inc.id);
      if (at === undefined) {
        position.set(inc.id, rows.length);
        rows.push(inc);
        counts.added++;
        continue;
      }
      const cur = rows[at];
      const incomingWins = !inc.updatedAt || inc.updatedAt > cur.updatedAt;
      if (incomingWins && contentKey(inc) !== contentKey(cur)) {
        rows[at] = inc;
        counts.updated++;
      } else counts.unchanged++;
    }
    (result as Record<TableName, unknown[]>)[table] = rows;
    summary[table] = counts;
  }
  result.settings = result.settings.map((s) => ({ ...s, onboarded: true }));
  return { result, summary };
}


const PLURALS: Record<SetupTable, string> = {
  categories: "categories", habits: "habits", metrics: "numbers", moneyCategories: "money categories",
  weeklyTaskGroups: "groups", accounts: "accounts",
};

/** One message per label that two rows of the same setup table share (trimmed, case-insensitive). */
export function duplicateLabelIssues(snapshot: Snapshot): string[] {
  const out: string[] = [];
  for (const table of SETUP_TABLES) {
    const seen = new Map<string, string>();
    const reported = new Set<string>();
    for (const row of snapshot[table]) {
      const key = labelOf(table, row);
      const shown = String((row as unknown as Record<string, unknown>)[LABEL_FIELD[table]]).trim();
      if (seen.has(key) && !reported.has(key)) {
        reported.add(key);
        out.push(`Merging would give two ${PLURALS[table]} called “${seen.get(key)}”. Rename one in the backup or here, then try again.`);
      }
      if (!seen.has(key)) seen.set(key, shown);
    }
  }
  return out;
}
