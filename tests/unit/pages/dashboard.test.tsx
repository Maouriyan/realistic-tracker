import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import type { StorageAdapter } from "@/data/adapter";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import { addReimbursableExpense, addTransaction, createAccount, lendMoney } from "@/data/repo/money";
import { addWeekTask, toggleWeekTask } from "@/data/repo/week";
import { addBlock, setDailyBalance, setHabitCount, setMood, toggleSlot } from "@/data/repo/day";
import { addDays, toDateStr, weekStartOf } from "@/lib/dates";
import { journalId } from "@/data/ids";
import { WIDGETS } from "@/widgets/registry";

// The real grid, with a spy on its props so a test can fire layout changes jsdom cannot drag.
const grid = vi.hoisted(() => ({
  props: undefined as
    | undefined
    | {
        layouts: Record<string, { i: string; x: number; y: number; w: number; h: number }[]>;
        onLayoutChange: (layout: unknown, layouts: unknown) => void;
      },
}));
vi.mock("react-grid-layout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-grid-layout")>();
  const Real = actual.Responsive;
  return {
    ...actual,
    Responsive: (props: Record<string, unknown>) => {
      grid.props = props as unknown as NonNullable<typeof grid.props>;
      return <Real {...(props as unknown as React.ComponentProps<typeof Real>)} />;
    },
  };
});

const TODAY = toDateStr(new Date());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
  return a;
}

async function open(a: StorageAdapter) {
  const user = userEvent.setup();
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/dashboard"] })} />);
  await screen.findByRole("heading", { name: "Dashboard", level: 1 });
  return user;
}
const widget = async (name: string) => within(await screen.findByRole("region", { name }));
const layoutPuts = (put: { mock: { calls: unknown[][] } }) => put.mock.calls.filter((c) => c[0] === "dashboardLayout");

afterEach(() => {
  grid.props = undefined;
});

describe("overdue banner", () => {
  it("overdue banner shows count 2 with two overdue receivables, hidden with none", async () => {
    const a = await setup();
    const past = addDays(TODAY, -5);
    await lendMoney(a, { who: "Sam", amount: 50, reason: "", date: addDays(TODAY, -20), dueDate: past });
    await lendMoney(a, { who: "Ria", amount: 20, reason: "", date: addDays(TODAY, -20), dueDate: addDays(TODAY, -1) });
    await lendMoney(a, { who: "Not due", amount: 20, reason: "", date: TODAY, dueDate: addDays(TODAY, 9) });
    await open(a);
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("2 payments owed to you are past due");
    const link = within(banner).getByRole("link");
    expect(link.getAttribute("href")).toContain("/money");
    expect(link.getAttribute("href")).toContain("section=owed");
  });

  it("is hidden when nothing is past due", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Sam", amount: 50, reason: "", date: TODAY, dueDate: addDays(TODAY, 3) });
    await open(a);
    await (await widget("Owed to me")).findByText("Sam");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says 1 payment ... is past due for one", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Sam", amount: 50, reason: "", date: addDays(TODAY, -9), dueDate: addDays(TODAY, -2) });
    await open(a);
    expect(await screen.findByRole("status")).toHaveTextContent("1 payment owed to you is past due");
  });
});

describe("layout saving", () => {
  it("dragging fires one save after 800ms not per move", async () => {
    const a = await setup();
    const put = vi.spyOn(a, "put");
    await open(a);
    await waitFor(() => expect(grid.props).toBeDefined());
    await sleep(100);
    const base = grid.props!.layouts;
    for (let step = 1; step <= 6; step++) {
      const lg = base.lg.map((it) => (it.i === "Clock" ? { ...it, x: step } : it));
      act(() => grid.props!.onLayoutChange(lg, { ...base, lg }));
      await sleep(40);
    }
    expect(layoutPuts(put)).toHaveLength(0);
    await sleep(500);
    expect(layoutPuts(put)).toHaveLength(0);
    await waitFor(() => expect(layoutPuts(put)).toHaveLength(1), { timeout: 1500 });
    await sleep(900);
    expect(layoutPuts(put)).toHaveLength(1);
    const saved = (await a.get("dashboardLayout", "layout"))!;
    expect(saved.layouts.lg.find((i) => i.i === "Clock")?.x).toBe(6);
    expect(saved.hidden).toEqual([]);
  });

  it("an unchanged layout (as the grid reports on mount) saves nothing", async () => {
    const a = await setup();
    const put = vi.spyOn(a, "put");
    await open(a);
    await waitFor(() => expect(grid.props).toBeDefined());
    act(() => grid.props!.onLayoutChange(grid.props!.layouts.lg, grid.props!.layouts));
    await sleep(1000);
    expect(layoutPuts(put)).toHaveLength(0);
  });

  it("flushes unsaved changes when the tab is hidden", async () => {
    const a = await setup();
    const put = vi.spyOn(a, "put");
    await open(a);
    await waitFor(() => expect(grid.props).toBeDefined());
    await sleep(100);
    const base = grid.props!.layouts;
    const lg = base.lg.map((it) => (it.i === "Clock" ? { ...it, x: 4 } : it));
    act(() => grid.props!.onLayoutChange(lg, { ...base, lg }));
    expect(layoutPuts(put)).toHaveLength(0);
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    hidden.mockRestore();
    await waitFor(() => expect(layoutPuts(put)).toHaveLength(1));
    expect((await a.get("dashboardLayout", "layout"))!.layouts.lg.find((i) => i.i === "Clock")?.x).toBe(4);
  });

  it("hiding a widget persists hidden list, and showing it again removes it", async () => {
    const a = await setup();
    const user = await open(a);
    await user.click(await screen.findByRole("button", { name: "Hide Clock" }));
    expect(screen.queryByRole("region", { name: "Clock" })).not.toBeInTheDocument();
    await waitFor(async () => expect((await a.get("dashboardLayout", "layout"))?.hidden).toEqual(["Clock"]), { timeout: 2000 });
    await user.click(screen.getByRole("button", { name: "Customize" }));
    const clockItem = await screen.findByRole("menuitemcheckbox", { name: "Clock" });
    expect(clockItem).toHaveAttribute("aria-checked", "false");
    await user.click(clockItem);
    await user.keyboard("{Escape}"); // the open menu hides the page from assistive tech
    expect(await screen.findByRole("region", { name: "Clock" })).toBeInTheDocument();
    await waitFor(async () => expect((await a.get("dashboardLayout", "layout"))?.hidden).toEqual([]), { timeout: 2000 });
  });

  it("Customize can hide a widget, and Reset layout brings back every widget in its default place", async () => {
    const a = await setup();
    const user = await open(a);
    await user.click(await screen.findByRole("button", { name: "Customize" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Pomodoro" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Pomodoro" })).not.toBeInTheDocument();
    await waitFor(async () => expect((await a.get("dashboardLayout", "layout"))?.hidden).toEqual(["Pomodoro"]), { timeout: 2000 });
    await user.click(screen.getByRole("button", { name: "Customize" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset layout" }));
    expect(await screen.findByRole("region", { name: "Pomodoro" })).toBeInTheDocument();
    await waitFor(async () => expect((await a.get("dashboardLayout", "layout"))?.hidden).toEqual([]), { timeout: 2000 });
  });

  it("restores the saved layout and hidden widgets on the next visit", async () => {
    const a = await setup();
    const user = await open(a);
    await user.click(await screen.findByRole("button", { name: "Hide Quote" }));
    await waitFor(async () => expect((await a.get("dashboardLayout", "layout"))?.hidden).toEqual(["Quote"]), { timeout: 2000 });
    cleanup();
    await open(a);
    await screen.findByRole("region", { name: "Clock" });
    expect(screen.queryByRole("region", { name: "Quote" })).not.toBeInTheDocument();
    const user2 = userEvent.setup();
    await user2.click(screen.getByRole("button", { name: "Customize" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "Quote" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("widgets", () => {
  it("shows all 13 by default, each with its title", async () => {
    const a = await setup();
    await open(a);
    for (const w of WIDGETS) expect(await screen.findByRole("region", { name: w.title })).toBeInTheDocument();
  });

  it("empty widgets say what to do next", async () => {
    const a = await setup();
    await open(a);
    expect(await (await widget("Owed to me")).findByText(/Nothing is owed to you right now\./)).toBeInTheDocument();
    expect((await widget("Accounts")).getByText(/No accounts yet/)).toBeInTheDocument();
    expect((await widget("Weekly top 3")).getByText(/Nothing in .* this week yet/)).toBeInTheDocument();
    expect((await widget("Now & next")).getByText(/No task blocks today/)).toBeInTheDocument();
    expect((await widget("Balance")).getByText(/No balance noted yet/)).toBeInTheDocument();
    expect((await widget("Habit streaks")).getByText(/No habits yet/)).toBeInTheDocument();
    expect((await widget("Spending")).getByText(/No spending logged yet/)).toBeInTheDocument();
    expect((await widget("Today's time strip")).getByText(/Nothing logged yet today/)).toBeInTheDocument();
  });

  it("Owed to me lists up to 5, overdue first then oldest, and records a payment", async () => {
    const a = await setup();
    await createAccount(a, { name: "Bank", kind: "bank", balance: 100 });
    for (let i = 1; i <= 6; i++) {
      await lendMoney(a, { who: `Person ${i}`, amount: 10 * i, reason: "", date: addDays(TODAY, -30 + i) });
    }
    await lendMoney(a, { who: "Late", amount: 7, reason: "", date: addDays(TODAY, -2), dueDate: addDays(TODAY, -1) });
    const user = await open(a);
    const owed = await widget("Owed to me");
    const names = (await owed.findAllByRole("listitem")).map((li) => li.getAttribute("aria-label"));
    expect(names).toEqual(["Late owes you", "Person 1 owes you", "Person 2 owes you", "Person 3 owes you", "Person 4 owes you"]);
    expect(owed.getByText("$217.00")).toBeInTheDocument();
    expect(owed.getByText(/Total owed to you · 7 open/)).toBeInTheDocument();
    await user.click(owed.getByRole("button", { name: "Record payment from Late" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: /Record payment|Save/ })).toBeInTheDocument();
  });

  it("Weekly top 3 shows the first 3 undone tasks of the first group this week", async () => {
    const a = await setup();
    const week = weekStartOf(TODAY, (await a.get("settings", "settings"))!.weekStart);
    const group = (await a.list("weeklyTaskGroups"))[0];
    const t1 = await addWeekTask(a, week, group.id, "One");
    await addWeekTask(a, week, group.id, "Two");
    await addWeekTask(a, week, group.id, "Three");
    await addWeekTask(a, week, group.id, "Four");
    await toggleWeekTask(a, t1.id, true);
    const user = await open(a);
    const top = await widget("Weekly top 3");
    expect(await top.findByText("Two")).toBeInTheDocument();
    expect(top.getByText("Three")).toBeInTheDocument();
    expect(top.getByText("Four")).toBeInTheDocument();
    expect(top.queryByText("One")).not.toBeInTheDocument();
    expect(top.getByText("1 of 4 done")).toBeInTheDocument();

    await user.click(top.getByRole("button", { name: 'Mark "Two" done' }));
    await waitFor(() => expect(top.queryByText("Two")).not.toBeInTheDocument());
    expect(top.getByText("2 of 4 done")).toBeInTheDocument();
    expect((await a.list("weeklyTasks")).find((t) => t.text === "Two")?.done).toBe(true);
  });

  it("Quick notes appends a timed line to today's journal", async () => {
    const a = await setup();
    const user = await open(a);
    const notes = await widget("Quick notes");
    await user.type(notes.getByRole("textbox", { name: "Quick note" }), "Call the bank");
    await user.click(notes.getByRole("button", { name: "Add note" }));
    await waitFor(async () => expect((await a.get("journal", journalId(TODAY)))?.text).toMatch(/^\d\d:\d\d — Call the bank$/));
    expect(notes.getByRole("textbox", { name: "Quick note" })).toHaveValue("");
  });

  it("Balance shows the latest with its date, and today's spent / logged / unlogged", async () => {
    const a = await setup();
    await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    await setDailyBalance(a, addDays(TODAY, -1), 1000);
    await setDailyBalance(a, TODAY, 900);
    await addTransaction(a, {
      date: TODAY, amount: 30, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: null,
      toAccountId: null, note: "", importBatchId: null, importHash: null,
    });
    await open(a);
    const bal = await widget("Balance");
    expect(await bal.findByText("$900.00")).toBeInTheDocument();
    expect(bal.getByText(/as of/)).toBeInTheDocument();
    expect(bal.getByText(/Spent today: \$100\.00 · Logged: \$30\.00 · Unlogged: \$70\.00/)).toBeInTheDocument();
  });

  it("Spending excludes reimbursable expenses and transfers", async () => {
    const a = await setup();
    const tx = (over: object) => ({
      date: TODAY, amount: 10, type: "expense" as const, reimbursable: false, moneyCategoryId: null, accountId: null,
      toAccountId: null, note: "", importBatchId: null, importHash: null, ...over,
    });
    await addTransaction(a, tx({ amount: 25 }));
    await addReimbursableExpense(a, tx({ amount: 400 }), { who: "Sam" });
    await open(a);
    const spend = await widget("Spending");
    expect(await spend.findByText("Today")).toBeInTheDocument();
    expect(spend.getAllByText("$25.00").length).toBeGreaterThan(0);
    expect(spend.queryByText("$425.00")).not.toBeInTheDocument();
    expect(spend.queryByText("$400.00")).not.toBeInTheDocument();
  });

  it("Spending counts only your share of a split bill", async () => {
    const a = await setup();
    await addReimbursableExpense(a, {
      date: TODAY, amount: 100, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: null,
      toAccountId: null, note: "dinner", importBatchId: null, importHash: null,
    }, { who: "Flatmate", amount: 60 });
    await open(a);
    const spend = await widget("Spending");
    expect(await spend.findByText("Today")).toBeInTheDocument();
    await waitFor(() => expect(spend.getAllByText("$40.00")).toHaveLength(3)); // today, this week, this month
  });

  it("Habit streaks lists streaks and last night's sleep", async () => {
    const a = await setup();
    const sleepCat = (await a.list("categories")).find((c) => c.countsAsSleep)!;
    for (let h = 0; h < 7; h++) await toggleSlot(a, TODAY, h, 0, sleepCat.id, true);
    for (let h = 0; h < 7; h++) await toggleSlot(a, TODAY, h, 1, sleepCat.id, true);
    await toggleSlot(a, TODAY, 7, 0, sleepCat.id, true);
    const habit = await createItem(a, "habits", { label: "Water", kind: "build", target: 1, unit: null });
    await setHabitCount(a, TODAY, habit.id, 1);
    await open(a);
    const streaks = await widget("Habit streaks");
    expect(await streaks.findByText("Water")).toBeInTheDocument();
    expect(streaks.getByText("1 day")).toBeInTheDocument();
    expect(streaks.getByText("Sleep last night: 7 h 30 m")).toBeInTheDocument();
  });

  it("Habit streaks counts days backfilled before the habit was added", async () => {
    const a = await setup();
    const habit = await createItem(a, "habits", { label: "Water", kind: "build", target: 1, unit: null });
    for (const d of [-2, -1, 0]) await setHabitCount(a, addDays(TODAY, d), habit.id, 1);
    await open(a);
    const streaks = await widget("Habit streaks");
    expect(await streaks.findByText("3 days")).toBeInTheDocument();
  });

  it("Mood today sets and shows today's mood", async () => {
    const a = await setup();
    await setMood(a, TODAY, 4);
    await open(a);
    const mood = await widget("Mood today");
    expect(await mood.findByRole("button", { name: "Mood 4 of 5" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Now & next shows the current and the next task block", async () => {
    const a = await setup();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const at = (h: number) => `${pad(Math.min(23, Math.max(0, h)))}:00`;
    // A block spanning now, and a later one; only meaningful before 22:00, so anchor on "now".
    const start = new Date(now.getTime() - 30 * 60_000);
    const end = new Date(now.getTime() + 30 * 60_000);
    const sameDay = start.getDate() === now.getDate() && end.getDate() === now.getDate();
    if (!sameDay) return; // within 30 min of midnight the fixture would cross days
    await addBlock(a, { date: TODAY, title: "Current block", start: `${pad(start.getHours())}:${pad(start.getMinutes())}`, end: `${pad(end.getHours())}:${pad(end.getMinutes())}` });
    if (end.getHours() < 22) await addBlock(a, { date: TODAY, title: "Later block", start: at(end.getHours() + 1), end: at(end.getHours() + 2) });
    await open(a);
    const nn = await widget("Now & next");
    expect(await nn.findByText("Current block")).toBeInTheDocument();
    if (end.getHours() < 22) expect(nn.getByText("Later block")).toBeInTheDocument();
  });
});
