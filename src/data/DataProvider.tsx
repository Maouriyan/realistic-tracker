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

  // Dev-only: lets e2e tests seed data through page.evaluate. Stripped from production builds.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (import.meta.env.DEV) (window as any).__rt = { adapter };

  return <AdapterContext.Provider value={adapter}>{children}</AdapterContext.Provider>;
}
