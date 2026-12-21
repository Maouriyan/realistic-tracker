import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { Row, TableName } from "../schema";
import type { BankMapping } from "@/imports/bankCsv";
import { rowKey } from "@/imports/rowKey";
import { addTransaction, deleteTransaction, reconcileAccount, type TxDraft } from "./money";
import { createImportRule } from "./setup";

const TABLES: TableName[] = [
  "transactions", "accounts", "accountLogs", "receivables", "receivablePayments", "importRules", "importMappings", "settings",
];

/** The log id of the balance put back after a `keepBalance` import, so its undo can find it. */
const adjustmentLogId = (batchId: string, accountId: string) => `ia:${batchId}:${accountId}`;

/** Puts each account back to the balance it had, logged as an import adjustment. */
async function putBalancesBack(tx: StorageAdapter, before: Map<string, number>, logId: (accountId: string) => string) {
  for (const [accountId, balance] of before) {
    const now = await tx.get("accounts", accountId);
    if (now && now.balance !== balance) await reconcileAccount(tx, accountId, balance, { action: "import adjustment", logId: logId(accountId) });
  }
}

const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();

/**
 * Applies a bank import in one transaction: each row through addTransaction (so balances move),
 * the rules the user chose to keep, and the column mapping saved under the bank's name.
 * A keyword that already has a bank rule (any case) is not added twice. Rows already stored for
 * the same account (same type and import hash) are re-checked here and skipped, whatever the
 * caller's view of the data was; the counts returned are what actually happened.
 * With `keepBalance` (the rows are already counted in the balance) the rows are added as usual and
 * then each account is put back to its balance from before, in the same transaction.
 */
export async function applyBankImport(
  a: StorageAdapter,
  input: {
    drafts: TxDraft[]; newRules: { match: string; targetId: string }[]; bankName: string; mapping: BankMapping;
    keepBalance?: boolean;
  },
): Promise<{ added: number; skipped: number; rules: number; batchId: string }> {
  const batchId = uuid();
  const bankName = input.bankName.trim();
  return a.transaction(TABLES, async (tx) => {
    const before = new Map<string, number>();
    if (input.keepBalance) {
      for (const id of new Set(input.drafts.flatMap((d) => [d.accountId, d.toAccountId]))) {
        const acct = id ? await tx.get("accounts", id) : undefined;
        if (acct) before.set(acct.id, acct.balance);
      }
    }
    const known = new Set<string>();
    for (const accountId of new Set(input.drafts.map((d) => d.accountId))) {
      if (!accountId) continue;
      for (const t of await tx.list("transactions", { eq: { accountId } })) {
        if (t.importHash) known.add(`${accountId}|${rowKey(t)}`);
      }
    }
    let added = 0;
    for (const draft of input.drafts) {
      const key = `${draft.accountId}|${rowKey(draft)}`;
      if (draft.importHash && known.has(key)) continue;
      known.add(key);
      await addTransaction(tx, { ...draft, importBatchId: batchId });
      added++;
    }
    await putBalancesBack(tx, before, (accountId) => adjustmentLogId(batchId, accountId));

    const knownRules = new Set(
      (await tx.list("importRules", { eq: { source: "bank" } })).map((r) => r.match.trim().toLowerCase()),
    );
    let rules = 0;
    for (const r of input.newRules) {
      const key = r.match.trim().toLowerCase();
      if (key === "" || knownRules.has(key)) continue;
      knownRules.add(key);
      await createImportRule(tx, { source: "bank", match: r.match, targetId: r.targetId });
      rules++;
    }

    const at = new Date().toISOString();
    const old: Row<"importMappings"> | undefined = (await tx.list("importMappings")).find((m) => same(m.bankName, bankName));
    await tx.put(
      "importMappings",
      old
        ? { ...old, mapping: input.mapping, updatedAt: at }
        : { id: uuid(), bankName, mapping: input.mapping, createdAt: at, updatedAt: at },
    );
    return { added, skipped: input.drafts.length - added, rules, batchId };
  });
}

/**
 * Undo of a bank import: removes every transaction of the batch in one transaction, each through
 * deleteTransaction, so balances move back. If the import kept the balance (an import adjustment
 * was logged), the balance stays as it is now instead. If any row can't be removed (one marked
 * to get back that already has payments), nothing changes. Rules and the saved mapping stay.
 */
export async function deleteImportBatch(a: StorageAdapter, importBatchId: string): Promise<{ removed: number }> {
  return a.transaction(TABLES, async (tx) => {
    const rows = (await tx.list("transactions")).filter((t) => t.importBatchId === importBatchId);
    const prefix = adjustmentLogId(importBatchId, "");
    const kept = new Map<string, number>();
    for (const l of await tx.list("accountLogs", { eq: { action: "import adjustment" } })) {
      const acct = l.id.startsWith(prefix) ? await tx.get("accounts", l.accountId) : undefined;
      if (acct) kept.set(acct.id, acct.balance);
    }
    for (const t of rows) await deleteTransaction(tx, t.id);
    await putBalancesBack(tx, kept, () => uuid());
    return { removed: rows.length };
  });
}

export type ImportBatch = { batchId: string; at: string; accounts: string[]; count: number };

/** Bank imports still present, newest first: when (the first row's createdAt), which accounts, how many rows. */
export async function listImportBatches(a: StorageAdapter): Promise<ImportBatch[]> {
  const [txs, accounts] = await Promise.all([a.list("transactions"), a.list("accounts")]);
  const names = new Map(accounts.map((x) => [x.id, x.name]));
  const batches = new Map<string, { at: string; accounts: Set<string>; count: number }>();
  for (const t of txs) {
    if (!t.importBatchId) continue;
    const b = batches.get(t.importBatchId) ?? { at: t.createdAt, accounts: new Set<string>(), count: 0 };
    if (t.createdAt < b.at) b.at = t.createdAt;
    if (t.accountId) b.accounts.add(names.get(t.accountId) ?? "");
    b.count++;
    batches.set(t.importBatchId, b);
  }
  return [...batches]
    .map(([batchId, b]) => ({ batchId, at: b.at, accounts: [...b.accounts].filter(Boolean).sort(), count: b.count }))
    .sort((x, y) => y.at.localeCompare(x.at) || x.batchId.localeCompare(y.batchId));
}
