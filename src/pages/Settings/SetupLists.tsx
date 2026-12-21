import { ListEditor, type FieldSpec } from "@/components/common/ListEditor";
import { ACCOUNT_KINDS, HABIT_KINDS, MONEY_CATEGORY_KINDS } from "@/data/schema";

const color: FieldSpec = { type: "color", key: "color", label: "Colour" };
const options = (values: readonly string[], names: Record<string, string>) =>
  values.map((value) => ({ value, label: names[value] }));

const HABIT_KIND_NAMES = { build: "Build", avoid: "Avoid" };
const MONEY_KIND_NAMES = { expense: "Expense", income: "Income" };
const ACCOUNT_KIND_NAMES = { bank: "Bank", cash: "Cash", savings: "Savings", credit_card: "Credit card" };

export const CategoriesEditor = () => (
  <ListEditor table="categories" fields={[color, { type: "toggle", key: "countsAsSleep", label: "Counts as sleep" }]} />
);

export const HabitsEditor = () => (
  <ListEditor
    table="habits"
    fields={[
      { type: "select", key: "kind", label: "Kind", options: options(HABIT_KINDS, HABIT_KIND_NAMES) },
      { type: "number", key: "target", label: "Daily target", min: 1, integer: true, defaultValue: 1 },
      { type: "text", key: "unit", label: "Unit", nullable: true },
    ]}
  />
);

export const MetricsEditor = () => (
  <ListEditor
    table="metrics"
    fields={[
      { type: "text", key: "unit", label: "Unit" },
      { type: "number", key: "decimals", label: "Decimals", min: 0, max: 6, integer: true, defaultValue: 0 },
    ]}
  />
);

export const MoneyCategoriesEditor = () => (
  <ListEditor
    table="moneyCategories"
    fields={[
      { type: "select", key: "kind", label: "Kind", options: options(MONEY_CATEGORY_KINDS, MONEY_KIND_NAMES) },
      color,
      { type: "number", key: "monthlyBudget", label: "Monthly budget", min: 0, nullable: true },
    ]}
  />
);

export const WeeklyGroupsEditor = () => <ListEditor table="weeklyTaskGroups" fields={[color]} />;

/** Balances change through Reconcile on the Money page; only a new account asks for a starting balance. */
export const AccountsEditor = () => (
  <ListEditor
    table="accounts"
    fields={[
      { type: "select", key: "kind", label: "Kind", options: options(ACCOUNT_KINDS, ACCOUNT_KIND_NAMES) },
      { type: "number", key: "balance", label: "Starting balance", defaultValue: 0, createOnly: true },
    ]}
  />
);
