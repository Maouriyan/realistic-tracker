import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { exportWorkbook } from "@/backup/export";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { setMood } from "@/data/repo/day";
import { seedStarterSet } from "@/data/repo/setup";

async function openData() {
  const adapter = createMemoryAdapter();
  await adapter.open();
  await seedStarterSet(adapter, "student", guessDefaults("en-US"));
  await setMood(adapter, "2026-12-01", 4);
  const user = userEvent.setup();
  render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/settings"] })} />);
  await user.click(await screen.findByRole("tab", { name: "Data" }));
  return { adapter, user };
}

const bytesOf = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

describe("Settings → Data", () => {
  it("shows the origin note, a working calendar import and a disabled bank placeholder", async () => {
    await openData();
    expect(screen.getByText("The online app and the downloaded file keep separate data. Use a backup to move between them.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import calendar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Import bank CSV" })).toBeDisabled();
  });

  it("Reset needs RESET typed, then empties everything", async () => {
    const { adapter, user } = await openData();
    await user.click(screen.getByRole("button", { name: "Reset everything…" }));
    const confirm = await screen.findByRole("button", { name: "Delete everything" });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/Type RESET to confirm/), "reset");
    expect(confirm).toBeDisabled();
    await user.clear(screen.getByLabelText(/Type RESET to confirm/));
    await user.type(screen.getByLabelText(/Type RESET to confirm/), "RESET");
    await user.click(confirm);
    await waitFor(async () => expect(await adapter.list("categories")).toEqual([]));
    expect(await adapter.get("settings", "settings")).toBeUndefined();
  });

  it("Restore lists each blocking error as sheet, row and column, and keeps Apply off", async () => {
    const { adapter, user } = await openData();
    const wb = exportWorkbook(await adapter.snapshot());
    wb.Sheets["Daily"]["B2"] = { t: "n", v: 7 };
    await user.click(screen.getByRole("button", { name: "Restore…" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("Backup file"), new File([bytesOf(wb)], "b.xlsx"));
    expect(await within(dialog).findByText(/Daily, row 2, column Mood:/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("Restore shows the merge note and summary, then applies", async () => {
    const { adapter, user } = await openData();
    const file = new File([bytesOf(exportWorkbook(await adapter.snapshot()))], "b.xlsx");
    await setMood(adapter, "2026-12-02", 2);
    await user.click(screen.getByRole("button", { name: "Restore…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Merging adds and updates; things you deleted elsewhere won't be deleted here.")).toBeInTheDocument();
    await user.upload(within(dialog).getByLabelText("Backup file"), file);
    expect(await within(dialog).findByRole("row", { name: /Moods/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect((await adapter.list("moods")).map((m) => m.date).sort()).toEqual(["2026-12-01", "2026-12-02"]);
  });
});
