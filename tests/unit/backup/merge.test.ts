import { describe, expect, it } from "vitest";
import { duplicateLabelIssues, merge } from "@/backup/merge";
import { habitLogId, metricLogId, slotId } from "@/data/ids";
import { emptySnapshot, type Row, type Snapshot } from "@/data/schema";

const OLD = "2026-01-01T00:00:00.000Z";
const MID = "2026-06-01T00:00:00.000Z";
const NEW = "2026-12-01T00:00:00.000Z";

const habit = (id: string, label: string, updatedAt = OLD): Row<"habits"> => ({
  id, label, kind: "build", target: 1, unit: null, sortOrder: 0, archived: false, createdAt: OLD, updatedAt,
});
const journal = (date: string, text: string, updatedAt: string): Row<"journal"> => ({
  id: `j:${date}`, date, text, createdAt: OLD, updatedAt,
});
const snap = (patch: Partial<Snapshot>): Snapshot => ({ ...emptySnapshot(), ...patch });

describe("merge", () => {
  it("incoming newer wins", () => {
    const { result, summary } = merge(
      snap({ journal: [journal("2026-03-01", "old text", MID)] }),
      snap({ journal: [journal("2026-03-01", "new text", NEW)] }),
    );
    expect(result.journal).toHaveLength(1);
    expect(result.journal[0].text).toBe("new text");
    expect(summary.journal).toEqual({ added: 0, updated: 1, unchanged: 0, removed: 0 });
  });

  it("keeps current when it is newer", () => {
    const { result, summary } = merge(
      snap({ journal: [journal("2026-03-01", "mine", NEW)] }),
      snap({ journal: [journal("2026-03-01", "theirs", MID)] }),
    );
    expect(result.journal[0].text).toBe("mine");
    expect(summary.journal).toEqual({ added: 0, updated: 0, unchanged: 1, removed: 0 });
  });

  it("an incoming row as old as the current one does not win (a tie keeps what is here)", () => {
    const { result, summary } = merge(
      snap({ journal: [journal("2026-03-01", "mine", NEW)] }),
      snap({ journal: [journal("2026-03-01", "from the file", NEW)] }),
    );
    expect(result.journal[0].text).toBe("mine");
    expect(summary.journal).toEqual({ added: 0, updated: 0, unchanged: 1, removed: 0 });
  });

  it("current-only rows kept", () => {
    const { result, summary } = merge(
      snap({ journal: [journal("2026-03-01", "only here", MID)] }),
      snap({ journal: [journal("2026-03-02", "only there", MID)] }),
    );
    expect(result.journal.map((j) => j.text).sort()).toEqual(["only here", "only there"]);
    expect(summary.journal).toEqual({ added: 1, updated: 0, unchanged: 0, removed: 0 });
  });

  it("setup label match merges instead of duplicating", () => {
    const { result, summary } = merge(
      snap({ habits: [habit("h-current", "Water", MID)] }),
      snap({ habits: [habit("h-incoming", " water ", NEW)] }),
    );
    expect(result.habits).toHaveLength(1);
    expect(result.habits[0].id).toBe("h-current");
    expect(summary.habits).toEqual({ added: 0, updated: 1, unchanged: 0, removed: 0 });
  });

  it("a label-matched habit's logs attach to the current id with rebuilt natural ids", () => {
    const log: Row<"habitLogs"> = {
      id: habitLogId("2026-03-01", "h-incoming"), date: "2026-03-01", habitId: "h-incoming", count: 3,
      createdAt: OLD, updatedAt: NEW,
    };
    const { result } = merge(
      snap({ habits: [habit("h-current", "Water")] }),
      snap({ habits: [habit("h-incoming", "Water")], habitLogs: [log] }),
    );
    expect(result.habits).toHaveLength(1);
    expect(result.habitLogs).toHaveLength(1);
    expect(result.habitLogs[0]).toMatchObject({
      id: habitLogId("2026-03-01", "h-current"), habitId: "h-current", count: 3,
    });
  });

  it("remaps every foreign key and natural id (categories, metrics, accounts, money categories, groups)", () => {
    const base = { createdAt: OLD, updatedAt: OLD };
    const cur = snap({
      categories: [{ id: "c1", label: "Work", color: "#fff", countsAsSleep: false, sortOrder: 0, archived: false, ...base }],
      metrics: [{ id: "m1", label: "Weight", unit: "kg", decimals: 1, sortOrder: 0, archived: false, ...base }],
      accounts: [{ id: "a1", name: "Bank", kind: "bank", balance: 5, sortOrder: 0, archived: false, ...base }],
      moneyCategories: [{ id: "mc1", label: "Food", kind: "expense", color: "#fff", monthlyBudget: null, sortOrder: 0, archived: false, ...base }],
      weeklyTaskGroups: [{ id: "g1", label: "Home", color: "#fff", sortOrder: 0, archived: false, ...base }],
    });
    const inc = snap({
      categories: [{ ...cur.categories[0], id: "c2" }],
      metrics: [{ ...cur.metrics[0], id: "m2" }],
      accounts: [{ ...cur.accounts[0], id: "a2", name: "BANK" }, { ...cur.accounts[0], id: "a3", name: "Wallet" }],
      moneyCategories: [{ ...cur.moneyCategories[0], id: "mc2" }],
      weeklyTaskGroups: [{ ...cur.weeklyTaskGroups[0], id: "g2" }],
      timeSlots: [{ id: slotId("2026-03-01", 9, 1, "c2"), date: "2026-03-01", hour: 9, half: 1, categoryId: "c2", ...base }],
      metricLogs: [{ id: metricLogId("2026-03-01", "m2"), date: "2026-03-01", metricId: "m2", value: 70, ...base }],
      accountLogs: [{ id: "al1", accountId: "a2", at: OLD, action: "created", balance: 5, previousBalance: null, ...base }],
      transactions: [{
        id: "t1", date: "2026-03-01", amount: 4, type: "transfer", reimbursable: false, moneyCategoryId: "mc2",
        accountId: "a2", toAccountId: "a3", note: "", importBatchId: null, importHash: null, ...base,
      }],
      receivables: [{
        id: "r1", who: "Sam", kind: "lent", reason: "", amount: 9, date: "2026-03-01", dueDate: null,
        fromAccountId: "a2", transactionId: null, settledAt: null, archived: false, ...base,
      }],
      receivablePayments: [{ id: "rp1", receivableId: "r1", date: "2026-03-02", amount: 1, toAccountId: "a2", note: "", ...base }],
      weeklyTasks: [{ id: "w1", weekStart: "2026-02-23", groupId: "g2", text: "x", done: false, sortOrder: 0, ...base }],
      importRules: [
        { id: "ir1", source: "calendar", match: "gym", targetId: "c2", ...base },
        { id: "ir2", source: "bank", match: "cafe", targetId: "mc2", ...base },
      ],
    });
    const { result } = merge(cur, inc);
    expect(result.categories).toHaveLength(1);
    expect(result.accounts.map((a) => a.id).sort()).toEqual(["a1", "a3"]);
    expect(result.timeSlots[0]).toMatchObject({ id: "ts:2026-03-01:9:1:c1", categoryId: "c1" });
    expect(result.metricLogs[0]).toMatchObject({ id: "ml:2026-03-01:m1", metricId: "m1" });
    expect(result.accountLogs[0].accountId).toBe("a1");
    expect(result.transactions[0]).toMatchObject({ moneyCategoryId: "mc1", accountId: "a1", toAccountId: "a3" });
    expect(result.receivables[0].fromAccountId).toBe("a1");
    expect(result.receivablePayments[0].toAccountId).toBe("a1");
    expect(result.weeklyTasks[0].groupId).toBe("g1");
    expect(result.importRules.map((r) => r.targetId).sort()).toEqual(["c1", "mc1"]);
  });

  it("settings follow updatedAt but stay onboarded", () => {
    const s = (updatedAt: string, appName: string, onboarded: boolean): Row<"settings"> => ({
      id: "settings", createdAt: OLD, updatedAt, appName, currency: "USD", locale: "en-US", weightUnit: "kg",
      weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7, lastBackupAt: null, onboarded,
      schemaVersion: 1, firstUsedAt: null, backupSnoozedUntil: null,
    });
    const { result } = merge(snap({ settings: [s(MID, "Mine", true)] }), snap({ settings: [s(NEW, "Theirs", false)] }));
    expect(result.settings[0]).toMatchObject({ appName: "Theirs", onboarded: true });
  });

  it("summary counts", () => {
    const { summary } = merge(
      snap({ habits: [habit("h1", "A", NEW), habit("h2", "B", MID), habit("h3", "Only mine")] }),
      snap({ habits: [habit("h1", "A", MID), habit("h2", "B2", NEW), habit("h4", "C")] }),
    );
    expect(summary.habits).toEqual({ added: 1, updated: 1, unchanged: 1, removed: 0 });
    expect(summary.journal).toEqual({ added: 0, updated: 0, unchanged: 0, removed: 0 });
  });

  it("a current habit renamed in the backup is not claimed by a new habit that reuses its old label", () => {
    // Device B renamed id1 "Water" to "Hydrate" and added a fresh "Water" (id2).
    const { result } = merge(
      snap({ habits: [habit("id1", "Water")] }),
      snap({ habits: [habit("id1", "Hydrate", NEW), habit("id2", "Water", NEW)] }),
    );
    expect(result.habits.map((h) => [h.id, h.label]).sort()).toEqual([["id1", "Hydrate"], ["id2", "Water"]]);
  });

  it("the same rename-then-recreate case for accounts, with transfers keeping two accounts", () => {
    const base = { createdAt: OLD, updatedAt: NEW };
    const account = (id: string, name: string): Row<"accounts"> => ({ id, name, kind: "bank", balance: 0, sortOrder: 0, archived: false, ...base });
    const { result } = merge(
      snap({ accounts: [{ ...account("id1", "Bank"), updatedAt: OLD }] }),
      snap({
        accounts: [account("id1", "Savings"), account("id2", "Bank")],
        transactions: [{
          id: "t1", date: "2026-03-01", amount: 4, type: "transfer", reimbursable: false, moneyCategoryId: null,
          accountId: "id1", toAccountId: "id2", note: "", importBatchId: null, importHash: null, ...base,
        }],
      }),
    );
    expect(result.accounts.map((a) => [a.id, a.name]).sort()).toEqual([["id1", "Savings"], ["id2", "Bank"]]);
    expect(result.transactions[0]).toMatchObject({ accountId: "id1", toAccountId: "id2" });
  });
});

describe("duplicateLabelIssues", () => {
  it("names the table and label when a merge would give two of the same", () => {
    const { result } = merge(
      snap({ habits: [habit("id1", "Water"), habit("id2", "Hydrate")] }),
      snap({ habits: [habit("id1", "Hydrate", NEW)] }),
    );
    expect(duplicateLabelIssues(result)).toEqual([
      "Merging would give two habits called “Hydrate”. Rename one in the backup or here, then try again.",
    ]);
  });

  it("finds nothing in a clean snapshot", () => {
    expect(duplicateLabelIssues(snap({ habits: [habit("a", "A"), habit("b", "B")] }))).toEqual([]);
  });
});

describe("merge settles account balances", () => {
  const account = (balance: number, updatedAt: string): Row<"accounts"> => ({
    id: "a1", name: "Bank", kind: "bank", balance, sortOrder: 0, archived: false, createdAt: OLD, updatedAt,
  });
  const tx = (id: string, amount: number, updatedAt = MID): Row<"transactions"> => ({
    id, date: "2026-03-01", amount, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: "a1",
    toAccountId: null, note: "", importBatchId: null, importHash: null, createdAt: updatedAt, updatedAt,
  });

  it("current row wins: its balance plus the backup-only rows, logged once as a merge", () => {
    const { result, summary } = merge(
      snap({ accounts: [account(900, NEW)], transactions: [tx("t-mine", 100)] }),
      snap({ accounts: [account(950, MID)], transactions: [tx("t-theirs", 50)] }),
      "2027-01-01T00:00:00.000Z",
    );
    expect(result.accounts[0]).toMatchObject({ balance: 850, updatedAt: "2027-01-01T00:00:00.000Z" });
    expect(result.accountLogs).toEqual([
      expect.objectContaining({ accountId: "a1", action: "merge", previousBalance: 900, balance: 850, at: "2027-01-01T00:00:00.000Z" }),
    ]);
    expect(summary.accounts).toEqual({ added: 0, updated: 1, unchanged: 0, removed: 0 });
    expect(summary.accountLogs.added).toBe(1);
  });

  it("a money row both sides have with different amounts adds nothing: winner's row, winner's balance", () => {
    const { result } = merge(
      snap({ accounts: [account(880, NEW)], transactions: [tx("t1", 120, NEW)] }),
      snap({ accounts: [account(900, MID)], transactions: [tx("t1", 100, MID)] }),
    );
    expect(result.transactions[0].amount).toBe(120);
    expect(result.accounts[0].balance).toBe(880);
    expect(result.accountLogs).toEqual([]);
  });

  it("an account only one side has keeps its own balance", () => {
    const other = { ...account(10, MID), id: "a2", name: "Wallet" };
    const { result } = merge(snap({}), snap({ accounts: [other], transactions: [{ ...tx("t1", 5), accountId: "a2" }] }));
    expect(result.accounts[0].balance).toBe(10);
    expect(result.accountLogs).toEqual([]);
  });

  it("a money row pointing at an account neither side has is skipped, not thrown on", () => {
    const { result } = merge(
      snap({ accounts: [account(100, NEW)] }),
      snap({ accounts: [account(100, MID)], transactions: [{ ...tx("t1", 5), accountId: "gone" }] }),
    );
    expect(result.accounts[0].balance).toBe(100);
  });
});
