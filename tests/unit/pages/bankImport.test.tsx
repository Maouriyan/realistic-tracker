import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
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

async function chooseFile(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: string, account: string, bank = "Test Bank") {
  await user.upload(within(dialog).getByLabelText("Statement file"), csv(name));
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
});
