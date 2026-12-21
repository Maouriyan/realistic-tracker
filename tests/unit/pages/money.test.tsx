import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { StorageAdapter } from "@/data/adapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import {
  addTransaction, createAccount, lendMoney, markReimbursable, recordPayment, type TxDraft,
} from "@/data/repo/money";
import { toDateStr } from "@/lib/dates";

const TODAY = toDateStr(new Date());
const draft = (over: Partial<TxDraft> = {}): TxDraft => ({
  date: TODAY, amount: 100, type: "expense", reimbursable: false, moneyCategoryId: null, accountId: null,
  toAccountId: null, note: "", importBatchId: null, importHash: null, ...over,
});

async function setup() {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
  return a;
}

async function open(a: StorageAdapter) {
  const user = userEvent.setup();
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/money"] })} />);
  await screen.findByRole("heading", { name: "Money", level: 1 });
  return user;
}
const region = (name: string) => screen.findByRole("region", { name });
const group = async (name: string) => within(await screen.findByRole("group", { name }));

describe("summary strip", () => {
  it("net worth renders 1400 for fixture", async () => {
    const a = await setup();
    await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    await createAccount(a, { name: "Wallet", kind: "cash", balance: 200 });
    await createAccount(a, { name: "Visa", kind: "credit_card", balance: 100 });
    await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    await open(a);
    expect(await (await group("Net worth")).findByText("$1,400.00")).toBeInTheDocument();
    expect((await group("Cash on hand")).getByText("$1,200.00")).toBeInTheDocument();
    expect((await group("Owed to me")).getByText("$300.00")).toBeInTheDocument();
    expect((await group("Card debt")).getByText("$100.00")).toBeInTheDocument();
  });
});

describe("accounts", () => {
  it("shows the exact description and a total per kind", async () => {
    const a = await setup();
    await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    await createAccount(a, { name: "Second", kind: "bank", balance: 50 });
    await open(a);
    const accounts = within(await region("Accounts"));
    expect(accounts.getByText("Your accounts and cards. Transactions you log here update their balances automatically.")).toBeInTheDocument();
    expect(accounts.getByText("Bank total: $1,050.00")).toBeInTheDocument();
  });

  it("Reconcile shows previous → new and writes the new balance", async () => {
    const a = await setup();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 1000 });
    const user = await open(a);
    const accounts = within(await region("Accounts"));
    await user.click(await accounts.findByRole("button", { name: "Reconcile Bank" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("New balance"));
    await user.type(dialog.getByLabelText("New balance"), "950");
    expect(dialog.getByText("$1,000.00 → $950.00")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Save balance" }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(950));
  });

  it("adds an account and archives one", async () => {
    const a = await setup();
    await createAccount(a, { name: "Old", kind: "cash", balance: 5 });
    const user = await open(a);
    const accounts = within(await region("Accounts"));
    await user.click(await accounts.findByRole("button", { name: "Add account" }));
    await user.type(accounts.getByLabelText("Account name"), "Savings pot");
    await user.selectOptions(accounts.getByLabelText("Kind"), "savings");
    await user.type(accounts.getByLabelText("Balance now"), "40");
    await user.click(accounts.getByRole("button", { name: "Add" }));
    expect(await accounts.findByText("Savings pot")).toBeInTheDocument();
    await user.click(accounts.getByRole("button", { name: "Archive Old" }));
    await waitFor(() => expect(accounts.queryByText("Old")).not.toBeInTheDocument());
    expect((await a.list("accounts")).find((x) => x.name === "Old")!.archived).toBe(true);
  });
});

describe("this month", () => {
  it("budget bar shows 75% for 750/1000", async () => {
    const a = await setup();
    const food = await createItem(a, "moneyCategories", { label: "Food", kind: "expense", color: "#fca5a5", monthlyBudget: 1000 });
    await addTransaction(a, draft({ amount: 750, moneyCategoryId: food.id }));
    await addTransaction(a, draft({ amount: 2000, type: "income", note: "pay" }));
    await open(a);
    const month = within(await region("This month"));
    const bar = await month.findByRole("progressbar", { name: "Food budget" });
    expect(bar).toHaveAttribute("aria-valuenow", "75");
    expect(month.getByText("75%")).toBeInTheDocument();
    expect(month.getByText("Income: $2,000.00")).toBeInTheDocument();
    expect(month.getByText("Expenses: $750.00")).toBeInTheDocument();
  });

  it("shows Waiting to be paid back for open reimbursements", async () => {
    const a = await setup();
    const t = await addTransaction(a, draft({ amount: 80 }));
    await markReimbursable(a, t.id, { who: "Work" });
    await open(a);
    const month = within(await region("This month"));
    expect(await month.findByText("Waiting to be paid back: $80.00")).toBeInTheDocument();
  });
});

describe("transactions", () => {
  it("filter by Uncategorised shows null-category tx", async () => {
    const a = await setup();
    const food = await createItem(a, "moneyCategories", { label: "Food", kind: "expense", color: "#fca5a5", monthlyBudget: null });
    await addTransaction(a, draft({ moneyCategoryId: food.id, note: "groceries" }));
    await addTransaction(a, draft({ moneyCategoryId: null, note: "mystery" }));
    const user = await open(a);
    const tx = within(await region("Transactions"));
    expect(await tx.findByText(/groceries/)).toBeInTheDocument();
    await user.selectOptions(tx.getByLabelText("Category"), "__none__");
    expect(tx.getByText(/mystery/)).toBeInTheDocument();
    expect(tx.queryByText(/groceries/)).not.toBeInTheDocument();
  });

  it("searches by text and deletes with undo", async () => {
    const a = await setup();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 500 });
    await addTransaction(a, draft({ note: "coffee beans", accountId: bank.id, amount: 20 }));
    await addTransaction(a, draft({ note: "taxi", amount: 5 }));
    const user = await open(a);
    const tx = within(await region("Transactions"));
    await user.type(await tx.findByLabelText("Search"), "coffee");
    expect(tx.queryByText(/taxi/)).not.toBeInTheDocument();
    await user.click(tx.getByRole("button", { name: /^Delete/ }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(500));
    const toastEl = (await screen.findAllByText("Transaction deleted")).at(-1)!.closest("li")!;
    await user.click(within(toastEl as HTMLElement).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(480));
  });

  it("add form defaults the date to today and saves a changed date", async () => {
    const a = await setup();
    const user = await open(a);
    const tx = within(await region("Transactions"));
    await user.click(await tx.findByRole("button", { name: "Add transaction" }));
    expect(tx.getByLabelText("Date")).toHaveValue(TODAY);
    fireEvent.change(tx.getByLabelText("Date"), { target: { value: "2026-12-02" } });
    await user.type(tx.getByLabelText("Amount"), "12");
    await user.click(tx.getByRole("button", { name: "Add" }));
    await waitFor(async () => expect(await a.list("transactions")).toMatchObject([{ date: "2026-12-02", amount: 12 }]));
  });

  it("turning 'I'll get this back' off on an expense with payments is refused with a message", async () => {
    const a = await setup();
    const t = await addTransaction(a, draft({ note: "taxi", amount: 30 }));
    const r = await markReimbursable(a, t.id, { who: "Work" });
    await recordPayment(a, r.id, { date: TODAY, amount: 5, note: "" });
    const user = await open(a);
    const tx = within(await region("Transactions"));
    await user.click(await tx.findByRole("button", { name: /^Edit/ }));
    await user.click(tx.getByRole("switch", { name: "I'll get this back" }));
    await user.click(tx.getByRole("button", { name: "Save" }));
    expect((await screen.findAllByText(/Remove the payments recorded against this first/)).length).toBeGreaterThan(0);
    expect(await a.list("receivables")).toHaveLength(1);
  });

  it("edit shows the 'I'll get this back' toggle and marks the expense", async () => {
    const a = await setup();
    await addTransaction(a, draft({ note: "taxi", amount: 30 }));
    const user = await open(a);
    const tx = within(await region("Transactions"));
    await user.click(await tx.findByRole("button", { name: /^Edit/ }));
    await user.click(tx.getByRole("switch", { name: "I'll get this back" }));
    await user.type(tx.getByLabelText("Who pays you back?"), "Work");
    await user.click(tx.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await a.list("receivables")).toMatchObject([{ who: "Work", amount: 30 }]));
  });
});

describe("Owed to me", () => {
  it("shows the exact description and the total", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    await open(a);
    const owed = within(await region("Owed to me"));
    expect(owed.getByText("Money people or work owe you. Mark an expense “I'll get this back” (all of it, or the others' share of a split bill), or add money you lent.")).toBeInTheDocument();
    expect(await owed.findByText("Total owed to you: $300.00")).toBeInTheDocument();
  });

  it("overdue receivable row has “Overdue” badge and sorts first", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Fresh", amount: 10, reason: "a", date: "2020-01-01" });
    await lendMoney(a, { who: "Late", amount: 20, reason: "b", date: TODAY, dueDate: "2020-02-01" });
    await open(a);
    const owed = within(await region("Owed to me"));
    const rows = await owed.findAllByRole("listitem", { name: /owes you/ });
    expect(rows[0]).toHaveAccessibleName(/Late/);
    expect(within(rows[0]).getByText("Overdue")).toBeInTheDocument();
    expect(within(rows[1]).queryByText("Overdue")).not.toBeInTheDocument();
  });

  it("filter by person groups names case-insensitively and shows that person's total", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    await lendMoney(a, { who: "sam ", amount: 50, reason: "lunch", date: TODAY });
    await lendMoney(a, { who: "Priya", amount: 70, reason: "ticket", date: TODAY });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    const filter = await owed.findByLabelText("Person");
    expect(within(filter).getAllByRole("option").map((o) => o.textContent)).toEqual(["Everyone", "Priya", "Sam"]);
    await user.selectOptions(filter, "sam");
    expect(owed.getAllByRole("listitem", { name: /owes you/ })).toHaveLength(2);
    expect(owed.getByText("Sam owes you: $350.00")).toBeInTheDocument();
    expect(owed.queryByText(/Priya/, { selector: "li *" })).not.toBeInTheDocument();
  });

  it("lists who, kind, amount, received, outstanding, date and due date", async () => {
    const a = await setup();
    const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: "2026-12-10", dueDate: "2099-01-05" });
    await recordPayment(a, r.id, { date: "2026-12-11", amount: 100, note: "" });
    await open(a);
    const row = within(await screen.findByRole("listitem", { name: "Sam owes you" }));
    expect(row.getByText("Lent")).toBeInTheDocument();
    expect(row.getByText("rent")).toBeInTheDocument();
    expect(row.getByText("Amount $300.00")).toBeInTheDocument();
    expect(row.getByText("Received $100.00")).toBeInTheDocument();
    expect(row.getByText("Still owed $200.00")).toBeInTheDocument();
    expect(row.getByText(/Due/)).toBeInTheDocument();
  });

  it("I lent money records a receivable from the chosen account", async () => {
    const a = await setup();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 800 });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    await user.click(await owed.findByRole("button", { name: "I lent money" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Who"), "Sam");
    await user.type(dialog.getByLabelText("Amount"), "300");
    await user.type(dialog.getByLabelText("Reason"), "rent");
    await user.selectOptions(dialog.getByLabelText("Paid from"), bank.id);
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(500));
    expect(await a.list("receivables")).toMatchObject([{ who: "Sam", amount: 300, kind: "lent", date: TODAY }]);
  });

  it("Record payment defaults to the outstanding amount and settles the entry", async () => {
    const a = await setup();
    const bank = await createAccount(a, { name: "Bank", kind: "bank", balance: 500 });
    await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY, fromAccountId: bank.id });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    await user.click(await owed.findByRole("button", { name: "Record payment from Sam" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText("Amount")).toHaveValue("300");
    await user.selectOptions(dialog.getByLabelText("Into account"), bank.id);
    await user.click(dialog.getByRole("button", { name: "Record payment" }));
    await waitFor(async () => expect((await a.get("accounts", bank.id))!.balance).toBe(500));
    expect(await a.list("receivablePayments")).toMatchObject([{ amount: 300, date: TODAY, toAccountId: bank.id }]);
  });

  it("Settled tab holds fully paid entries, with deletable payments and undo", async () => {
    const a = await setup();
    const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    await recordPayment(a, r.id, { date: TODAY, amount: 300, note: "cash" });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    expect(await owed.findByText("Nothing is owed to you right now.")).toBeInTheDocument();
    await user.click(owed.getByRole("tab", { name: "Settled" }));
    const row = within(await owed.findByRole("listitem", { name: "Sam paid you back" }));
    await user.click(row.getByRole("button", { name: "Payments (1)" }));
    await user.click(row.getByRole("button", { name: /^Delete payment/ }));
    await waitFor(async () => expect((await a.list("receivablePayments")).length).toBe(0));
    const toastEl = (await screen.findAllByText("Payment deleted")).at(-1)!.closest("li")!;
    await user.click(within(toastEl as HTMLElement).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await a.list("receivablePayments")).length).toBe(1));
  });

  it("edits a receivable and refuses an amount below what was received", async () => {
    const a = await setup();
    const r = await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    await recordPayment(a, r.id, { date: TODAY, amount: 100, note: "" });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    await user.click(await owed.findByRole("button", { name: "Edit Sam" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.clear(dialog.getByLabelText("Amount"));
    await user.type(dialog.getByLabelText("Amount"), "50");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect((await screen.findAllByText("The amount can't go below what has already been received")).length).toBeGreaterThan(0);
    expect((await a.get("receivables", r.id))!.amount).toBe(300);
    await user.clear(dialog.getByLabelText("Amount"));
    await user.type(dialog.getByLabelText("Amount"), "400");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await a.get("receivables", r.id))!.amount).toBe(400));
  });

  it("deletes a receivable with undo", async () => {
    const a = await setup();
    await lendMoney(a, { who: "Sam", amount: 300, reason: "rent", date: TODAY });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    await user.click(await owed.findByRole("button", { name: "Delete Sam" }));
    await waitFor(async () => expect((await a.list("receivables")).length).toBe(0));
    const toastEl = (await screen.findAllByText("Entry deleted")).at(-1)!.closest("li")!;
    await user.click(within(toastEl as HTMLElement).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await a.list("receivables")).length).toBe(1));
  });

  it("a reimbursement's amount can be lowered to a share in the dialog, never above the expense", async () => {
    const a = await setup();
    const t = await addTransaction(a, draft({ amount: 80, note: "taxi" }));
    const r = await markReimbursable(a, t.id, { who: "Work" });
    const user = await open(a);
    const owed = within(await region("Owed to me"));
    await user.click(await owed.findByRole("button", { name: "Edit Work" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Up to the expense's $80.00. For a split bill, enter the others' share.")).toBeInTheDocument();
    const box = dialog.getByLabelText("Amount I'll get back");
    await user.clear(box);
    await user.type(box, "90");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("What you'll get back can't be more than the expense");
    await user.clear(box);
    await user.type(box, "30");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await a.get("receivables", r.id))!.amount).toBe(30));
  });

  it("a split bill: dinner 100, the flatmate owes 50, and the month counts 50 as spent", async () => {
    const a = await setup();
    const food = await createItem(a, "moneyCategories", { label: "Dinners", kind: "expense", color: "#fecaca", monthlyBudget: 200 });
    const user = await open(a);
    const tx = within(await region("Transactions"));
    await user.click(await tx.findByRole("button", { name: "Add transaction" }));
    await user.type(tx.getByLabelText("Amount"), "100");
    await user.selectOptions(within(tx.getByRole("form", { name: "Add transaction" })).getByLabelText("Category"), food.id);
    await user.click(tx.getByRole("switch", { name: "I'll get this back" }));
    expect(tx.getByLabelText("Amount I'll get back")).toHaveAttribute("placeholder", "All of it");
    await user.type(tx.getByLabelText("Amount I'll get back"), "50");
    await user.type(tx.getByLabelText("Who pays you back?"), "Flatmate");
    await user.click(tx.getByRole("button", { name: "Add" }));
    await waitFor(async () => expect((await a.list("receivables")).map((r) => r.amount)).toEqual([50]));
    expect((await a.list("transactions")).map((t) => t.amount)).toEqual([100]);
    const month = within(await region("This month"));
    expect(await month.findByText("Expenses: $50.00")).toBeInTheDocument();
    expect(month.getByText(/\$50\.00 of \$200\.00/)).toBeInTheDocument();
    expect(month.getByText("Waiting to be paid back: $50.00")).toBeInTheDocument();
  });
});

describe("deep link from the dashboard banner", () => {
  async function openAt(path: string) {
    const a = await setup();
    render(<App adapter={a} history={createMemoryHistory({ initialEntries: [path] })} />);
    await screen.findByRole("heading", { name: "Money", level: 1 });
  }

  it("?section=owed scrolls the Owed to me section into view", async () => {
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this); });
    try {
      await openAt("/money?section=owed");
      await waitFor(() => expect(scrolled).toHaveLength(1));
      expect(scrolled[0].id).toBe("owed-to-me");
      expect(scrolled[0]).toBe(await region("Owed to me"));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("without the param nothing scrolls, and an unknown section is ignored", async () => {
    const spy = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = spy;
    try {
      await openAt("/money?section=nope");
      await region("Owed to me");
      expect(spy).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
