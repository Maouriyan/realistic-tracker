import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { seedStarterSet } from "@/data/repo/setup";
import { guessDefaults } from "@/data/localeDefaults";

const NAV = ["Dashboard", "Day", "Week", "Calendar", "Journal", "Money", "Reports", "Settings"];

async function renderApp(path = "/dashboard") {
  const adapter = createMemoryAdapter();
  await adapter.open();
  await seedStarterSet(adapter, "blank", guessDefaults("en-US"));
  return render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: [path] })} />);
}

describe("app shell", () => {
  it("renders all eight nav links", async () => {
    await renderApp();
    await screen.findByRole("heading", { name: "Dashboard" });
    for (const name of NAV) {
      expect(screen.getAllByRole("link", { name }).length).toBeGreaterThan(0);
    }
  });

  it("shows app name", async () => {
    await renderApp();
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(screen.getAllByText("Realistic Tracker").length).toBeGreaterThan(0);
  });

  it("redirects / to the dashboard", async () => {
    await renderApp("/");
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });
});
