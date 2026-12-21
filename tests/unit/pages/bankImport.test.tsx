import { readFileSync } from "node:fs";
import path from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { createAccount } from "@/data/repo/money";
import { createImportRule, seedStarterSet } from "@/data/repo/setup";

const csv = (name: string) =>
  new File([readFileSync(path.resolve(import.meta.dirname, "../../fixtures/csv", name), "utf8")], name, { type: "text/csv" });

async function openDialog(opts: { account?: boolean } = {}) {
  const adapter = createMemoryAdapter();
  await adapter.open();
  await seedStarterSet(adapter, "student", guessDefaults("en-US"));
  const account = opts.account === false ? undefined : await createAccount(adapter, { name: "Main bank", kind: "bank", balance: 500 });
  const user = userEvent.setup();
  render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/settings"] })} />);
  await user.click(await screen.findByRole("tab", { name: "Data" }));
  await user.click(screen.getByRole("button", { name: "Import bank CSV" }));
  const dialog = await screen.findByRole("dialog");
  return { adapter, user, dialog, account };
}

async function chooseFile(
  user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: string | File, account: string, bank = "Test Bank",
) {
  await user.upload(within(dialog).getByLabelText("Statement file"), typeof name === "string" ? csv(name) : name);
  await user.type(within(dialog).getByLabelText("Bank name"), bank);
  await user.selectOptions(within(dialog).getByLabelText("Account"), account);
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Next" })).toBeEnabled());
  await user.click(within(dialog).getByRole("button", { name: "Next" }));
}

describe("Bank import dialog", () => {
  it("imports a statement: preview, a category pick kept as a rule, balances and the saved mapping", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    const cats = await adapter.list("moneyCategories");
    const eating = cats.find((c) => c.label === "Eating out")!;
    await createImportRule(adapter, { source: "bank", match: "coffee", targetId: eating.id });

    await chooseFile(user, dialog, "signed.csv", account!.id);
    expect(within(dialog).getByLabelText("Date column")).toHaveValue("Date");
    expect(within(dialog).getByLabelText("Amount column")).toHaveValue("Amount");
    expect(await within(dialog).findByText("Reads 5 rows with these choices.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));

    expect(within(dialog).getByText(/5 transactions will be added to Main bank/)).toBeInTheDocument();
    expect(within(dialog).getByText(/2 filed by your rules, 3 to file below/)).toBeInTheDocument();
    const shop = within(dialog).getByLabelText(/Category for Corner\s+Shop \(expense\)/);
    const options = within(shop).getAllByRole("option").map((o) => o.textContent);
    expect(options).toContain("Groceries");
    expect(options).not.toContain("Salary"); // income categories aren't offered for an expense
    const groceries = cats.find((c) => c.label === "Groceries")!;
    await user.selectOptions(shop, groceries.id);
    await user.click(within(dialog).getByRole("checkbox", { name: /Save “Corner\s+Shop” as a rule/ }));
    const ruleText = within(dialog).getByLabelText(/Rule text for Corner\s+Shop/);
    await user.clear(ruleText);
    await user.type(ruleText, "corner");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const txs = await adapter.list("transactions");
    expect(txs).toHaveLength(5);
    expect(new Set(txs.map((t) => t.importBatchId)).size).toBe(1);
    expect(txs.find((t) => t.note === "COFFEE BAR")!.moneyCategoryId).toBe(eating.id);
    expect(txs.find((t) => t.note.includes("Corner"))!.moneyCategoryId).toBe(groceries.id);
    expect(txs.find((t) => t.note.startsWith("PAYMENT"))!.moneyCategoryId).toBeNull();
    // 500 - 3.5 - 3.5 + 1200 - 18.75 + 250
    expect((await adapter.get("accounts", account!.id))!.balance).toBe(1924.25);
    expect((await adapter.list("importRules")).map((r) => r.match).sort()).toEqual(["coffee", "corner"]);
    expect((await adapter.list("importMappings")).map((m) => m.bankName)).toEqual(["Test Bank"]);
  });

  it("re-importing the same file adds nothing and says so", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "signed.csv", account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Import bank CSV" }));
    const again = await screen.findByRole("dialog");
    // The bank name is remembered, so the saved mapping fills in the columns.
    await chooseFile(user, again, "signed.csv", account!.id);
    await user.click(await within(again).findByRole("button", { name: "Preview" }));
    expect(within(again).getByText(/Everything in this file was already imported/)).toBeInTheDocument();
    expect(within(again).getByRole("button", { name: "Import" })).toBeDisabled();
    expect(within(again).getAllByText("Already imported, skipped")).toHaveLength(5);
    expect(await adapter.list("transactions")).toHaveLength(5);
  });

  it("fills the mapping from the saved one for that bank, and survives a corrupt saved mapping", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await adapter.put("importMappings", {
      id: "m1", bankName: "Test Bank", mapping: { skipRows: "lots" }, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    });
    await chooseFile(user, dialog, "debit-credit.csv", account!.id, "test bank");
    expect(within(dialog).getByLabelText("Amounts are")).toHaveValue("debitCredit");
    expect(within(dialog).getByLabelText("Money out column")).toHaveValue("Debit");
    expect(await within(dialog).findByText("Reads 4 rows with these choices.")).toBeInTheDocument();
  });

  it("reports an unreadable row with its file row number but still lets the rest in", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "preamble.csv", account!.id, "Indian Bank");
    const skip = within(dialog).getByLabelText("Rows to skip above the column names");
    await user.clear(skip);
    await user.type(skip, "4");
    await user.selectOptions(within(dialog).getByLabelText("Date format"), "DD/MM/YYYY");
    expect(await within(dialog).findByText(/4 rows read fine\. Row 9: Couldn't read the date “31\/02\/2026”/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    expect(within(dialog).getByText(/1 row can't be read and will be skipped/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Row 9:/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await adapter.list("transactions")).toHaveLength(4);
  });

  it("tells the user to add an account when there is none", async () => {
    const { dialog } = await openDialog({ account: false });
    expect(within(dialog).getByText(/Add an account on the Money page first/)).toBeInTheDocument();
  });

  it("shows every row with its date, money in or out, and the category it will get", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    const eating = (await adapter.list("moneyCategories")).find((c) => c.label === "Eating out")!;
    await createImportRule(adapter, { source: "bank", match: "coffee", targetId: eating.id });
    await chooseFile(user, dialog, "signed.csv", account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    const rows = within(dialog).getAllByRole("row").slice(1, 6);
    expect(rows).toHaveLength(5);
    expect(within(rows[0]).getByText("COFFEE BAR")).toBeInTheDocument();
    expect(within(rows[0]).getByText("$3.50")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Eating out")).toBeInTheDocument();
    expect(within(rows[2]).getByText("$1,200.00")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Uncategorised")).toBeInTheDocument();

    // A pick shows up in the row it applies to.
    await user.selectOptions(within(dialog).getByLabelText(/Category for Corner\s+Shop \(expense\)/), (await adapter.list("moneyCategories")).find((c) => c.label === "Groceries")!.id);
    expect(within(within(dialog).getAllByRole("row")[4]).getByText("Groceries")).toBeInTheDocument();
  });

  it("shows the first 50 rows and the rest on request", async () => {
    const { user, dialog, account } = await openDialog();
    const lines = Array.from({ length: 60 }, (_, i) => `2026-11-${String((i % 28) + 1).padStart(2, "0")},Shop ${i},-${i + 1}.00`);
    await chooseFile(user, dialog, new File([`Date,Description,Amount\n${lines.join("\n")}\n`], "big.csv", { type: "text/csv" }), account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    const count = () => within(within(dialog).getByRole("table", { name: "Rows in the file and what happens to each" })).getAllByRole("row").length - 1;
    expect(count()).toBe(50);
    await user.click(within(dialog).getByRole("button", { name: "Show all 60 rows" }));
    expect(count()).toBe(60);
  });

  it("saves a ticked rule with the suggested text without editing it", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "signed.csv", account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    const groceries = (await adapter.list("moneyCategories")).find((c) => c.label === "Groceries")!;
    await user.selectOptions(within(dialog).getByLabelText(/Category for Corner\s+Shop \(expense\)/), groceries.id);
    await user.click(within(dialog).getByRole("checkbox", { name: /Save “Corner\s+Shop” as a rule/ }));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await adapter.list("importRules")).toMatchObject([{ source: "bank", match: "Corner   Shop", targetId: groceries.id }]);
  });

  it("reads a German file with a decimal comma without being told", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "decimal-comma.csv", account!.id, "Sparkasse");
    expect(within(dialog).getByLabelText("Decimal mark in amounts")).toHaveValue(",");
    await user.selectOptions(within(dialog).getByLabelText("Date format"), "DD.MM.YYYY");
    expect(await within(dialog).findByText("Reads 3 rows with these choices.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect((await adapter.list("transactions")).map((t) => t.amount).sort((x, y) => x - y)).toEqual([45.67, 1234.56, 2350]);
  });

  it("flags every row when the decimal mark is wrong instead of importing wrong amounts", async () => {
    const { user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "decimal-comma.csv", account!.id, "Sparkasse");
    await user.selectOptions(within(dialog).getByLabelText("Date format"), "DD.MM.YYYY");
    await user.selectOptions(within(dialog).getByLabelText("Decimal mark in amounts"), ".");
    expect(await within(dialog).findByText(/0 rows read fine\. Row 2: Couldn't read the amount/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeDisabled();
  });

  it("waits for saved transactions to load before it lets you preview or import", async () => {
    const adapter = createMemoryAdapter();
    await adapter.open();
    await seedStarterSet(adapter, "student", guessDefaults("en-US"));
    const account = await createAccount(adapter, { name: "Main bank", kind: "bank", balance: 500 });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const list = adapter.list.bind(adapter) as typeof adapter.list;
    adapter.list = (async (table: Parameters<typeof list>[0], filter?: Parameters<typeof list>[1]) => {
      if (table === "transactions") await gate;
      return list(table, filter as never);
    }) as typeof adapter.list;
    const user = userEvent.setup();
    render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/settings"] })} />);
    await user.click(await screen.findByRole("tab", { name: "Data" }));
    await user.click(screen.getByRole("button", { name: "Import bank CSV" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("Statement file"), csv("signed.csv"));
    await user.type(within(dialog).getByLabelText("Bank name"), "Test Bank");
    await user.selectOptions(within(dialog).getByLabelText("Account"), account.id);
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); }); // the file has been read by now
    expect(within(dialog).getByRole("button", { name: "Next" })).toBeDisabled();
    await act(async () => release());
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Next" })).toBeEnabled());
  });

  it("the import toast has an Undo that removes the import and moves the balance back", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    // Two rows, so this toast's text is its own (toasts from earlier tests may linger).
    const two = new File(["Date,Description,Amount\n2026-12-01,UNDO A,-10\n2026-12-02,UNDO B,-15\n"], "two.csv", { type: "text/csv" });
    await chooseFile(user, dialog, two, account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await adapter.list("transactions")).toHaveLength(2);
    expect((await adapter.get("accounts", account!.id))!.balance).toBe(475);
    const toastEl = (await screen.findByText("Imported 2 transactions")).closest("li") as HTMLElement;
    await user.click(within(toastEl).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect(await adapter.list("transactions")).toHaveLength(0));
    expect((await adapter.get("accounts", account!.id))!.balance).toBe(500);
    expect(await screen.findByText("Import removed")).toBeInTheDocument();
  });

  it("Settings → Data lists recent bank imports, and Remove asks first", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "signed.csv", account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const recent = await screen.findByRole("list", { name: "Recent bank imports" });
    const item = within(recent).getByRole("listitem");
    expect(item).toHaveTextContent("Main bank");
    expect(item).toHaveTextContent("5 transactions");
    await user.click(within(item).getByRole("button", { name: "Remove" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("This removes the 5 transactions it added and moves the balance back.");
    await user.click(within(confirm).getByRole("button", { name: "Remove import" }));
    await waitFor(async () => expect(await adapter.list("transactions")).toHaveLength(0));
    expect((await adapter.get("accounts", account!.id))!.balance).toBe(500);
    await waitFor(() => expect(screen.queryByRole("list", { name: "Recent bank imports" })).not.toBeInTheDocument());
  });

  it("shows how the balance will change, and can leave it as it is", async () => {
    const { adapter, user, dialog, account } = await openDialog();
    await chooseFile(user, dialog, "signed.csv", account!.id);
    await user.click(await within(dialog).findByRole("button", { name: "Preview" }));
    expect(within(dialog).getByText("Main bank balance will go from $500.00 to $1,924.25.")).toBeInTheDocument();
    const keep = within(dialog).getByRole("checkbox", { name: "These are already counted in my balance (don't change it)" });
    expect(keep).not.toBeChecked();
    await user.click(keep);
    expect(within(dialog).getByText("Main bank balance will stay at $500.00.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await adapter.list("transactions")).toHaveLength(5);
    expect((await adapter.get("accounts", account!.id))!.balance).toBe(500);
    const adj = (await adapter.list("accountLogs")).filter((l) => l.action === "import adjustment");
    expect(adj).toMatchObject([{ accountId: account!.id, balance: 500, previousBalance: 1924.25 }]);
  });

  it("warns when no amount shows which mark is the decimal one", async () => {
    const { user, dialog, account } = await openDialog();
    const unclear = new File(["Date,Description,Amount\n2026-12-01,RENT,-1.234\n2026-12-02,PAY,2.500\n"], "unclear.csv", { type: "text/csv" });
    await chooseFile(user, dialog, unclear, account!.id);
    expect(await within(dialog).findByText("Check the decimal mark — 1.234 could be 1234 or 1.234.")).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Decimal mark in amounts"), ",");
    expect(within(dialog).getByText("Check the decimal mark — 1.234 could be 1234 or 1.234.")).toBeInTheDocument();
  });
});
