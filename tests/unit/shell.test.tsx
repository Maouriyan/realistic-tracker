import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";

const NAV = ["Dashboard", "Day", "Week", "Calendar", "Journal", "Money", "Reports", "Settings"];

function renderApp(path = "/dashboard") {
  return render(<App adapter={createMemoryAdapter()} history={createMemoryHistory({ initialEntries: [path] })} />);
}

describe("app shell", () => {
  it("renders all eight nav links", async () => {
    renderApp();
    await screen.findByRole("heading", { name: "Dashboard" });
    for (const name of NAV) {
      expect(screen.getAllByRole("link", { name }).length).toBeGreaterThan(0);
    }
  });

  it("shows app name", async () => {
    renderApp();
    await screen.findByRole("heading", { name: "Dashboard" });
    expect(screen.getAllByText("Realistic Tracker").length).toBeGreaterThan(0);
  });

  it("redirects / to the dashboard", async () => {
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });
});
