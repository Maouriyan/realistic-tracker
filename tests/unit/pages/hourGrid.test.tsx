import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { DataProvider } from "@/data/DataProvider";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { StorageAdapter } from "@/data/adapter";
import type { Row } from "@/data/schema";
import { toggleSlot } from "@/data/repo/day";
import { HourGrid } from "@/pages/Day/HourGrid";

const D = "2026-12-10";
const NOW = "2026-01-01T00:00:00.000Z";
const stamp = { createdAt: NOW, updatedAt: NOW };

const settings: Row<"settings"> = {
  id: "settings", appName: "Realistic Tracker", currency: "USD", locale: "en-US", weightUnit: "kg",
  weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7, lastBackupAt: null,
  onboarded: true, schemaVersion: 1, firstUsedAt: null, backupSnoozedUntil: null, ...stamp,
};
const cat = (id: string, label: string, over: Partial<Row<"categories">> = {}): Row<"categories"> => ({
  id, label, color: "#bbf7d0", countsAsSleep: false, sortOrder: 0, archived: false, ...stamp, ...over,
});

async function setup(extra: Row<"categories">[] = []) {
  const a = createMemoryAdapter();
  await a.put("settings", settings);
  await a.putMany("categories", [cat("work", "Work"), cat("rest", "Rest", { sortOrder: 1 }), ...extra]);
  return a;
}

function renderGrid(a: StorageAdapter) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DataProvider adapter={a}><HourGrid date={D} /></DataProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const cell = (name: string) => screen.findByRole("button", { name });

describe("HourGrid", () => {
  it("ArrowDown moves focus one hour", async () => {
    const user = renderGrid(await setup());
    (await cell("00:00")).focus();
    await user.keyboard("{ArrowDown}");
    expect(await cell("01:00")).toHaveFocus();
    expect(screen.getByRole("button", { name: "01:00" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: "00:00" })).toHaveAttribute("tabindex", "-1");
    await user.keyboard("{ArrowRight}");
    expect(await cell("01:30")).toHaveFocus();
  });

  it("Shift+ArrowDown x2 then pick Work assigns three halves", async () => {
    const a = await setup();
    const user = renderGrid(a);
    (await cell("00:00")).focus();
    await user.keyboard("{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
    const bar = await screen.findByRole("group", { name: "Apply to selection" });
    expect(within(bar).getByText("3 half-hours selected")).toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: "Work" }));
    await waitFor(async () => expect(await a.list("timeSlots")).toHaveLength(3));
    expect((await a.list("timeSlots")).map((s) => `${s.hour}:${s.half}:${s.categoryId}`).sort()).toEqual([
      "0:0:work", "1:0:work", "2:0:work",
    ]);
    expect(screen.queryByRole("group", { name: "Apply to selection" })).not.toBeInTheDocument();
  });

  it("cell aria-label lists categories", async () => {
    const a = await setup();
    await toggleSlot(a, D, 7, 1, "work", true);
    await toggleSlot(a, D, 7, 1, "rest", true);
    renderGrid(a);
    expect(await cell("07:30, Work, Rest")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "07:00" })).toBeInTheDocument();
  });

  it("tapping a cell opens the picker and toggles a category", async () => {
    const a = await setup([cat("old", "Old", { archived: true })]);
    const user = renderGrid(a);
    await user.click(await cell("09:00"));
    const work = await screen.findByRole("button", { name: "Work", pressed: false });
    expect(screen.queryByRole("button", { name: "Old" })).not.toBeInTheDocument(); // archived is not offered
    await user.click(work);
    await waitFor(async () => expect(await a.list("timeSlots")).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Work", pressed: true })).toBeInTheDocument();
    expect(await cell("09:00, Work")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Work", pressed: true }));
    await waitFor(async () => expect(await a.list("timeSlots")).toHaveLength(0));
  });

  it("an archived category already on a slot still shows as a chip", async () => {
    const a = await setup([cat("old", "Old", { archived: true })]);
    await toggleSlot(a, D, 3, 0, "old", true);
    renderGrid(a);
    expect(await cell("03:00, Old")).toBeInTheDocument();
  });

  it("range mode: tap a start and an end, then Clear", async () => {
    const a = await setup();
    await toggleSlot(a, D, 10, 0, "work", true);
    await toggleSlot(a, D, 11, 0, "rest", true);
    const user = renderGrid(a);
    await user.click(await screen.findByRole("button", { name: "Select range" }));
    await user.click(await cell("10:00, Work"));
    await user.click(await cell("11:30"));
    const bar = await screen.findByRole("group", { name: "Apply to selection" });
    expect(within(bar).getByText("4 half-hours selected")).toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: "Clear" }));
    await waitFor(async () => expect(await a.list("timeSlots")).toHaveLength(0));
  });

  it("shows sleep and logged hours above the grid", async () => {
    const a = await setup([cat("sleep", "Sleep", { countsAsSleep: true })]);
    for (let h = 0; h < 7; h++) await toggleSlot(a, D, h, 0, "sleep", true);
    await toggleSlot(a, D, 7, 0, "sleep", true);
    await toggleSlot(a, D, 9, 1, "work", true);
    await toggleSlot(a, D, 9, 1, "rest", true); // same half-hour, counted once
    renderGrid(a);
    expect(await screen.findByText("Sleep: 4 h 0 m")).toBeInTheDocument();
    expect(screen.getByText("4.5 h logged")).toBeInTheDocument();
  });

  it("shows the empty-state hint on a day with nothing logged", async () => {
    renderGrid(await setup());
    expect(await screen.findByText("Tap an hour to log what you did.")).toBeInTheDocument();
  });
});
