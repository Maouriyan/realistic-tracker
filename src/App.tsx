import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, type RouterHistory } from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";
import { StorageGate } from "@/components/layout/StorageGate";
import { DataProvider } from "@/data/DataProvider";
import { createDexieAdapter } from "@/data/dexieAdapter";
import type { StorageAdapter } from "@/data/adapter";
import { createAppRouter } from "@/router";

export function App({ adapter, history }: { adapter?: StorageAdapter; history?: RouterHistory }) {
  const [queryClient] = useState(() => new QueryClient());
  const [router] = useState(() => createAppRouter(history));
  const [storage] = useState(() => adapter ?? createDexieAdapter());
  return (
    <QueryClientProvider client={queryClient}>
      <DataProvider adapter={storage}>
        <StorageGate>
          <RouterProvider router={router} />
        </StorageGate>
      </DataProvider>
      <Toaster />
    </QueryClientProvider>
  );
}
