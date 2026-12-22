import { useEffect, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StorageAdapter } from "./adapter";
import { AdapterContext, type TablesMeta } from "./hooks";

export function DataProvider({ adapter, children }: { adapter: StorageAdapter; children: ReactNode }) {
  const queryClient = useQueryClient();

  useEffect(
    () =>
      adapter.subscribe((changed) => {
        void queryClient.invalidateQueries({
          predicate: (q) => {
            const tables = (q.meta as TablesMeta | undefined)?.tables;
            return !!tables && tables.some((t) => changed.includes(t));
          },
        });
      }),
    [adapter, queryClient],
  );

  // Dev-only: lets e2e tests seed data through page.evaluate, and `__seedLarge` fills three years of
  // data for the performance check (scripts/seed-large.ts), and `__seedDemo` fills the made-up history
  // used for the README screenshots (scripts/seed-demo.ts). Stripped from production builds.
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __rt: { adapter },
      __seedLarge: async (years?: number) => (await import("../../scripts/seed-large")).seedLarge(adapter, years),
      __seedDemo: async () => (await import("../../scripts/seed-demo")).seedDemo(adapter),
    });
  }

  return <AdapterContext.Provider value={adapter}>{children}</AdapterContext.Provider>;
}
