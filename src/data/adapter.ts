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

export interface AdapterOptions {
  /** How long a transaction callback may run before it is abandoned and its writes discarded. */
  transactionTimeoutMs?: number;
}

/** Long enough for big imports and restores; it only exists to turn a hang into an error. */
export const DEFAULT_TRANSACTION_TIMEOUT_MS = 120_000;

/**
 * A transaction callback ran past the time limit. Its own writes were discarded. The usual cause
 * is awaiting a write made through the outer adapter: that write queues behind the transaction,
 * so it can only run (and is then saved on its own) once the transaction has been abandoned.
 */
export class TransactionTimeoutError extends Error {
  constructor(public timeoutMs: number) {
    super(
      `A transaction ran longer than ${timeoutMs} ms and was abandoned; its own writes were discarded. ` +
        "Use the transaction's adapter inside transaction() — a write made through the outer adapter " +
        "inside the callback waits for the transaction to finish, and is saved separately once it has been abandoned.",
    );
    this.name = "TransactionTimeoutError";
  }
}

/** Settles like `work`, or rejects with TransactionTimeoutError after `timeoutMs`. */
export function withTimeLimit<R>(work: Promise<R>, timeoutMs: number): Promise<R> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TransactionTimeoutError(timeoutMs)), timeoutMs);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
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
