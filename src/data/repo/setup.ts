import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import { CATEGORY_PALETTE } from "../palette";
import type { LocaleDefaults } from "../localeDefaults";
import { STARTER_SETS, WEIGHT_UNIT, type StarterSetKey } from "../starterSets";

const color = (i: number) => CATEGORY_PALETTE[i % CATEGORY_PALETTE.length];

/** Seeds the chosen starter set and the settings row in one transaction. */
export async function seedStarterSet(
  a: StorageAdapter,
  key: StarterSetKey,
  prefs: LocaleDefaults,
): Promise<void> {
  const set = STARTER_SETS[key];
  const now = new Date().toISOString();
  const stamps = () => ({ id: uuid(), createdAt: now, updatedAt: now });

  await a.transaction(
    ["settings", "categories", "habits", "metrics", "moneyCategories", "weeklyTaskGroups"],
    async (tx) => {
      const existing = await tx.get("settings", "settings");
      if (existing?.onboarded) throw new Error("Setup has already been completed");

      await tx.put("settings", {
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
      });
      await tx.putMany(
        "categories",
        set.categories.map((c, i) => ({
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
        set.habits.map((h, i) => ({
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
        set.metrics.map((m, i) => ({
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
        set.moneyCategories.map((m, i) => ({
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
        set.weeklyGroups.map((label, i) => ({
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
