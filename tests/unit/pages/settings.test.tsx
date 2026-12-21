import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { StorageAdapter } from "@/data/adapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createImportRule, createItem, seedStarterSet } from "@/data/repo/setup";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

async function setup() {
  const adapter = createMemoryAdapter();
  await adapter.open();
  await seedStarterSet(adapter, "blank", guessDefaults("en-US"));
  return adapter;
}

async function open(adapter: StorageAdapter, tab?: string) {
  const user = userEvent.setup();
  render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/settings"] })} />);
  await screen.findByRole("heading", { name: "Settings", level: 1 });
  if (tab) await user.click(screen.getByRole("tab", { name: tab }));
  return user;
}

afterEach(() => {
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
});

describe("settings", () => {
  it("adding duplicate habit shows “A habit called “Water” already exists”", async () => {
    const adapter = await setup();
    await createItem(adapter, "habits", { label: "Water", kind: "build", target: 1, unit: null });
    const user = await open(adapter, "Habits");
    await user.type(await screen.findByRole("textbox", { name: "New habit name" }), "  water ");
    await user.click(screen.getByRole("button", { name: "Add habit" }));
    expect(await screen.findByText("A habit called “water” already exists")).toBeInTheDocument();
    expect(await adapter.list("habits")).toHaveLength(1);
    expect(screen.queryByText(/Couldn't save/)).not.toBeInTheDocument();
  });

  it("a time category with “ + ” in its name is refused with the reason", async () => {
    const adapter = await setup();
    const before = (await adapter.list("categories")).length;
    const user = await open(adapter, "Time categories");
    await user.type(await screen.findByRole("textbox", { name: "New category name" }), "Food + Family");
    await user.click(screen.getByRole("button", { name: "Add category" }));
    expect(await screen.findByText(/A time category's name can't contain “ \+ ”/)).toBeInTheDocument();
    expect(await adapter.list("categories")).toHaveLength(before);
    expect(screen.queryByText(/Couldn't save/)).not.toBeInTheDocument();
  });

  it("import rules are listed in the order they're tried, with a first-match hint", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const adapter = await setup();
    const cat = (await adapter.list("categories"))[0];
    const money = (await adapter.list("moneyCategories"))[0];
    try {
      vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
      await createImportRule(adapter, { source: "bank", match: "zebra", targetId: money.id });
      vi.setSystemTime(new Date("2026-12-02T09:00:00Z"));
      await createImportRule(adapter, { source: "calendar", match: "meeting", targetId: cat.id });
      vi.setSystemTime(new Date("2026-12-03T09:00:00Z"));
      await createImportRule(adapter, { source: "bank", match: "apple", targetId: money.id });
    } finally {
      vi.useRealTimers();
    }
    await open(adapter, "Import rules");
    await screen.findByRole("textbox", { name: "Keyword for rule zebra" });
    const order = screen.getAllByRole("textbox", { name: /^Keyword for rule / }).map((el) => (el as HTMLInputElement).value);
    expect(order).toEqual(["meeting", "zebra", "apple"]); // calendar rules, then bank, oldest first
    expect(screen.getByText(/First match wins/)).toBeInTheDocument();
  });

  it("renaming to an existing label shows the message and keeps the typed text", async () => {
    const adapter = await setup();
    await createItem(adapter, "habits", { label: "Water", kind: "build", target: 1, unit: null });
    await createItem(adapter, "habits", { label: "Run", kind: "build", target: 1, unit: null });
    const user = await open(adapter, "Habits");
    const box = await screen.findByRole("textbox", { name: "Name of Run" });
    await user.clear(box);
    await user.type(box, "WATER");
    await user.tab();
    expect(await screen.findByText("A habit called “WATER” already exists")).toBeInTheDocument();
    expect(box).toHaveValue("WATER");
    expect((await adapter.list("habits")).map((h) => h.label).sort()).toEqual(["Run", "Water"]);
  });

  it("changing currency re-formats a money value on the page", async () => {
    const adapter = await setup();
    const user = await open(adapter);
    await waitFor(() => expect(screen.getByTestId("money-example")).toHaveTextContent("$1,234.50"));
    await user.selectOptions(screen.getByRole("combobox", { name: "Currency" }), "EUR");
    await waitFor(() => expect(screen.getByTestId("money-example")).toHaveTextContent("€1,234.50"));
    expect((await adapter.get("settings", "settings"))?.currency).toBe("EUR");
  });

  it("saves other preferences", async () => {
    const adapter = await setup();
    const user = await open(adapter);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Week starts on" }), "sun");
    await user.selectOptions(screen.getByRole("combobox", { name: "Clock" }), "12h");
    const days = screen.getByRole("textbox", { name: /back up every/ });
    await user.clear(days);
    await user.type(days, "14");
    await user.tab();
    await waitFor(async () =>
      expect(await adapter.get("settings", "settings")).toMatchObject({ weekStart: "sun", clock: "12h", backupReminderDays: 14 }),
    );
  });

  it("adds, reorders and archives a category, with undo", async () => {
    const adapter = await setup();
    await createItem(adapter, "categories", { label: "Work", color: "#fecaca", countsAsSleep: false });
    await createItem(adapter, "categories", { label: "Rest", color: "#fed7aa", countsAsSleep: false });
    const user = await open(adapter, "Time categories");
    const names = () => screen.getAllByRole("textbox", { name: /^Name of / }).map((i) => (i as HTMLInputElement).value);
    await screen.findByRole("textbox", { name: "Name of Work" });
    expect(names()).toEqual(["Sleep", "Work", "Rest"]);

    await user.click(screen.getByRole("button", { name: "Move Rest up" }));
    await waitFor(() => expect(names()).toEqual(["Sleep", "Rest", "Work"]));
    expect(screen.getByRole("button", { name: "Move Sleep up" })).toBeDisabled();

    await user.type(screen.getByRole("textbox", { name: "New category name" }), "Study");
    await user.click(screen.getByRole("button", { name: "Add category" }));
    await waitFor(() => expect(names()).toEqual(["Sleep", "Rest", "Work", "Study"]));

    await user.click(screen.getByRole("button", { name: "Archive Work" }));
    await waitFor(() => expect(names()).toEqual(["Sleep", "Rest", "Study"]));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(names()).toContain("Work"));
  });

  it("creating an account asks for a starting balance and logs it", async () => {
    const adapter = await setup();
    const user = await open(adapter, "Accounts");
    await user.type(await screen.findByRole("textbox", { name: "New account name" }), "Wallet");
    const balance = screen.getByLabelText("Starting balance");
    await user.clear(balance);
    await user.type(balance, "40");
    await user.click(screen.getByRole("button", { name: "Add account" }));
    await screen.findByRole("textbox", { name: "Name of Wallet" });
    const [acc] = await adapter.list("accounts");
    expect(acc).toMatchObject({ name: "Wallet", balance: 40 });
    expect(await adapter.list("accountLogs")).toMatchObject([{ action: "created", balance: 40 }]);
    // an existing account has no balance box: balances change through Reconcile
    expect(screen.getAllByLabelText("Starting balance")).toHaveLength(1);
  });

  it("archived items can be restored, and delete forever warns with the count first", async () => {
    const adapter = await setup();
    const work = await createItem(adapter, "categories", { label: "Work", color: "#fecaca", countsAsSleep: false });
    await createItem(adapter, "categories", { label: "Old", color: "#fecaca", countsAsSleep: false });
    const old = (await adapter.list("categories")).find((c) => c.label === "Old")!;
    await adapter.putMany(
      "timeSlots",
      [9, 10, 11].map((hour) => ({
        id: `ts:2026-12-01:${hour}:0:${old.id}`, date: "2026-12-01", hour, half: 0 as const, categoryId: old.id, ...stamp,
      })),
    );
    await adapter.put("categories", { ...work, archived: true });
    await adapter.put("categories", { ...old, archived: true });
    const user = await open(adapter, "Archived");

    await user.click((await screen.findByText("Old")).closest("li")!.querySelector("button:last-child")!);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("This also removes 3 time entries.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await adapter.list("timeSlots")).toHaveLength(3);

    await user.click((await screen.findByText("Old")).closest("li")!.querySelector("button:last-child")!);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete forever" }));
    await waitFor(async () => expect(await adapter.list("timeSlots")).toHaveLength(0));
    expect(await adapter.get("categories", old.id)).toBeUndefined();

    const workRow = (await screen.findByText("Work")).closest("li")!;
    await user.click(within(workRow).getByRole("button", { name: "Restore" }));
    await waitFor(async () => expect((await adapter.get("categories", work.id))?.archived).toBe(false));
  });

  it("delete forever on an account says how many transfers will be removed", async () => {
    const adapter = await setup();
    const { createAccount, addTransaction } = await import("@/data/repo/money");
    const bank = await createAccount(adapter, { name: "Bank", kind: "bank", balance: 100 });
    const sav = await createAccount(adapter, { name: "Savings", kind: "savings", balance: 0 });
    await addTransaction(adapter, {
      date: "2026-12-10", amount: 10, type: "transfer", reimbursable: false, moneyCategoryId: null,
      accountId: bank.id, toAccountId: sav.id, note: "", importBatchId: null, importHash: null,
    });
    await adapter.put("accounts", { ...(await adapter.get("accounts", bank.id))!, archived: true });
    const user = await open(adapter, "Archived");
    await user.click((await screen.findByText("Bank")).closest("li")!.querySelector("button:last-child")!);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/This also removes 1 transfer/)).toBeInTheDocument();
  });

  it("custom colours commit on blur, one after another, and after a swatch click", async () => {
    const adapter = await setup();
    const user = await open(adapter, "Time categories");
    const colour = async () => (await adapter.list("categories")).find((c) => c.label === "Sleep")!.color;
    const pick = async (hex: string) => {
      const picker = await screen.findByLabelText("Custom colour for Sleep");
      fireEvent.change(picker, { target: { value: hex } });
      fireEvent.blur(picker);
    };

    await pick("#123456");
    await waitFor(async () => expect(await colour()).toBe("#123456"));
    await pick("#654321");
    await waitFor(async () => expect(await colour()).toBe("#654321"));

    const group = screen.getByRole("group", { name: "Colour for Sleep" });
    await user.click(within(group).getByRole("button", { name: "Colour #bbf7d0" }));
    await waitFor(async () => expect(await colour()).toBe("#bbf7d0"));
    await pick("#abcdef");
    await waitFor(async () => expect(await colour()).toBe("#abcdef"));
  });

  it("a custom colour that is never blurred still saves after a short pause", async () => {
    const adapter = await setup();
    await open(adapter, "Time categories");
    fireEvent.change(await screen.findByLabelText("Custom colour for Sleep"), { target: { value: "#223344" } });
    await waitFor(async () => expect((await adapter.list("categories"))[0].color).toBe("#223344"), { timeout: 2000 });
  });

  it("import rules: add with a target and delete", async () => {
    const adapter = await setup();
    const cat = (await adapter.list("categories")).find((c) => c.label === "Sleep")!;
    const user = await open(adapter, "Import rules");
    await user.type(await screen.findByLabelText("Text to look for"), "standup");
    await user.click(screen.getByRole("button", { name: "Add rule" }));
    await screen.findByRole("textbox", { name: "Keyword for rule standup" });
    expect(await adapter.list("importRules")).toMatchObject([{ source: "calendar", match: "standup", targetId: cat.id }]);
    await user.click(screen.getByRole("button", { name: "Delete rule standup" }));
    await waitFor(async () => expect(await adapter.list("importRules")).toEqual([]));
    const toastEl = (await screen.findByText("Deleted rule “standup”")).closest("li")!;
    await user.click(within(toastEl as HTMLElement).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await adapter.list("importRules")).toMatchObject([{ match: "standup" }]));
  });
});

describe("theme", () => {
  it("dark and light set the class on <html>", async () => {
    const adapter = await setup();
    const user = await open(adapter);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Theme" }), "dark");
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    await user.selectOptions(screen.getByRole("combobox", { name: "Theme" }), "light");
    await waitFor(() => expect(document.documentElement).not.toHaveClass("dark"));
  });

  it("system follows prefers-color-scheme and updates live", async () => {
    let matches = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", () => ({
      get matches() { return matches; },
      addEventListener: (_: string, l: () => void) => listeners.add(l),
      removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    }));
    const adapter = await setup(); // seeds theme "system"
    await open(adapter);
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    act(() => { matches = false; listeners.forEach((l) => l()); });
    expect(document.documentElement).not.toHaveClass("dark");
  });
});
