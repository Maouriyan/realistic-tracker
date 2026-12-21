import { readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { createImportRule, seedStarterSet } from "@/data/repo/setup";

const ics = (name: string) =>
  new File([readFileSync(path.resolve(import.meta.dirname, "../../fixtures/ics", name), "utf8")], name, { type: "text/calendar" });

async function openDialog() {
  const adapter = createMemoryAdapter();
  await adapter.open();
  await seedStarterSet(adapter, "student", guessDefaults("en-US"));
  const user = userEvent.setup();
  render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/settings"] })} />);
  await user.click(await screen.findByRole("tab", { name: "Data" }));
  await user.click(screen.getByRole("button", { name: "Import calendar" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2026-12-01" } });
  fireEvent.change(within(dialog).getByLabelText("To"), { target: { value: "2026-12-31" } });
  return { adapter, user, dialog };
}

describe("Calendar import dialog", () => {
  it("previews matches and unmatched events, then saves slots and a rule in one go", async () => {
    const { adapter, user, dialog } = await openDialog();
    const [first] = await adapter.list("categories");
    await createImportRule(adapter, { source: "calendar", match: "gym", targetId: first.id });

    await user.upload(within(dialog).getByLabelText("Calendar file"), ics("google.ics"));
    expect(await within(dialog).findByText(/Found 4 events between/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));

    // "Gym session" matched the rule; the three "Team sync" occurrences share one row, the moved one has its own.
    expect(within(dialog).getByRole("row", { name: new RegExp(first.label) })).toBeInTheDocument();
    expect(within(dialog).getByText("Team sync")).toBeInTheDocument();
    expect(within(dialog).getByText("Team sync (moved)")).toBeInTheDocument();
    const save = within(dialog).getByRole("checkbox", { name: "Save “Team sync” as a rule" });
    expect(save).toBeDisabled();

    await user.selectOptions(within(dialog).getByLabelText("Category for Team sync"), first.id);
    expect(save).toBeEnabled();
    await user.click(save);
    await user.click(within(dialog).getByRole("button", { name: "Import" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const slots = await adapter.list("timeSlots");
    expect(slots.length).toBeGreaterThan(0);
    expect(new Set(slots.map((s) => s.categoryId))).toEqual(new Set([first.id]));
    const rules = await adapter.list("importRules");
    expect(rules.map((r) => r.match).sort()).toEqual(["Team sync", "gym"]);
  });

  it("a pick for 'Team sync' does not file the moved occurrence of the same series", async () => {
    const { adapter, user, dialog } = await openDialog();
    const [first] = await adapter.list("categories");
    await user.upload(within(dialog).getByLabelText("Calendar file"), ics("google.ics"));
    await within(dialog).findByText(/Found 4 events between/);
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    await user.selectOptions(within(dialog).getByLabelText("Category for Team sync"), first.id);
    expect(within(dialog).getByLabelText("Category for Team sync (moved)")).toHaveValue("");
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const dates = (await adapter.list("timeSlots")).map((s) => `${s.date}`);
    // Three Team sync occurrences minus the moved one on 21 Dec: two days, in any zone the test runs in.
    expect(new Set(dates).size).toBeLessThanOrEqual(2);
    expect(dates.length).toBe(4); // two occurrences x two half-hours (09:00–10:00 UTC)
  });

  it("tells the user what to do when the range holds no events", async () => {
    const { user, dialog } = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2025-01-01" } });
    fireEvent.change(within(dialog).getByLabelText("To"), { target: { value: "2025-01-31" } });
    await user.upload(within(dialog).getByLabelText("Calendar file"), ics("google.ics"));
    expect(await within(dialog).findByText(/No events between .*Widen the dates or choose another file\./)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeDisabled();
  });

  it("explains a file that is not a calendar", async () => {
    const { user, dialog } = await openDialog();
    await user.upload(within(dialog).getByLabelText("Calendar file"), new File(["hello"], "notes.ics"));
    expect(await within(dialog).findByText(/doesn't look like a calendar file\. Choose an \.ics file to try again\./)).toBeInTheDocument();
  });
});
