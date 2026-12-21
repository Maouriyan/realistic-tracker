import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { Row, TableName } from "../schema";
import type { BankMapping } from "@/imports/bankCsv";
import { rowKey } from "@/imports/rowKey";
import { addTransaction, type TxDraft } from "./money";
import { createImportRule } from "./setup";

const TABLES: TableName[] = [
  "transactions", "accounts", "accountLogs", "receivables", "receivablePayments", "importRules", "importMappings",
];

const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();

/**
 * Applies a bank import in one transaction: each row through addTransaction (so balances move),
 * the rules the user chose to keep, and the column mapping saved under the bank's name.
 * A keyword that already has a bank rule (any case) is not added twice. Rows already stored for
 * the same account (same type and import hash) are re-checked here and skipped, whatever the
 * caller's view of the data was; the counts returned are what actually happened.
 */
export async function applyBankImport(
  a: StorageAdapter,
  input: { drafts: TxDraft[]; newRules: { match: string; targetId: string }[]; bankName: string; mapping: BankMapping },
): Promise<{ added: number; skipped: number; rules: number; batchId: string }> {
  const batchId = uuid();
  const bankName = input.bankName.trim();
  return a.transaction(TABLES, async (tx) => {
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
