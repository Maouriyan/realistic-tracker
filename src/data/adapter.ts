import type { z } from "zod";
import { schemas, TABLES, emptySnapshot, type Row, type Snapshot, type TableName } from "./schema";

export type Filter<T extends TableName> = {
  eq?: Partial<Row<T>>;
  range?: { field: keyof Row<T> & string; from: string; to: string }; // inclusive, string compare
};

export interface StorageAdapter {
  /** Throws StorageUnavailableError when the browser refuses storage. */
  open(): Promise<void>;
  list<T extends TableName>(table: T, filter?: Filter<T>): Promise<Row<T>[]>;
  get<T extends TableName>(table: T, id: string): Promise<Row<T> | undefined>;
  put<T extends TableName>(table: T, row: Row<T>): Promise<void>;
  putMany<T extends TableName>(table: T, rows: Row<T>[]): Promise<void>;
  delete(table: TableName, id: string): Promise<void>;
  deleteMany(table: TableName, ids: string[]): Promise<void>;
  snapshot(): Promise<Snapshot>;
  replaceAll(snapshot: Snapshot): Promise<void>;
  transaction<R>(tables: TableName[], fn: (tx: StorageAdapter) => Promise<R>): Promise<R>;
  /** Fires once per committed top-level write/transaction with the de-duplicated changed tables. */
  subscribe(listener: (changed: TableName[]) => void): () => void;
  /** Resolves false when unsupported or refused; never throws. */
  requestPersistence(): Promise<boolean>;
}

export class StorageUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StorageUnavailableError";
  }
}

export class ValidationError extends Error {
  constructor(
    public table: TableName,
    public issues: string[],
  ) {
    super(`Invalid ${table} row: ${issues.join("; ")}`);
    this.name = "ValidationError";
  }
}

/** Parse a row against its table schema; returns the parsed value (defaults applied). */
export function validateRow<T extends TableName>(table: T, row: unknown): Row<T> {
  const result = (schemas[table] as z.ZodType<Row<T>>).safeParse(row);
  if (!result.success) {
    throw new ValidationError(
      table,
      result.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)),
    );
  }
  return result.data;
}

/** Validate every row of every table up front, so a bad snapshot changes nothing. */
export function validateSnapshot(snapshot: Snapshot): Snapshot {
  const out = emptySnapshot() as Record<TableName, unknown[]>;
  for (const t of TABLES) out[t] = (snapshot[t] ?? []).map((r) => validateRow(t, r));
  return out as unknown as Snapshot;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Apply a filter in memory and order deterministically: by id, or — when a range is
 * given — by the range field, then id.
 */
export function applyFilter<T extends TableName>(rows: Row<T>[], filter?: Filter<T>): Row<T>[] {
  let out = rows as Array<Row<T> & Record<string, unknown>>;
  if (filter?.eq) {
    const entries = Object.entries(filter.eq);
    out = out.filter((r) => entries.every(([k, v]) => r[k] === v));
  }
  const range = filter?.range;
  if (range) {
    const { field, from, to } = range;
    out = out.filter((r) => {
      const v = r[field];
      return typeof v === "string" && v >= from && v <= to;
    });
    return [...out].sort((a, b) => {
      const av = a[field] as string;
      const bv = b[field] as string;
      return av < bv ? -1 : av > bv ? 1 : byId(a, b);
    });
  }
  return [...out].sort(byId);
}
