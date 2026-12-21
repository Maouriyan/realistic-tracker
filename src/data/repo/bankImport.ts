import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { Row, TableName } from "../schema";
import type { BankMapping } from "@/imports/bankCsv";
import { addTransaction, type TxDraft } from "./money";
import { createImportRule } from "./setup";

const TABLES: TableName[] = [
  "transactions", "accounts", "accountLogs", "receivables", "receivablePayments", "importRules", "importMappings",
];

const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();

/**
 * Applies a bank import in one transaction: each row through addTransaction (so balances move),
 * the rules the user chose to keep, and the column mapping saved under the bank's name.
 * A keyword that already has a bank rule (any case) is not added twice.
 */
export async function applyBankImport(
  a: StorageAdapter,
  input: { drafts: TxDraft[]; newRules: { match: string; targetId: string }[]; bankName: string; mapping: BankMapping },
): Promise<{ added: number; rules: number; batchId: string }> {
  const batchId = uuid();
  const bankName = input.bankName.trim();
  return a.transaction(TABLES, async (tx) => {
    for (const draft of input.drafts) await addTransaction(tx, { ...draft, importBatchId: batchId });

    const known = new Set(
      (await tx.list("importRules", { eq: { source: "bank" } })).map((r) => r.match.trim().toLowerCase()),
    );
    let rules = 0;
    for (const r of input.newRules) {
      const key = r.match.trim().toLowerCase();
      if (key === "" || known.has(key)) continue;
      known.add(key);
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
    return { added: input.drafts.length, rules, batchId };
  });
}
