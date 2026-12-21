import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { STARTER_SETS } from "@/data/starterSets";

describe("onboarding", () => {
  it("choosing Student and finishing writes settings.onboarded and Student categories", async () => {
    const adapter = createMemoryAdapter();
    const user = userEvent.setup();
    render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/dashboard"] })} />);

    // not onboarded: redirected to the welcome screen, no sidebar
    await screen.findByRole("heading", { name: "Choose a starting point" });
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /Student/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Currency, units and clock" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      await screen.findByText(/Your data stays in this browser on this device\. Nothing is sent anywhere\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The online app and the downloaded file keep separate data. Use a backup to move between them."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start tracking" }));

    await screen.findByRole("heading", { name: "Dashboard" });
    const settings = await adapter.get("settings", "settings");
    expect(settings?.onboarded).toBe(true);
    const labels = (await adapter.list("categories")).map((c) => c.label).sort();
    expect(labels).toEqual(STARTER_SETS.student.categories.map((c) => c.label).sort());
    expect(labels).toContain("Study");
    expect((await adapter.list("habits")).map((h) => h.label)).toContain("Drink water");
  });

  it("Back returns to the previous step and keeps the choice", async () => {
    const user = userEvent.setup();
    render(<App adapter={createMemoryAdapter()} history={createMemoryHistory({ initialEntries: ["/welcome"] })} />);
    await user.click(await screen.findByRole("radio", { name: /Parent/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: /Parent/ })).toBeChecked());
    expect(screen.getByRole("radio", { name: /Working professional/ })).not.toBeChecked();
  });
});
