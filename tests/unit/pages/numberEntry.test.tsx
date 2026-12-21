import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import type { StorageAdapter } from "@/data/adapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { createAccount } from "@/data/repo/money";
import { seedStarterSet } from "@/data/repo/setup";

async function setup(locale: string) {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults(locale), locale, currency: "EUR" });
  return a;
}
const openAt = async (a: StorageAdapter, path: string) => {
  const user = userEvent.setup();
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: [path] })} />);
  return user;
};

async function addExpense(a: StorageAdapter, typed: string) {
  const user = await openAt(a, "/money");
  const tx = within(await screen.findByRole("region", { name: "Transactions" }));
  await user.click(await tx.findByRole("button", { name: "Add transaction" }));
  await user.type(tx.getByLabelText("Amount"), typed);
  await user.click(tx.getByRole("button", { name: "Add" }));
  return tx;
}

describe("typed amounts follow the settings locale", () => {
  it.each([
    ["de-DE", "1.234,56", 1234.56],
    ["de-DE", "12,5", 12.5],
    ["en-US", "12,345", 12345],
    ["en-IN", "1,23,456.5", 123456.5],
    ["fr-FR", "1 234,5", 1234.5],
  ])("%s: a transaction typed as %j saves %d", async (locale, typed, want) => {
    const a = await setup(locale);
    await addExpense(a, typed);
    await waitFor(async () => expect((await a.list("transactions")).map((t) => t.amount)).toEqual([want]));
  });

  it("an amount that isn't a number in this locale is refused inline, not changed", async () => {
    const a = await setup("en-US");
    const tx = await addExpense(a, "1,5");
    expect(await tx.findByRole("alert")).toHaveTextContent("Enter the amount as a number, like 1234.5");
    expect(tx.getByLabelText("Amount")).toHaveValue("1,5");
    expect(await a.list("transactions")).toEqual([]);
  });

  it("the reconcile box starts with the balance written the locale's way and reads it back", async () => {
    const a = await setup("de-DE");
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1234.5 });
    const user = await openAt(a, "/money");
    await user.click(await screen.findByRole("button", { name: "Reconcile Bank" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText("New balance")).toHaveValue("1234,5");
    await user.clear(dialog.getByLabelText("New balance"));
    await user.type(dialog.getByLabelText("New balance"), "1.000,25");
    await user.click(dialog.getByRole("button", { name: "Save balance" }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(1000.25));
  });

  it("a day number that isn't a number keeps the text with an error, and saves nothing", async () => {
    const a = await setup("en-US");
    // the blank starter set already tracks Weight
    const user = await openAt(a, "/day?date=2026-12-10");
    const box = await screen.findByRole("textbox", { name: "Weight" });
    await user.type(box, "70,5");
    await user.tab();
    expect(await screen.findByText("“70,5” isn't a number. Type it like 1234.5.")).toBeInTheDocument();
    expect(box).toHaveValue("70,5");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(await a.list("metricLogs")).toEqual([]);
    await user.clear(box);
    await user.type(box, "70.5");
    await user.tab();
    await waitFor(async () => expect((await a.list("metricLogs")).map((l) => l.value)).toEqual([70.5]));
    expect(screen.queryByText(/isn't a number/)).not.toBeInTheDocument();
  });

  it("setup lists read budgets in the locale and refuse bad text inline", async () => {
    const a = await setup("de-DE");
    const user = await openAt(a, "/settings");
    await user.click(await screen.findByRole("tab", { name: "Money categories" }));
    await user.type(await screen.findByRole("textbox", { name: "New money category name" }), "Food");
    const budget = screen.getByLabelText("Monthly budget");
    await user.type(budget, "1.500");
    await user.click(screen.getByRole("button", { name: "Add money category" }));
    await waitFor(async () => expect((await a.list("moneyCategories")).find((c) => c.label === "Food")?.monthlyBudget).toBe(1500));

    const edit = await screen.findByRole("textbox", { name: "Monthly budget of Food" });
    expect(edit).toHaveValue("1500");
    await user.clear(edit);
    await user.type(edit, "12.5");
    await user.tab();
    expect(await screen.findByText("Monthly budget: type a number like 1234,5")).toBeInTheDocument();
    expect(edit).toHaveValue("12.5");
    expect((await a.list("moneyCategories")).find((c) => c.label === "Food")?.monthlyBudget).toBe(1500);
  });
});
