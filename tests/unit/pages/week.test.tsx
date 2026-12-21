import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import { toggleSlot } from "@/data/repo/day";

describe("Week page", () => {
  it("adds, deletes and undoes a task; summarises hours", async () => {
    const a = createMemoryAdapter();
    await a.open();
    await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
    await createItem(a, "weeklyTaskGroups", { label: "Home", color: "#fff" });
    const cat = await createItem(a, "categories", { label: "Work", color: "#bbf7d0", countsAsSleep: false });
    await toggleSlot(a, "2026-12-22", 9, 0, cat.id, true);
    await toggleSlot(a, "2026-12-22", 9, 1, cat.id, true);
    const user = userEvent.setup();
    render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/week?date=2026-12-23"] })} />);
    await screen.findByRole("heading", { name: /^Week of/, level: 1 });
    await user.type(await screen.findByRole("textbox", { name: "Add a task to Home" }), "Clean{Enter}");
    expect(await screen.findByRole("textbox", { name: "Task: Clean" })).toBeInTheDocument();
    const hours = screen.getByRole("region", { name: "Hours this week" });
    expect(await within(hours).findByText("1.0 h")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete task Clean" }));
    expect(screen.queryByRole("textbox", { name: "Task: Clean" })).not.toBeInTheDocument();
    await user.click(await within((await screen.findByText("Task deleted")).closest("li") as HTMLElement).findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("textbox", { name: "Task: Clean" })).toBeInTheDocument();
  });
});
