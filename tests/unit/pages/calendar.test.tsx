import { toDateStr } from "@/lib/dates";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { seedStarterSet, updateSettings } from "@/data/repo/setup";
import { setMood } from "@/data/repo/day";

async function open(weekStart: "mon" | "sun", date = "2026-12-10") {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
  await updateSettings(a, { weekStart });
  await setMood(a, "2026-12-10", 5);
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: [`/calendar?date=${date}`] })} />);
  await screen.findByRole("heading", { name: "Calendar", level: 1 });
  return a;
}

describe("Calendar", () => {
  it("Sunday start puts Sunday in first column", async () => {
    await open("sun");
    const headers = await screen.findAllByRole("columnheader");
    expect(headers[0]).toHaveTextContent(/^Sun/);
    // December 2026 starts on a Tuesday, so the grid begins Sunday 2026-11-29.
    expect(document.querySelector("a[data-date]")?.getAttribute("data-date")).toBe("2026-11-29");
  });

  it("Monday start begins on a Monday", async () => {
    await open("mon");
    expect((await screen.findAllByRole("columnheader"))[0]).toHaveTextContent(/^Mon/);
    expect(document.querySelector("a[data-date]")?.getAttribute("data-date")).toBe("2026-11-30");
  });

  it("day with mood 5 renders dot with label \"Mood 5 of 5\"", async () => {
    await open("mon");
    const cell = await screen.findByRole("link", { name: /December 10, 2026/ });
    expect(await within(cell).findByRole("img", { name: "Mood 5 of 5" })).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: /Mood/ })).toHaveLength(1);
  });

  it("is a grid with rows and cells, and marks today", async () => {
    await open("mon", toDateStr(new Date()).slice(0, 7) + "-15");
    const grid = await screen.findByRole("grid");
    expect(within(grid).getAllByRole("row")).toHaveLength(7);
    expect(within(grid).getAllByRole("gridcell").length).toBeGreaterThanOrEqual(48);
    expect(grid.querySelectorAll('[aria-current="date"]').length).toBe(1);
  });

  it("each row has a Week link", async () => {
    await open("mon");
    expect(await screen.findAllByRole("link", { name: /^Open week of/ })).toHaveLength(6);
  });
});
