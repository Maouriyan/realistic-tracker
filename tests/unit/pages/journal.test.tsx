import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { seedStarterSet } from "@/data/repo/setup";
import { setJournal } from "@/data/repo/day";

async function open(entries: Record<string, string>) {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "blank", { ...guessDefaults("en-US"), clock: "24h" });
  for (const [d, t] of Object.entries(entries)) await setJournal(a, d, t);
  render(<App adapter={a} history={createMemoryHistory({ initialEntries: ["/journal"] })} />);
  await screen.findByRole("heading", { name: "Journal", level: 1 });
}

describe("Journal", () => {
  it("search filters entries", async () => {
    await open({ "2026-12-01": "Went for a Walk", "2026-12-02": "Cooked dinner" });
    const user = userEvent.setup();
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    await user.type(screen.getByRole("searchbox", { name: "Search journal" }), "walk");
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Went for a Walk");
  });

  it("lists newest first", async () => {
    await open({ "2026-12-01": "old", "2026-12-05": "new" });
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("new");
  });

  it("shows the empty state", async () => {
    await open({});
    expect(await screen.findByText("No journal entries yet. Write one on the Day page.")).toBeInTheDocument();
  });
});
