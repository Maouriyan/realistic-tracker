import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { Row, TableName } from "../schema";
import { assertUniqueLabel } from "./labels";
import { createAccount } from "./money";
import { CATEGORY_PALETTE } from "../palette";
import type { LocaleDefaults } from "../localeDefaults";
import { STARTER_SETS, WEIGHT_UNIT, type StarterSetKey } from "../starterSets";

const color = (i: number) => CATEGORY_PALETTE[i % CATEGORY_PALETTE.length];

/** Seeds the chosen starter set and the settings row in one transaction. */
/** A set-up settings row from locale defaults (what onboarding writes). */
export function defaultSettings(prefs: LocaleDefaults, now: string): Row<"settings"> {
  return {
    id: "settings",
    createdAt: now,
    updatedAt: now,
    appName: "Realistic Tracker",
    currency: prefs.currency,
    locale: prefs.locale,
    weightUnit: prefs.weightUnit,
    weekStart: prefs.weekStart,
    clock: prefs.clock,
    theme: "system",
    backupReminderDays: 7,
    lastBackupAt: null,
    onboarded: true,
    schemaVersion: 1,
    firstUsedAt: now,
    backupSnoozedUntil: null,
  };
}

type StarterTable = "categories" | "habits" | "metrics" | "moneyCategories" | "weeklyTaskGroups";

export async function seedStarterSet(
  a: StorageAdapter,
  key: StarterSetKey,
  prefs: LocaleDefaults,
): Promise<void> {
  const set = STARTER_SETS[key];
  const now = new Date().toISOString();
  const stamps = () => ({ id: uuid(), createdAt: now, updatedAt: now });
  const norm = (label: string) => label.trim().toLowerCase();

  await a.transaction(
    ["settings", "categories", "habits", "metrics", "moneyCategories", "weeklyTaskGroups"],
    async (tx) => {
      const existing = await tx.get("settings", "settings");
      if (existing?.onboarded) throw new Error("Setup has already been completed");

      await tx.put("settings", defaultSettings(prefs, now));
      // Labels already here (say, from a restore) are kept, not repeated; new ones go after them.
      const fresh = async <T extends { label: string }>(table: StarterTable, items: T[]) => {
        const rows = await tx.list(table);
        const taken = new Set(rows.map((r) => norm(r.label)));
        const after = rows.reduce((m, r) => Math.max(m, r.sortOrder + 1), 0);
        const out: { item: T; order: number }[] = [];
        for (const item of items) {
          if (taken.has(norm(item.label))) continue;
          taken.add(norm(item.label));
          out.push({ item, order: after + out.length });
        }
        return out;
      };
      await tx.putMany(
        "categories",
        (await fresh("categories", set.categories)).map(({ item: c, order: i }) => ({
          ...stamps(),
          label: c.label,
          color: color(i),
          countsAsSleep: c.countsAsSleep ?? false,
          sortOrder: i,
          archived: false,
        })),
      );
      await tx.putMany(
        "habits",
        (await fresh("habits", set.habits)).map(({ item: h, order: i }) => ({
          ...stamps(),
          label: h.label,
          kind: h.kind,
          target: h.target ?? 1,
          unit: h.unit ?? null,
          sortOrder: i,
          archived: false,
        })),
      );
      await tx.putMany(
        "metrics",
        (await fresh("metrics", set.metrics)).map(({ item: m, order: i }) => ({
          ...stamps(),
          label: m.label,
          unit: m.unit === WEIGHT_UNIT ? prefs.weightUnit : m.unit,
          decimals: m.decimals,
          sortOrder: i,
          archived: false,
        })),
      );
      await tx.putMany(
        "moneyCategories",
        (await fresh("moneyCategories", set.moneyCategories)).map(({ item: m, order: i }) => ({
          ...stamps(),
          label: m.label,
          kind: m.kind,
          color: color(i),
          monthlyBudget: null,
          sortOrder: i,
          archived: false,
        })),
      );
      await tx.putMany(
        "weeklyTaskGroups",
        (await fresh("weeklyTaskGroups", set.weeklyGroups.map((label) => ({ label })))).map(({ item: { label }, order: i }) => ({
          ...stamps(),
          label,
          color: color(i),
          sortOrder: i,
          archived: false,
        })),
      );
    },
  );
}

// ---- setup editors: create, rename, reorder, archive, delete forever ----

export type SetupTable =
  | "categories" | "habits" | "metrics" | "moneyCategories" | "weeklyTaskGroups" | "accounts";

/** What the editors supply when creating a row; ids, stamps and archive state are filled in here. */
export type SetupInput<T extends SetupTable> = Omit<Row<T>, "id" | "createdAt" | "updatedAt" | "sortOrder" | "archived"> & {
  sortOrder?: number;
};

/** Editable fields after creation. An account's balance only changes through reconciling. */
export type SetupPatch<T extends SetupTable> = Partial<
  Omit<Row<T>, "id" | "createdAt" | "updatedAt" | "sortOrder" | "archived" | "balance">
>;

type LooseRow = Record<string, unknown> & { id: string; sortOrder: number };
type Loose = {
  list(table: TableName, filter?: { eq?: Record<string, unknown> }): Promise<LooseRow[]>;
  get(table: TableName, id: string): Promise<LooseRow | undefined>;
  put(table: TableName, row: Record<string, unknown>): Promise<void>;
  putMany(table: TableName, rows: Record<string, unknown>[]): Promise<void>;
  deleteMany(table: TableName, ids: string[]): Promise<void>;
};
const loose = (a: StorageAdapter) => a as unknown as Loose;

export const labelKey = (table: SetupTable): "name" | "label" => (table === "accounts" ? "name" : "label");

const nowIso = () => new Date().toISOString();

async function mustGet(tx: Loose, table: SetupTable, id: string): Promise<LooseRow> {
  const row = await tx.get(table, id);
  if (!row) throw new Error("That item no longer exists");
  return row;
}

export async function createItem<T extends SetupTable>(
  a: StorageAdapter,
  table: T,
  input: SetupInput<T>,
): Promise<Row<T>> {
  if (table === "accounts") {
    return (await createAccount(a, input as unknown as SetupInput<"accounts">)) as Row<T>;
  }
  return a.transaction([table], async (t) => {
    const tx = loose(t);
    const key = labelKey(table);
    const label = String((input as Record<string, unknown>)[key] ?? "");
    await assertUniqueLabel(t, table, label);
    const at = nowIso();
    const sortOrder =
      input.sortOrder ?? Math.max(-1, ...(await tx.list(table)).map((r) => r.sortOrder)) + 1;
    const row = { archived: false, ...input, [key]: label.trim(), sortOrder, id: uuid(), createdAt: at, updatedAt: at };
    await tx.put(table, row);
    return row as unknown as Row<T>;
  });
}

export async function updateItem<T extends SetupTable>(
  a: StorageAdapter,
  table: T,
  id: string,
  patch: SetupPatch<T>,
): Promise<void> {
  await a.transaction([table], async (t) => {
    const tx = loose(t);
    const old = await mustGet(tx, table, id);
    const next: Record<string, unknown> = { ...old, ...patch, updatedAt: nowIso() };
    const key = labelKey(table);
    if (key in patch) {
      const label = String(next[key] ?? "");
      await assertUniqueLabel(t, table, label, id);
      next[key] = label.trim();
    }
    await tx.put(table, next);
  });
}

export async function renameItem(a: StorageAdapter, table: SetupTable, id: string, label: string): Promise<void> {
  await updateItem(a, table, id, { [labelKey(table)]: label } as SetupPatch<SetupTable>);
}

/** Gives the listed rows sortOrder 0..n-1 in the given order. Rows not listed are left alone. */
export async function reorder(a: StorageAdapter, table: SetupTable, orderedIds: string[]): Promise<void> {
  await a.transaction([table], async (t) => {
    const tx = loose(t);
    const at = nowIso();
    for (const [i, id] of orderedIds.entries()) {
      const row = await tx.get(table, id);
      if (row && row.sortOrder !== i) await tx.put(table, { ...row, sortOrder: i, updatedAt: at });
    }
  });
}

async function setArchived(a: StorageAdapter, table: SetupTable, id: string, archived: boolean): Promise<void> {
  await a.transaction([table], async (t) => {
    const tx = loose(t);
    const old = await mustGet(tx, table, id);
    await tx.put(table, { ...old, archived, updatedAt: nowIso() });
  });
}

export const archiveItem = (a: StorageAdapter, table: SetupTable, id: string) => setArchived(a, table, id, true);
export const unarchiveItem = (a: StorageAdapter, table: SetupTable, id: string) => setArchived(a, table, id, false);

// ---- delete forever ----

/** Rows in these tables are deleted with their owner; the others are kept and just unlinked. */
export type DependentTable = TableName | "transfers";

export const REMOVED_WITH: Record<SetupTable, DependentTable[]> = {
  categories: ["timeSlots", "importRules"],
  habits: ["habitLogs"],
  metrics: ["metricLogs"],
  moneyCategories: ["importRules"],
  accounts: ["accountLogs", "transfers"],
  weeklyTaskGroups: ["weeklyTasks"],
};

const TOUCHED: Record<SetupTable, TableName[]> = {
  categories: ["categories", "timeSlots", "importRules"],
  habits: ["habits", "habitLogs"],
  metrics: ["metrics", "metricLogs"],
  moneyCategories: ["moneyCategories", "transactions", "importRules"],
  accounts: ["accounts", "accountLogs", "transactions", "receivables", "receivablePayments"],
  weeklyTaskGroups: ["weeklyTaskGroups", "weeklyTasks"],
};

/** Rows a delete forever would remove or unlink, as `{ table, count }`, omitting empty tables. */
export async function countDependents(
  a: StorageAdapter,
  table: SetupTable,
  id: string,
): Promise<{ table: DependentTable; count: number }[]> {
  const tx = loose(a);
  const n = async (t: TableName, eq: Record<string, unknown>) => (await tx.list(t, { eq })).length;
  let out: { table: DependentTable; count: number }[];
  switch (table) {
    case "categories":
      out = [
        { table: "timeSlots", count: await n("timeSlots", { categoryId: id }) },
        { table: "importRules", count: await n("importRules", { source: "calendar", targetId: id }) },
      ];
      break;
    case "habits":
      out = [{ table: "habitLogs", count: await n("habitLogs", { habitId: id }) }];
      break;
    case "metrics":
      out = [{ table: "metricLogs", count: await n("metricLogs", { metricId: id }) }];
      break;
    case "moneyCategories":
      out = [
        { table: "transactions", count: await n("transactions", { moneyCategoryId: id }) },
        { table: "importRules", count: await n("importRules", { source: "bank", targetId: id }) },
      ];
      break;
    case "accounts": {
      const txs = [
        ...(await tx.list("transactions", { eq: { accountId: id } })),
        ...(await tx.list("transactions", { eq: { toAccountId: id } })),
      ];
      const unique = new Map(txs.map((r) => [r.id, r]));
      const transfers = [...unique.values()].filter((r) => r.type === "transfer").length;
      out = [
        { table: "transactions", count: unique.size - transfers },
        { table: "transfers", count: transfers },
        { table: "receivables", count: await n("receivables", { fromAccountId: id }) },
        { table: "receivablePayments", count: await n("receivablePayments", { toAccountId: id }) },
        { table: "accountLogs", count: await n("accountLogs", { accountId: id }) },
      ];
      break;
    }
    case "weeklyTaskGroups":
      out = [{ table: "weeklyTasks", count: await n("weeklyTasks", { groupId: id }) }];
      break;
  }
  return out.filter((d) => d.count > 0);
}

/**
 * Removes the item for good, in one transaction. Dependents either go with it (see REMOVED_WITH)
 * or are kept and unlinked. Deleting an account also deletes the transfers into or out of it.
 */
export async function deleteForever(a: StorageAdapter, table: SetupTable, id: string): Promise<void> {
  await a.transaction(TOUCHED[table], async (t) => {
    const tx = loose(t);
    const at = nowIso();
    const removeWhere = async (dep: TableName, eq: Record<string, unknown>) =>
      tx.deleteMany(dep, (await tx.list(dep, { eq })).map((r) => r.id));
    const unlink = async (dep: TableName, field: string) => {
      for (const r of await tx.list(dep, { eq: { [field]: id } })) {
        await tx.put(dep, { ...r, [field]: null, updatedAt: at });
      }
    };

    switch (table) {
      case "categories":
        await removeWhere("timeSlots", { categoryId: id });
        await removeWhere("importRules", { source: "calendar", targetId: id });
        break;
      case "habits":
        await removeWhere("habitLogs", { habitId: id });
        break;
      case "metrics":
        await removeWhere("metricLogs", { metricId: id });
        break;
      case "moneyCategories":
        await unlink("transactions", "moneyCategoryId");
        await removeWhere("importRules", { source: "bank", targetId: id });
        break;
      case "accounts": {
        // A transfer can't exist with one end missing, so those go; the other account's stored
        // balance is left as it is. Income and expenses stay, just without an account.
        for (const field of ["accountId", "toAccountId"]) {
          for (const r of await tx.list("transactions", { eq: { [field]: id } })) {
            if (r.type === "transfer") await tx.deleteMany("transactions", [r.id]);
            else await tx.put("transactions", { ...r, [field]: null, updatedAt: at });
          }
        }
        await unlink("receivables", "fromAccountId");
        await unlink("receivablePayments", "toAccountId");
        await removeWhere("accountLogs", { accountId: id });
        break;
      }
      case "weeklyTaskGroups":
        await removeWhere("weeklyTasks", { groupId: id });
        break;
    }
    await tx.deleteMany(table, [id]);
  });
}

// ---- preferences ----

export type SettingsPatch = Partial<
  Pick<Row<"settings">, "appName" | "currency" | "locale" | "weightUnit" | "weekStart" | "clock" | "theme" | "backupReminderDays" | "lastBackupAt" | "backupSnoozedUntil">
>;

export async function updateSettings(a: StorageAdapter, patch: SettingsPatch): Promise<void> {
  await a.transaction(["settings"], async (tx) => {
    const old = await tx.get("settings", "settings");
    if (!old) throw new Error("Settings have not been created yet");
    await tx.put("settings", { ...old, ...patch, updatedAt: nowIso() });
  });
}

// ---- import rules ----

export async function createImportRule(
  a: StorageAdapter,
  input: { source: Row<"importRules">["source"]; match: string; targetId: string },
): Promise<Row<"importRules">> {
  const at = nowIso();
  const row = { id: uuid(), ...input, match: input.match.trim(), createdAt: at, updatedAt: at };
  await a.put("importRules", row);
  return row;
}

export async function updateImportRule(
  a: StorageAdapter,
  id: string,
  patch: { match?: string; targetId?: string },
): Promise<void> {
  await a.transaction(["importRules"], async (tx) => {
    const old = await tx.get("importRules", id);
    if (!old) throw new Error("That rule no longer exists");
    await tx.put("importRules", {
      ...old, ...patch, match: (patch.match ?? old.match).trim(), updatedAt: nowIso(),
    });
  });
}

/** Undo of deleteImportRule: puts the same row (same id) back. */
export async function restoreImportRule(a: StorageAdapter, row: Row<"importRules">): Promise<void> {
  await a.transaction(["importRules"], (tx) => tx.put("importRules", row));
}

export async function deleteImportRule(a: StorageAdapter, id: string): Promise<Row<"importRules"> | undefined> {
  return a.transaction(["importRules"], async (tx) => {
    const old = await tx.get("importRules", id);
    await tx.delete("importRules", id);
    return old;
  });
}

/**
 * Applies a calendar import in one transaction: the planned time slots plus any rules the user
 * chose to keep. A keyword that already has a calendar rule (any case) is not added twice.
 */
export async function applyCalendarImport(
  a: StorageAdapter,
  slots: Row<"timeSlots">[],
  newRules: { match: string; targetId: string }[],
): Promise<{ slots: number; rules: number }> {
  return a.transaction(["timeSlots", "importRules"], async (tx) => {
    await tx.putMany("timeSlots", slots);
    const known = new Set(
      (await tx.list("importRules", { eq: { source: "calendar" } })).map((r) => r.match.trim().toLowerCase()),
    );
    let rules = 0;
    for (const r of newRules) {
      const key = r.match.trim().toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      await createImportRule(tx, { source: "calendar", match: r.match, targetId: r.targetId });
      rules++;
    }
    return { slots: slots.length, rules };
  });
}
