import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StorageGate } from "@/components/layout/StorageGate";
import { StorageUnavailableError } from "@/data/adapter";
import { DataProvider } from "@/data/DataProvider";
import { createMemoryAdapter } from "@/data/memoryAdapter";

function renderGate(adapter: ReturnType<typeof createMemoryAdapter>) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <DataProvider adapter={adapter}>
        <StorageGate>
          <p>the app</p>
        </StorageGate>
      </DataProvider>
    </QueryClientProvider>,
  );
}

describe("StorageGate", () => {
  it("renders refusal screen when open throws StorageUnavailableError", async () => {
    const adapter = createMemoryAdapter();
    vi.spyOn(adapter, "open").mockRejectedValue(new StorageUnavailableError("blocked"));
    renderGate(adapter);
    expect(
      await screen.findByRole("heading", { name: "This browser won't let Realistic Tracker save data here" }),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open the online version" });
    expect(link).toHaveAttribute("href", "https://realistic-tracker.pages.dev/app/");
    expect(screen.queryByText("the app")).not.toBeInTheDocument();
  });

  it("Restore from backup explains where a backup can be restored when this browser can't save", async () => {
    const adapter = createMemoryAdapter();
    vi.spyOn(adapter, "open").mockRejectedValue(new StorageUnavailableError("blocked"));
    renderGate(adapter);
    await userEvent.click(await screen.findByRole("button", { name: "Restore from backup" }));
    expect(await screen.findByText(/A backup can be restored only in a browser that lets Realistic Tracker save data/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Restore from backup opens the restore dialog when storage works but the data couldn't be opened", async () => {
    const adapter = createMemoryAdapter();
    vi.spyOn(adapter, "open").mockRejectedValue(new Error("disk exploded"));
    renderGate(adapter);
    await userEvent.click(await screen.findByRole("button", { name: "Restore from backup" }));
    expect(await screen.findByRole("dialog", { name: "Restore from a backup" })).toBeInTheDocument();
  });

  it("renders children when open succeeds, requesting persistence once", async () => {
    const adapter = createMemoryAdapter();
    const persist = vi.spyOn(adapter, "requestPersistence");
    renderGate(adapter);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText("the app")).not.toBeInTheDocument();
    expect(await screen.findByText("the app")).toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("renders a readable error screen for unexpected open errors", async () => {
    const adapter = createMemoryAdapter();
    vi.spyOn(adapter, "open").mockRejectedValue(new Error("disk exploded"));
    renderGate(adapter);
    expect(await screen.findByText("disk exploded")).toBeInTheDocument();
    expect(screen.queryByText("the app")).not.toBeInTheDocument();
  });
});
