import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import { setDailyBalance, setHabitCount, setMetric, setMood, toggleSlot } from "@/data/repo/day";
import { addReimbursableExpense, addTransaction, createAccount, reconcileAccount } from "@/data/repo/money";
import { addDays, toDateStr } from "@/lib/dates";
import * as csv from "@/lib/csv";

async function setup(locale = "en-GB") {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults(locale), currency: "USD", clock: "24h" });
  return a;
}

function renderReports(a: Awaited<ReturnType<typeof setup>>) {
  return render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/reports"] })} />);
}

// jsdom has no layout, so give the charts' container a size; otherwise recharts warns about 0x0.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Reports page", () => {
  it("mood pixels renders 365 cells for 2026 with 2 filled", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 12) });
    const a = await setup();
    await setMood(a, "2026-12-21", 4);
    await setMood(a, "2026-03-05", 2);
    await setMood(a, "2025-06-01", 5); // another year: not shown
    const user = userEvent.setup();
    const { container } = renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Mood" }));
    const grid = await screen.findByRole("group", { name: "Mood by day, 2026" });
    await waitFor(() => expect(grid.querySelectorAll("[data-filled='true']")).toHaveLength(2));
    expect(grid.querySelectorAll("[data-pixel]")).toHaveLength(365);
    expect(grid.querySelectorAll("[role='img']")).toHaveLength(0); // one summary instead of 365 labelled cells
    expect(grid).toHaveAccessibleDescription("2 days logged in 2026, average mood 3.0 out of 5. Colours: red is 1, green is 5.");
    expect(within(grid).getByTitle("21 Dec: 4")).toBeInTheDocument();
    expect(within(grid).getByTitle("5 Mar: 2")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-filled='false']")).toHaveLength(363);
  });

  it("hours tab default range is last 30 days", async () => {
    const a = await setup();
    const list = vi.spyOn(a, "list");
    renderReports(a);
    const today = toDateStr(new Date());
    await waitFor(() =>
      expect(list).toHaveBeenCalledWith("timeSlots", { range: { field: "date", from: addDays(today, -29), to: today } }),
    );
    expect(list.mock.calls.filter(([t]) => t === "timeSlots").every(([, f]) => f?.range)).toBe(true);
    expect(await screen.findByLabelText("From")).toHaveValue(addDays(today, -29));
    expect(screen.getByLabelText("To")).toHaveValue(today);
  });

  it("hours tab totals hours per category in the range", async () => {
    const a = await setup();
    const work = await createItem(a, "categories", { label: "Work", color: "#bbf7d0", countsAsSleep: false });
    const today = toDateStr(new Date());
    await toggleSlot(a, today, 9, 0, work.id, true);
    await toggleSlot(a, today, 9, 1, work.id, true);
    await toggleSlot(a, addDays(today, -40), 9, 0, work.id, true); // outside the range
    renderReports(a);
    const list = await screen.findByRole("list", { name: "Hours by category" });
    expect(await within(list).findByText(/Work · 1\.0 h/)).toBeInTheDocument();
  });

  it("spending leaves out reimbursable expenses and shows them as waiting to be paid back", async () => {
    const a = await setup("en-US");
    const food = await createItem(a, "moneyCategories", { label: "Food", kind: "expense", color: "#fde68a", monthlyBudget: null });
    const acct = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    const today = toDateStr(new Date());
    const base = { date: today, type: "expense" as const, reimbursable: false, moneyCategoryId: food.id, accountId: acct.id, toAccountId: null, note: "", importBatchId: null, importHash: null };
    await addTransaction(a, { ...base, amount: 40 });
    await addReimbursableExpense(a, { ...base, amount: 25 }, { who: "Sam" });
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Spending" }));
    const waiting = await screen.findByRole("group", { name: "Waiting to be paid back" });
    expect(await within(waiting).findByText("$25.00")).toBeInTheDocument();
    const byCategory = screen.getByRole("list", { name: "Spending by category" });
    expect(await within(byCategory).findByText(/Food · \$40\.00/)).toBeInTheDocument();
  });

  it("accounts tab lists account history with the change", async () => {
    const a = await setup("en-US");
    const acct = await createAccount(a, { name: "Bank", kind: "bank", balance: 100 });
    await reconcileAccount(a, acct.id, 130);
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Accounts" }));
    const table = await screen.findByRole("table", { name: "Account history" });
    const rows = await within(table).findAllByRole("row");
    expect(rows).toHaveLength(3); // header + 2 entries
    expect(within(table).getByText("+$30.00")).toBeInTheDocument();
    expect(within(table).getByText("Reconciled")).toBeInTheDocument();
  });

  it("raw tab exports a bounded table for the range and a setup table in full", async () => {
    const a = await setup();
    await createItem(a, "categories", { label: "Work", color: "#bbf7d0", countsAsSleep: false });
    const today = toDateStr(new Date());
    await setMood(a, today, 3);
    await setMood(a, addDays(today, -90), 1);
    const download = vi.spyOn(csv, "downloadFile").mockImplementation(() => {});
    const list = vi.spyOn(a, "list");
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Raw" }));
    await user.click(await screen.findByRole("button", { name: "Export Mood as CSV" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(list).toHaveBeenCalledWith("moods", { range: { field: "date", from: addDays(today, -29), to: today } });
    const body = String(download.mock.calls[0][1]);
    expect(body).toContain(today);
    expect(body).not.toContain(addDays(today, -90));
    await user.click(screen.getByRole("button", { name: "Export Categories as CSV" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    expect(list).toHaveBeenCalledWith("categories", undefined);
    expect(String(download.mock.calls[1][1])).toContain("Work");
  });

  it("habits tab shows the month grid and streaks", async () => {
    const a = await setup();
    const habit = await createItem(a, "habits", { label: "Read", kind: "build", target: 1, unit: null });
    const today = toDateStr(new Date());
    await setHabitCount(a, today, habit.id, 1);
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Habits" }));
    const streaks = await screen.findByRole("table", { name: "Habit streaks" });
    expect(await within(streaks).findAllByText("1 d")).toHaveLength(2);
    expect(await screen.findByTitle(new RegExp(`^Read, .*: done$`))).toBeInTheDocument();
  });

  it("habits tab counts days backfilled before the habit was added", async () => {
    const a = await setup();
    const habit = await createItem(a, "habits", { label: "Read", kind: "build", target: 1, unit: null });
    const today = toDateStr(new Date());
    for (const d of [-3, -2, -1, 0]) await setHabitCount(a, addDays(today, d), habit.id, 1);
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Habits" }));
    const streaks = await screen.findByRole("table", { name: "Habit streaks" });
    expect(await within(streaks).findAllByText("4 d")).toHaveLength(2);
    const inThisMonth = [-3, -2, -1, 0].filter((d) => addDays(today, d).slice(0, 7) === today.slice(0, 7)).length;
    expect(await screen.findAllByTitle(/^Read, .*: done$/)).toHaveLength(inThisMonth);
  });

  it("numbers and balance tabs draw their charts from range-bounded reads", async () => {
    const a = await setup();
    const metric = await createItem(a, "metrics", { label: "Pushups", unit: "reps", decimals: 0 });
    const sleep = await createItem(a, "categories", { label: "Nap", color: "#c7d2fe", countsAsSleep: true });
    const today = toDateStr(new Date());
    await setMetric(a, today, metric.id, 70.5);
    await toggleSlot(a, today, 6, 0, sleep.id, true);
    await setDailyBalance(a, addDays(today, -1), 500);
    await setDailyBalance(a, today, 450);
    const list = vi.spyOn(a, "list");
    const user = userEvent.setup();
    renderReports(a);
    await user.click(await screen.findByRole("tab", { name: "Numbers" }));
    expect(await screen.findByRole("img", { name: "Line chart: Pushups" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Line chart: Sleep" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Balance" }));
    expect(await screen.findByRole("img", { name: "Line chart of daily balance" })).toBeInTheDocument();
    const perDay = ["metricLogs", "timeSlots", "dailyBalances", "transactions"];
    const reads = list.mock.calls.filter(([t]) => perDay.includes(t));
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every(([, f]) => f?.range)).toBe(true);
  });
});
