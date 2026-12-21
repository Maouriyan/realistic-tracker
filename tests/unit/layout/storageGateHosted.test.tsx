// @vitest-environment-options {"url": "https://realistic-tracker.pages.dev/app/"}
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { StorageGate } from "@/components/layout/StorageGate";
import { StorageUnavailableError } from "@/data/adapter";
import { DataProvider } from "@/data/DataProvider";
import { createMemoryAdapter } from "@/data/memoryAdapter";

describe("StorageGate on the hosted app", () => {
  it("doesn't link to the online version it is already on", async () => {
    expect(window.location.origin).toBe("https://realistic-tracker.pages.dev");
    const adapter = createMemoryAdapter();
    vi.spyOn(adapter, "open").mockRejectedValue(new StorageUnavailableError("blocked"));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DataProvider adapter={adapter}>
          <StorageGate><p>the app</p></StorageGate>
        </DataProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "This browser won't let Realistic Tracker save data here" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open the online version" })).not.toBeInTheDocument();
    expect(screen.getByText(/Try a normal \(not private\) window, or another browser/)).toBeInTheDocument();
  });
});
