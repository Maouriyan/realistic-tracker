/**
 * The parts of a Claude artifact's `db` capability (runtime contract 0.2.x) that the Claude
 * storage adapter uses. The platform's own type definitions are the authority; these mirror them.
 */
export interface DbError {
  code: string;
  message: string;
}

export interface DbSnapshotMetadata {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export interface DbDocSnapshot {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: DbSnapshotMetadata;
}

export interface DbQuerySnapshot {
  docs: DbDocSnapshot[];
  size: number;
  empty: boolean;
  metadata: DbSnapshotMetadata;
}

export interface DbQuery {
  where(field: string, op: string, value: unknown): DbQuery;
  orderBy(field: string, dir?: "asc" | "desc"): DbQuery;
  limit(n: number): DbQuery;
  get(): Promise<DbQuerySnapshot>;
}

export interface DbDocRef {
  id: string;
  path: string;
  get(): Promise<DbDocSnapshot>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
}

export interface DbCollection extends DbQuery {
  path: string;
  doc(id: string): DbDocRef;
}

export interface ClaudeDb {
  doc(path: string): DbDocRef;
  collection(path: string): DbCollection;
}

/** The error code of a rejected db call. Unknown codes count as "unavailable", as the contract says. */
export function dbErrorCode(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return null;
  const known = [
    "invalid_argument", "resource_exhausted", "quota_exceeded", "unavailable", "revoked",
    "not_granted", "capability_disabled", "capability_removed", "transform_error",
  ];
  return known.includes(code) ? code : "unavailable";
}
