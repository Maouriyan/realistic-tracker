import { z } from "zod";
import { isValidDateStr } from "@/lib/dates";

export const TABLES = [
  "settings", "categories", "timeSlots", "habits", "habitLogs", "moods", "metrics", "metricLogs",
  "accounts", "accountLogs", "dailyBalances", "moneyCategories", "transactions", "receivables",
  "receivablePayments", "taskBlocks", "dailyTasks", "weeklyTaskGroups", "weeklyTasks", "journal",
  "dashboardLayout", "importRules", "importMappings",
] as const;

// ---- enums (exported for reuse) ----
export const ACCOUNT_KINDS = ["bank", "cash", "savings", "credit_card"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
export const TX_TYPES = ["expense", "income", "transfer"] as const;
export type TxType = (typeof TX_TYPES)[number];
export const HABIT_KINDS = ["build", "avoid"] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];
export const MONEY_CATEGORY_KINDS = ["expense", "income"] as const;
export type MoneyCategoryKind = (typeof MONEY_CATEGORY_KINDS)[number];
export const RECEIVABLE_KINDS = ["lent", "reimbursement", "other"] as const;
export type ReceivableKind = (typeof RECEIVABLE_KINDS)[number];
export const ACCOUNT_LOG_ACTIONS = ["created", "updated", "reconciled", "transaction", "merge", "import adjustment"] as const;
export type AccountLogAction = (typeof ACCOUNT_LOG_ACTIONS)[number];
export const IMPORT_SOURCES = ["calendar", "bank"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

// ---- field helpers ----
const dateStr = z.string().refine(isValidDateStr, "must be a valid date (YYYY-MM-DD)");
const isoTs = z.string().min(1);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:mm");
const money = z.number().finite().positive();
const sortOrder = z.number().int();
const currencyCode = z
  .string()
  .regex(/^[A-Z]{3}$/, "must be a 3-letter uppercase ISO code")
  .refine((c) => {
    try {
      new Intl.NumberFormat("en", { style: "currency", currency: c });
      return true;
    } catch {
      return false;
    }
  }, "unknown currency");
const localeTag = z.string().refine((l) => {
  try {
    return Intl.getCanonicalLocales(l).length === 1;
  } catch {
    return false;
  }
}, "must be a valid locale such as en-US");
const layoutItems = z.array(
  z.object({ i: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
);
const stamps = { createdAt: isoTs, updatedAt: isoTs };
const obj = <T extends z.ZodRawShape>(shape: T) => z.object({ id: z.string().min(1), ...stamps, ...shape });
/** Singleton tables have a fixed id. */
const singleton = <I extends string, T extends z.ZodRawShape>(id: I, shape: T) =>
  z.object({ id: z.literal(id), ...stamps, ...shape });

const defs = {
  settings: singleton("settings", {
    appName: z.string().min(1),
    currency: currencyCode,
    locale: localeTag,
    weightUnit: z.enum(["kg", "lb"]),
    weekStart: z.enum(["mon", "sun"]),
    clock: z.enum(["12h", "24h"]),
    theme: z.enum(THEMES),
    backupReminderDays: z.number().int().min(1).default(7),
    lastBackupAt: isoTs.nullable(),
    onboarded: z.boolean().default(false),
    schemaVersion: z.number().int(),
    firstUsedAt: isoTs.nullable(),
    backupSnoozedUntil: isoTs.nullable(),
  }),
  categories: obj({
    label: z.string().min(1),
    color: z.string().min(1),
    countsAsSleep: z.boolean().default(false),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  timeSlots: obj({
    date: dateStr,
    hour: z.number().int().min(0).max(23),
    half: z.union([z.literal(0), z.literal(1)]),
    categoryId: z.string().min(1),
  }),
  habits: obj({
    label: z.string().min(1),
    kind: z.enum(HABIT_KINDS),
    target: z.number().int().min(1).default(1),
    unit: z.string().nullable(),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  habitLogs: obj({ date: dateStr, habitId: z.string().min(1), count: z.number().int().min(0) }),
  moods: obj({ date: dateStr, score: z.number().int().min(1).max(5) }),
  metrics: obj({
    label: z.string().min(1),
    unit: z.string(),
    decimals: z.number().int().min(0).max(6),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  metricLogs: obj({ date: dateStr, metricId: z.string().min(1), value: z.number().finite() }),
  accounts: obj({
    name: z.string().min(1),
    kind: z.enum(ACCOUNT_KINDS),
    balance: z.number().finite(),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  accountLogs: obj({
    accountId: z.string().min(1),
    at: isoTs,
    action: z.enum(ACCOUNT_LOG_ACTIONS),
    balance: z.number().finite(),
    previousBalance: z.number().finite().nullable(),
  }),
  dailyBalances: obj({ date: dateStr, amount: z.number().finite() }),
  moneyCategories: obj({
    label: z.string().min(1),
    kind: z.enum(MONEY_CATEGORY_KINDS),
    color: z.string().min(1),
    monthlyBudget: z.number().finite().min(0).nullable(),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  transactions: obj({
    date: dateStr,
    amount: money,
    type: z.enum(TX_TYPES),
    reimbursable: z.boolean().default(false),
    moneyCategoryId: z.string().min(1).nullable(),
    accountId: z.string().min(1).nullable(),
    toAccountId: z.string().min(1).nullable(),
    note: z.string(),
    importBatchId: z.string().nullable().default(null),
    importHash: z.string().nullable().default(null),
  }).superRefine((t, ctx) => {
    if (t.type !== "transfer") return;
    if (!t.accountId) {
      ctx.addIssue({ code: "custom", path: ["accountId"], message: "a transfer needs a source account" });
    }
    if (!t.toAccountId) {
      ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "a transfer needs a destination account" });
    } else if (t.accountId === t.toAccountId) {
      ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "a transfer needs two different accounts" });
    }
  }),
  receivables: obj({
    who: z.string().min(1),
    kind: z.enum(RECEIVABLE_KINDS),
    reason: z.string(),
    amount: money,
    date: dateStr,
    dueDate: dateStr.nullable(),
    fromAccountId: z.string().min(1).nullable(),
    transactionId: z.string().min(1).nullable(),
    settledAt: isoTs.nullable(),
    archived: z.boolean().default(false),
  }),
  receivablePayments: obj({
    receivableId: z.string().min(1),
    date: dateStr,
    amount: money,
    toAccountId: z.string().min(1).nullable(),
    note: z.string(),
  }),
  taskBlocks: obj({ date: dateStr, title: z.string().min(1), start: hhmm, end: hhmm, sortOrder }),
  dailyTasks: obj({
    blockId: z.string().min(1),
    text: z.string(),
    done: z.boolean().default(false),
    sortOrder,
  }),
  weeklyTaskGroups: obj({
    label: z.string().min(1),
    color: z.string().min(1),
    sortOrder,
    archived: z.boolean().default(false),
  }),
  weeklyTasks: obj({
    weekStart: dateStr,
    groupId: z.string().min(1),
    text: z.string(),
    done: z.boolean().default(false),
    sortOrder,
  }),
  journal: obj({ date: dateStr, text: z.string() }),
  dashboardLayout: singleton("layout", {
    layouts: z.object({
      lg: layoutItems,
      md: layoutItems,
      sm: layoutItems,
      xs: layoutItems,
    }),
    hidden: z.array(z.string()),
  }),
  importRules: obj({
    source: z.enum(IMPORT_SOURCES),
    match: z.string().min(1),
    targetId: z.string().min(1),
  }),
  // `mapping` is a BankMapping (defined in Task 18); opaque here.
  importMappings: obj({ bankName: z.string().min(1), mapping: z.unknown() }),
} satisfies Record<(typeof TABLES)[number], z.ZodType>;

export type TableName = (typeof TABLES)[number];
export type Row<T extends TableName> = z.infer<(typeof defs)[T]>;
export type Snapshot = { [K in TableName]: Row<K>[] };

export const schemas: { [K in TableName]: z.ZodType<Row<K>> } = defs;

export function emptySnapshot(): Snapshot {
  return Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Snapshot;
}
