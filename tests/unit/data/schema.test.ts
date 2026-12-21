import { describe, expect, it } from "vitest";
import { TABLES, emptySnapshot, schemas } from "@/data/schema";

const base = { id: "x", createdAt: "2026-12-21T00:00:00.000Z", updatedAt: "2026-12-21T00:00:00.000Z" };

describe("schema", () => {
  it("has 23 tables, each with a schema and an empty snapshot slot", () => {
    expect(TABLES).toHaveLength(23);
    const snap = emptySnapshot();
    for (const t of TABLES) {
      expect(schemas[t], t).toBeDefined();
      expect(snap[t]).toEqual([]);
    }
  });

  it("moods: score 1-5 only", () => {
    expect(() => schemas.moods.parse({ ...base, date: "2026-12-21", score: 6 })).toThrow();
    expect(() => schemas.moods.parse({ ...base, date: "2026-12-21", score: 0 })).toThrow();
    expect(schemas.moods.parse({ ...base, date: "2026-12-21", score: 5 }).score).toBe(5);
    expect(() => schemas.moods.parse({ ...base, date: "2026-02-31", score: 3 })).toThrow();
  });

  const tx = {
    ...base,
    date: "2026-12-21",
    amount: 10,
    type: "expense" as const,
    moneyCategoryId: null,
    accountId: "a1",
    toAccountId: null,
    note: "",
  };

  it("transactions: defaults and nullable optionals", () => {
    const r = schemas.transactions.parse(tx);
    expect(r.reimbursable).toBe(false);
    expect(r.importBatchId).toBeNull();
    expect(r.importHash).toBeNull();
    expect(() => schemas.transactions.parse({ ...tx, amount: 0 })).toThrow();
  });

  it("transactions: transfer needs toAccountId", () => {
    expect(() => schemas.transactions.parse({ ...tx, type: "transfer" })).toThrow();
  });

  it("transactions: transfer cannot have accountId === toAccountId", () => {
    expect(() =>
      schemas.transactions.parse({ ...tx, type: "transfer", accountId: "a1", toAccountId: "a1" }),
    ).toThrow();
    expect(
      schemas.transactions.parse({ ...tx, type: "transfer", accountId: "a1", toAccountId: "a2" }).type,
    ).toBe("transfer");
  });

  it("transactions: transfer with null accountId is rejected", () => {
    expect(() =>
      schemas.transactions.parse({ ...tx, type: "transfer", accountId: null, toAccountId: "a2" }),
    ).toThrow();
  });

  it("dashboardLayout: layouts per breakpoint + hidden", () => {
    const item = { i: "clock", x: 0, y: 0, w: 2, h: 2 };
    const l = { ...base, id: "layout", layouts: { lg: [item], md: [], sm: [], xs: [] }, hidden: ["quote"] };
    expect(schemas.dashboardLayout.parse(l).hidden).toEqual(["quote"]);
    expect(() => schemas.dashboardLayout.parse({ ...l, layouts: { lg: [item] } })).toThrow();
  });

  it("receivablePayments rejects amount <= 0", () => {
    const p = { ...base, receivableId: "r1", date: "2026-12-21", toAccountId: null, note: "" };
    expect(() => schemas.receivablePayments.parse({ ...p, amount: 0 })).toThrow();
    expect(() => schemas.receivablePayments.parse({ ...p, amount: -5 })).toThrow();
    expect(schemas.receivablePayments.parse({ ...p, amount: 5 }).amount).toBe(5);
  });

  it("receivables validates kind and amount", () => {
    const r = {
      ...base, who: "Sam", kind: "lent", reason: "", amount: 100, date: "2026-12-21",
      dueDate: null, fromAccountId: null, transactionId: null, settledAt: null,
    };
    expect(schemas.receivables.parse(r).archived).toBe(false);
    expect(() => schemas.receivables.parse({ ...r, kind: "gift" })).toThrow();
    expect(() => schemas.receivables.parse({ ...r, amount: 0 })).toThrow();
  });

  it("settings: enums and singleton fields", () => {
    const s = {
      ...base, id: "settings", appName: "Realistic Tracker", currency: "INR", locale: "en-IN",
      weightUnit: "kg", weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7,
      lastBackupAt: null, onboarded: false, schemaVersion: 1, firstUsedAt: null, backupSnoozedUntil: null,
    };
    expect(schemas.settings.parse(s).schemaVersion).toBe(1);
    expect(() => schemas.settings.parse({ ...s, theme: "blue" })).toThrow();
    expect(() => schemas.settings.parse({ ...s, weekStart: "tue" })).toThrow();
  });

  it("settings: id must be 'settings'; currency and locale must be usable by Intl", () => {
    const s = {
      ...base, id: "settings", appName: "RT", currency: "INR", locale: "en-IN",
      weightUnit: "kg", weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7,
      lastBackupAt: null, onboarded: false, schemaVersion: 1, firstUsedAt: null, backupSnoozedUntil: null,
    };
    expect(() => schemas.settings.parse({ ...s, id: "other" })).toThrow();
    for (const currency of ["ABCD", "us dollar", "usd"]) {
      expect(() => schemas.settings.parse({ ...s, currency }), currency).toThrow();
    }
    for (const locale of ["en_US", "not a locale", ""]) {
      expect(() => schemas.settings.parse({ ...s, locale }), locale).toThrow();
    }
    expect(schemas.settings.parse({ ...s, currency: "USD", locale: "en-US" }).currency).toBe("USD");
  });

  it("dashboardLayout: id must be 'layout'", () => {
    const l = { ...base, id: "layout", layouts: { lg: [], md: [], sm: [], xs: [] }, hidden: [] };
    expect(schemas.dashboardLayout.parse(l).id).toBe("layout");
    expect(() => schemas.dashboardLayout.parse({ ...l, id: "x" })).toThrow();
  });

  it("accounts: kind enum excludes owed_to_me", () => {
    const a = { ...base, name: "HDFC", kind: "bank", balance: 5, sortOrder: 0 };
    expect(schemas.accounts.parse(a).archived).toBe(false);
    expect(() => schemas.accounts.parse({ ...a, kind: "owed_to_me" })).toThrow();
  });

  it("timeSlots: hour and half ranges", () => {
    const t = { ...base, date: "2026-12-21", hour: 7, half: 1, categoryId: "c1" };
    expect(schemas.timeSlots.parse(t).hour).toBe(7);
    expect(() => schemas.timeSlots.parse({ ...t, hour: 24 })).toThrow();
    expect(() => schemas.timeSlots.parse({ ...t, half: 2 })).toThrow();
  });
});
