import type { StorageAdapter } from "../adapter";

type LabelTable = "categories" | "habits" | "metrics" | "moneyCategories" | "weeklyTaskGroups" | "accounts";

const NOUNS: Record<LabelTable, string> = {
  categories: "category",
  habits: "habit",
  metrics: "number",
  moneyCategories: "money category",
  weeklyTaskGroups: "group",
  accounts: "account",
};

/** Joins several time categories in one Hours cell of a backup (see src/backup/layout.ts). */
export const LABEL_JOINER = " + ";

/** A label the user has to change; its message says how. */
export class LabelRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LabelRuleError";
  }
}

export class DuplicateLabelError extends Error {
  constructor(
    public label: string,
    noun = "item",
  ) {
    super(`${/^[aeiou]/i.test(noun) ? "An" : "A"} ${noun} called “${label}” already exists`);
    this.name = "DuplicateLabelError";
  }
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Labels are unique per setup type (case-insensitive, trimmed), archived rows included,
 * because backups link rows by label. Accounts compare `name`; the rest compare `label`.
 * A time category's label also can't contain LABEL_JOINER.
 */
export async function assertUniqueLabel(
  a: StorageAdapter,
  table: LabelTable,
  label: string,
  exceptId?: string,
): Promise<void> {
  if (table === "categories" && label.includes(LABEL_JOINER)) {
    throw new LabelRuleError(
      "A time category's name can't contain “ + ”: backups use it to join categories. Try “&” or “and”.",
    );
  }
  const wanted = norm(label);
  const rows: { id: string; name?: string; label?: string }[] =
    table === "accounts" ? await a.list("accounts") : await a.list(table);
  const clash = rows.some(
    (r) => r.id !== exceptId && norm((table === "accounts" ? r.name : r.label) ?? "") === wanted,
  );
  if (clash) throw new DuplicateLabelError(label.trim(), NOUNS[table]);
}
