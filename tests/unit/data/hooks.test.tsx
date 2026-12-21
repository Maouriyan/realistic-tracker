import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DataProvider } from "@/data/DataProvider";
import { useFormatters, useRows, useSettings } from "@/data/hooks";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import type { Row } from "@/data/schema";

const NOW = "2026-01-01T00:00:00.000Z";
const cat = (id: string, label: string): Row<"categories"> => ({
  id, label, color: "#fff", countsAsSleep: false, sortOrder: 0, archived: false, createdAt: NOW, updatedAt: NOW,
});
const settingsRow = (over: Partial<Row<"settings">> = {}): Row<"settings"> => ({
  id: "settings", appName: "Realistic Tracker", currency: "EUR", locale: "de-DE", weightUnit: "kg",
  weekStart: "mon", clock: "24h", theme: "system", backupReminderDays: 7, lastBackupAt: null,
  onboarded: true, schemaVersion: 1, firstUsedAt: null, backupSnoozedUntil: null,
  createdAt: NOW, updatedAt: NOW, ...over,
});

function wrapperFor(adapter: ReturnType<typeof createMemoryAdapter>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <DataProvider adapter={adapter}>{children}</DataProvider>
    </QueryClientProvider>
  );
}

function Cats() {
  const { data, isLoading } = useRows("categories");
  return <div>{isLoading ? "loading" : data.map((c) => c.label).join(",") || "none"}</div>;
}

describe("data hooks", () => {
  it("useRows re-renders after adapter.put on same table", async () => {
    const adapter = createMemoryAdapter();
    const Wrapper = wrapperFor(adapter);
    render(<Cats />, { wrapper: Wrapper });
    expect(await screen.findByText("none")).toBeInTheDocument();
    await act(() => adapter.put("categories", cat("c1", "Work")));
    expect(await screen.findByText("Work")).toBeInTheDocument();
  });

  it("useRows does not refetch for unrelated table", async () => {
    const adapter = createMemoryAdapter();
    const list = vi.spyOn(adapter, "list");
    render(<Cats />, { wrapper: wrapperFor(adapter) });
    await screen.findByText("none");
    const calls = list.mock.calls.length;
    await act(() => adapter.put("settings", settingsRow()));
    await new Promise((r) => setTimeout(r, 50));
    expect(list.mock.calls.length).toBe(calls);
  });

  it("useSettings and useFormatters follow the settings row, with a fallback before onboarding", async () => {
    const adapter = createMemoryAdapter();
    function Probe() {
      const s = useSettings();
      const f = useFormatters();
      return <div>{`${s ? "has" : "no"}-settings ${f.money(1234.5)}`}</div>;
    }
    render(<Probe />, { wrapper: wrapperFor(adapter) });
    expect(await screen.findByText(/^no-settings \$1,234\.50|^no-settings .*1.*234/)).toBeInTheDocument();
    await act(() => adapter.put("settings", settingsRow()));
    await waitFor(() => expect(screen.getByText(/^has-settings 1\.234,50\s€$/)).toBeInTheDocument());
  });
});
