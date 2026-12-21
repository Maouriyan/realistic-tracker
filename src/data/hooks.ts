import { createContext, useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Filter, StorageAdapter } from "./adapter";
import type { Row, TableName } from "./schema";
import { makeFormatters, type Formatters } from "@/lib/format";
import { makeNumberParser, type NumberParser } from "@/lib/parse";

export const AdapterContext = createContext<StorageAdapter | null>(null);

/** Query meta listing the tables a query reads; writes invalidate by matching it. */
export type TablesMeta = { tables: TableName[] };

export function useAdapter(): StorageAdapter {
  const adapter = useContext(AdapterContext);
  if (!adapter) throw new Error("useAdapter must be used inside <DataProvider>");
  return adapter;
}

const EMPTY: never[] = [];

/** Rows of one table. Re-fetches whenever that table changes. */
export function useRows<T extends TableName>(
  table: T,
  filter?: Filter<T>,
  deps: unknown[] = [],
): { data: Row<T>[]; isLoading: boolean } {
  const adapter = useAdapter();
  const meta: TablesMeta = { tables: [table] };
  const { data, isLoading } = useQuery({
    queryKey: ["rows", table, filter, ...deps],
    queryFn: () => adapter.list(table, filter),
    meta,
  });
  return { data: data ?? (EMPTY as Row<T>[]), isLoading };
}

/** A multi-table read. Re-fetches whenever any listed table changes. */
export function useDerived<R>(
  tables: TableName[],
  key: unknown[],
  fn: (a: StorageAdapter) => Promise<R>,
): { data: R | undefined; isLoading: boolean } {
  const adapter = useAdapter();
  const meta: TablesMeta = { tables };
  const { data, isLoading } = useQuery({
    queryKey: ["derived", ...tables, ...key],
    queryFn: () => fn(adapter),
    meta,
  });
  return { data, isLoading };
}

/** The settings row; undefined until onboarding has created it. */
export function useSettings(): Row<"settings"> | undefined {
  return useRows("settings").data.find((r) => r.id === "settings");
}

/**
 * Formatters for the current settings. Before settings exist (pre-onboarding) falls back to
 * the browser locale with USD, 24h clock and Monday week start.
 */
export function useFormatters(): Formatters {
  const settings = useSettings();
  const locale = settings?.locale;
  const currency = settings?.currency;
  const clock = settings?.clock;
  return useMemoFormatters(locale, currency, clock);
}

function useMemoFormatters(locale?: string, currency?: string, clock?: "12h" | "24h"): Formatters {
  return useMemo(
    () =>
      makeFormatters({
        locale: locale ?? defaultLocale(),
        currency: currency ?? "USD",
        clock: clock ?? "24h",
      }),
    [locale, currency, clock],
  );
}

/** Reads and writes typed numbers in the settings locale (the browser's before settings exist). */
export function useNumberParser(): NumberParser {
  const locale = useSettings()?.locale;
  return useMemo(() => makeNumberParser(locale ?? defaultLocale()), [locale]);
}

function defaultLocale(): string {
  const l = typeof navigator !== "undefined" ? navigator.language : "";
  try {
    return l && Intl.getCanonicalLocales(l).length === 1 ? l : "en-US";
  } catch {
    return "en-US";
  }
}
