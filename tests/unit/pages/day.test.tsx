import { act, render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { StorageAdapter } from "@/data/adapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import { createAccount, addTransaction, type TxDraft } from "@/data/repo/money";
import { setDailyBalance, setHabitCount } from "@/data/repo/day";

const D = "2026-12-10";
const draft = (over: Partial<TxDraft> = {}): TxDraft => ({
  date: D, amount: 100, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: null,
  toAccountId: null, note: "", importBatchId: null, importHash: null, ...over,
});

async function setup() {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
  return a;
}

async function open(a: StorageAdapter, date = D) {
  const user = userEvent.setup();
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: [`/day?date=${date}`] })} />);
  await screen.findByRole("heading", { name: "Day", level: 1 });
  return user;
}
/** Toasts are global, so find the Undo inside the toast with this text. */
async function undoToast(user: ReturnType<typeof userEvent.setup>, text: string) {
  const toastEl = (await screen.findAllByText(text)).at(-1)!.closest("li")!;
  await user.click(within(toastEl as HTMLElement).getByRole("button", { name: "Undo" }));
}
const section = (name: string) => screen.findByRole("region", { name });

describe("BalanceToday", () => {
  it("shows Spent 150 · Logged 100 · Unlogged 50 for 1000→850 with 100 logged", async () => {
    const a = await setup();
    await setDailyBalance(a, "2026-12-09", 1000);
    await setDailyBalance(a, D, 850);
    await addTransaction(a, draft({ amount: 100 }));
    await open(a);
    expect(await screen.findByText("Spent today: $150.00 · Logged: $100.00 · Unlogged: $50.00")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Balance today" })).toHaveValue("$850.00");
  });

  it("shows + received when the balance rose", async () => {
    const a = await setup();
    await setDailyBalance(a, "2026-12-09", 1000);
    await setDailyBalance(a, D, 1200);
    await open(a);
    expect(await screen.findByText("+ received $200.00")).toBeInTheDocument();
  });

  it("info button reveals exact copy", async () => {
    const user = await open(await setup());
    await user.click(await screen.findByRole("button", { name: "Why note a balance?" }));
    expect(
      await screen.findByText(
        "Sometimes you just don't know how much is in your account. Note your total balance once a day. The drop from yesterday shows what you really spent, even the spending you forgot to log.",
      ),
    ).toBeInTheDocument();
  });

  it("Fill from accounts hidden with no accounts", async () => {
    await open(await setup());
    await screen.findByRole("textbox", { name: "Balance today" });
    expect(screen.queryByRole("button", { name: "Fill from accounts" })).not.toBeInTheDocument();
  });

  it("Fill from accounts sets cash on hand, and an empty box clears it", async () => {
    const a = await setup();
    await createAccount(a, { name: "Bank", kind: "bank", balance: 700 });
    await createAccount(a, { name: "Wallet", kind: "cash", balance: 50 });
    await createAccount(a, { name: "Card", kind: "credit_card", balance: 300 });
    const user = await open(a);
    await user.click(await screen.findByRole("button", { name: "Fill from accounts" }));
    await waitFor(async () => expect((await a.list("dailyBalances"))[0]?.amount).toBe(750));
    const box = screen.getByRole("textbox", { name: "Balance today" });
    await waitFor(() => expect(box).toHaveValue("$750.00"));
    await user.clear(box);
    await user.tab();
    await waitFor(async () => expect(await a.list("dailyBalances")).toHaveLength(0));
  });
});

describe("habits, mood and numbers", () => {
  it("toggle habit, counter habit and avoid habit", async () => {
    const a = await setup();
    await createItem(a, "habits", { label: "Read", kind: "build", target: 1, unit: null });
    await createItem(a, "habits", { label: "Water", kind: "build", target: 3, unit: "glasses" });
    await createItem(a, "habits", { label: "Junk food", kind: "avoid", target: 1, unit: null });
    const user = await open(a);
    const habits = await section("Habits");
    const read = await within(habits).findByRole("button", { name: "Read" });
    expect(read).toHaveAttribute("aria-pressed", "false");
    await user.click(read);
    await waitFor(() => expect(within(habits).getByRole("button", { name: "Read" })).toHaveAttribute("aria-pressed", "true"));

    expect(within(habits).getByText("0 / 3 glasses")).toBeInTheDocument();
    await user.click(within(habits).getByRole("button", { name: "Increase Water" }));
    expect(await within(habits).findByText("1 / 3 glasses")).toBeInTheDocument();
    await user.click(within(habits).getByRole("button", { name: "Decrease Water" }));
    await within(habits).findByText("0 / 3 glasses");
    expect(await a.list("habitLogs")).toHaveLength(1); // only Read; Water back at 0 has no log

    expect(within(habits).getByText("Clean")).toBeInTheDocument();
    await user.click(within(habits).getByRole("button", { name: "Increase Junk food" }));
    expect(await within(habits).findByText("1 slip")).toBeInTheDocument();
  });

  it("mood buttons set and clear on a second tap", async () => {
    const a = await setup();
    const user = await open(a);
    const four = await screen.findByRole("button", { name: "Mood 4 of 5" });
    await user.click(four);
    await waitFor(() => expect(screen.getByRole("button", { name: "Mood 4 of 5" })).toHaveAttribute("aria-pressed", "true"));
    expect((await a.list("moods"))[0].score).toBe(4);
    await user.click(screen.getByRole("button", { name: "Mood 4 of 5" }));
    await waitFor(async () => expect(await a.list("moods")).toHaveLength(0));
  });

  it("a number saves on Enter, shows formatted, and clears when emptied", async () => {
    const a = await setup();
    await createItem(a, "metrics", { label: "Steps", unit: "steps", decimals: 0 });
    const user = await open(a);
    const steps = await screen.findByRole("textbox", { name: "Steps" });
    await user.type(steps, "12000{Enter}");
    await waitFor(async () => expect((await a.list("metricLogs"))[0]?.value).toBe(12000));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Steps" })).toHaveValue("12,000"));
    await user.clear(screen.getByRole("textbox", { name: "Steps" }));
    await user.tab();
    await waitFor(async () => expect(await a.list("metricLogs")).toHaveLength(0));
  });
});

describe("money", () => {
  it("adds an expense with “I'll get this back” and links the receivable", async () => {
    const a = await setup();
    const user = await open(a);
    const money = await section("Money");
    await user.click(within(money).getByRole("button", { name: "Add transaction" }));
    await user.type(within(money).getByLabelText("Amount"), "40");
    await user.click(within(money).getByRole("switch", { name: "I'll get this back" }));
    await user.click(within(money).getByRole("button", { name: "Add" }));
    expect(await within(money).findByText("Say who will pay you back")).toBeInTheDocument();
    expect(await a.list("transactions")).toHaveLength(0);
    await user.type(within(money).getByLabelText("Who pays you back?"), "Sam");
    await user.click(within(money).getByRole("button", { name: "Add" }));
    await waitFor(async () => expect(await a.list("receivables")).toHaveLength(1));
    expect((await a.list("receivables"))[0]).toMatchObject({ who: "Sam", kind: "reimbursement" });
    expect(await within(money).findByText("Paid back later")).toBeInTheDocument();
  });

  it("deleting a transaction can be undone", async () => {
    const a = await setup();
    await addTransaction(a, draft({ amount: 25, note: "Coffee" }));
    const user = await open(a);
    const money = await section("Money");
    await user.click(await within(money).findByRole("button", { name: /^Delete/ }));
    await waitFor(async () => expect(await a.list("transactions")).toHaveLength(0));
    await undoToast(user, "Transaction deleted");
    await waitFor(async () => expect(await a.list("transactions")).toHaveLength(1));
  });
});

describe("tasks and journal", () => {
  it("adds a block and a task, ticks it, and delete + undo restores the block with its task", async () => {
    const a = await setup();
    const user = await open(a);
    const tasks = await section("Tasks");
    await user.click(within(tasks).getByRole("button", { name: "Add block" }));
    await user.type(within(tasks).getByLabelText("Block title"), "Deep work");
    await user.click(within(tasks).getByRole("button", { name: "Add" }));
    const input = await within(tasks).findByLabelText("Add a task to Deep work");
    await user.type(input, "Write{Enter}");
    await user.click(await within(tasks).findByRole("checkbox", { name: "Done: Write" }));
    await waitFor(async () => expect((await a.list("dailyTasks"))[0].done).toBe(true));
    await user.click(within(tasks).getByRole("button", { name: "Delete block Deep work" }));
    await waitFor(async () => expect(await a.list("taskBlocks")).toHaveLength(0));
    await undoToast(user, "Block deleted");
    await waitFor(async () => expect(await a.list("dailyTasks")).toHaveLength(1));
    expect(await a.list("taskBlocks")).toHaveLength(1);
  });

  it("journal autosaves 800 ms after typing stops", async () => {
    const a = await setup();
    await open(a);
    const box = await screen.findByRole("textbox", { name: "Journal" });
    fireEvent.change(box, { target: { value: "A calm day" } });
    expect(await a.list("journal")).toHaveLength(0);
    await waitFor(async () => expect((await a.list("journal"))[0]?.text).toBe("A calm day"), { timeout: 3000 });
  });

  it("journal saves on blur without waiting", async () => {
    const a = await setup();
    const user = await open(a);
    const box = await screen.findByRole("textbox", { name: "Journal" });
    await user.type(box, "Quick");
    await user.tab();
    await waitFor(async () => expect((await a.list("journal"))[0]?.text).toBe("Quick"));
  });
});

describe("date navigation", () => {
  it("an impossible ?date= falls back to today instead of crashing", async () => {
    const a = await setup();
    await open(a, "2026-02-31");
    expect(await screen.findByRole("region", { name: "Hours" })).toBeInTheDocument();
    expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument();
  });

  it("Previous and Next change the day, and Today returns to today", async () => {
    const a = await setup();
    await setHabitCount(a, "2026-12-09", "x", 1); // unrelated log; just makes the day non-empty
    const user = await open(a);
    expect(await screen.findByText(/December 10, 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous day" }));
    expect(await screen.findByText(/December 9, 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next day" }));
    await user.click(screen.getByRole("button", { name: "Next day" }));
    expect(await screen.findByText(/December 11, 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() => expect(screen.queryByText(/December 11, 2026/)).not.toBeInTheDocument());
  });

  it("with no date chosen, follows the new day when you come back to the tab", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 22, 0, 0));
      const a = await setup();
      render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/day"] })} />);
      expect(await screen.findByLabelText("Go to date")).toHaveValue("2026-12-10");
      vi.setSystemTime(new Date(2026, 11, 11, 7, 0, 0));
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      await waitFor(() => expect(screen.getByLabelText("Go to date")).toHaveValue("2026-12-11"));
    } finally {
      vi.useRealTimers();
    }
  });
});

// Last in the file: its toasts name a date, and toasts outlive a test.
describe("when a save fails", () => {
  it("a number box keeps what you typed, so “Your input is still here” is true", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await setup();
    const user = await open(a);
    const put = vi.spyOn(a, "put").mockRejectedValue(new Error("disk full"));
    const box = await screen.findByRole("textbox", { name: "Balance today" });
    await user.type(box, "1234");
    await user.tab();
    expect(await screen.findByText("Couldn't save your balance. Your input is still here — try again.")).toBeInTheDocument();
    await waitFor(() => expect(box).toHaveValue("1234"));
    put.mockRestore();
    vi.mocked(console.error).mockRestore();
  });

  it("a journal that can't be saved as you leave the day offers to copy the text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await setup();
    const user = await open(a);
    const box = await screen.findByRole("textbox", { name: "Journal" });
    fireEvent.change(box, { target: { value: "Words to keep" } });
    // The save fails only after the day's editor has closed.
    const put = vi.spyOn(a, "put").mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("disk full")), 100)),
    );
    await user.click(screen.getByRole("button", { name: "Next day" })); // unmounts this day's editor
    const toastEl = (await screen.findByText(/Couldn't save your journal for/)).closest("li") as HTMLElement;
    expect(toastEl).not.toHaveTextContent("Your input is still here");
    await user.click(within(toastEl).getByRole("button", { name: "Copy text" }));
    expect(await navigator.clipboard.readText()).toBe("Words to keep"); // user-event's clipboard
    put.mockRestore();
    vi.mocked(console.error).mockRestore();
  });
});
