import type { StorageAdapter } from "../adapter";
import { uuid } from "../ids";
import type { AccountKind, Row, TableName } from "../schema";
import {
  balanceDeltas, cleanMoney, flowDelta, minorDigits, outstanding, roundToMinor, type BalanceDelta, type Direction,
} from "@/domain/money";
import { assertUniqueLabel } from "./labels";

export type TxDraft = Omit<Row<"transactions">, "id" | "createdAt" | "updatedAt">;

/** A domain rule was broken; the message is written for the user. */
export class MoneyRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyRuleError";
  }
}

// "settings" is read for the currency, to round amounts to its minor units.
const TX_TABLES: TableName[] = ["transactions", "accounts", "accountLogs", "receivables", "receivablePayments", "settings"];
const ACCOUNT_TABLES: TableName[] = ["accounts", "accountLogs", "settings"];
const RECEIVABLE_TABLES = TX_TABLES;
const PAYMENTS_FIRST = "Remove the payments recorded against this first";
const MORE_THAN_EXPENSE = "What you'll get back can't be more than the expense";
const BELOW_GET_BACK = "The expense can't be less than what you'll get back — lower that amount first";

const now = () => new Date().toISOString();
const negate = (ds: BalanceDelta[]): BalanceDelta[] => ds.map((d) => ({ ...d, delta: -d.delta }));

/** Rounds a typed amount to the currency's minor units (JPY 0, USD 2, KWD 3; 2 before setup). */
async function toMinor(a: StorageAdapter, x: number): Promise<number> {
  return roundToMinor(x, minorDigits((await a.get("settings", "settings"))?.currency));
}

async function kindsOf(a: StorageAdapter): Promise<Map<string, AccountKind>> {
  return new Map((await a.list("accounts")).map((x) => [x.id, x.kind]));
}

/** One delta for money leaving/arriving at an account; the sign comes from flowDelta alone. */
async function flow(a: StorageAdapter, accountId: string | null, direction: Direction, amount: number): Promise<BalanceDelta[]> {
  if (!accountId) return [];
  const kind = (await kindsOf(a)).get(accountId);
  if (!kind) throw new MoneyRuleError("That account no longer exists");
  return [{ accountId, delta: flowDelta(kind, direction, amount) }];
}

/** Apply summed deltas, writing the account and one log row per account whose balance changed. */
async function applyDeltas(a: StorageAdapter, deltas: BalanceDelta[]): Promise<void> {
  const net = new Map<string, number>();
  for (const d of deltas) net.set(d.accountId, cleanMoney((net.get(d.accountId) ?? 0) + d.delta));
  for (const [accountId, delta] of net) {
    if (delta === 0) continue;
    const acct = await a.get("accounts", accountId);
    if (!acct) throw new MoneyRuleError("That account no longer exists");
    const at = now();
    const balance = cleanMoney(acct.balance + delta);
    await a.put("accounts", { ...acct, balance, updatedAt: at });
    await a.put("accountLogs", {
      id: uuid(), accountId, at, action: "transaction", balance, previousBalance: acct.balance,
      createdAt: at, updatedAt: at,
    });
  }
}

const paymentsOf = (a: StorageAdapter, receivableId: string) =>
  a.list("receivablePayments", { eq: { receivableId } });

async function linkedReceivable(a: StorageAdapter, transactionId: string) {
  return (await a.list("receivables", { eq: { transactionId } }))[0];
}

// ---- accounts ----

export async function createAccount(
  a: StorageAdapter,
  input: { name: string; kind: AccountKind; balance: number; sortOrder?: number },
): Promise<Row<"accounts">> {
  return a.transaction(ACCOUNT_TABLES, async (tx) => {
    await assertUniqueLabel(tx, "accounts", input.name);
    const at = now();
    const sortOrder = input.sortOrder ?? (await tx.list("accounts")).length;
    const row = {
      id: uuid(), name: input.name.trim(), kind: input.kind, balance: await toMinor(tx, input.balance),
      sortOrder, archived: false, createdAt: at, updatedAt: at,
    };
    await tx.put("accounts", row);
    await tx.put("accountLogs", {
      id: uuid(), accountId: row.id, at, action: "created", balance: row.balance, previousBalance: null,
      createdAt: at, updatedAt: at,
    });
    return row;
  });
}

/**
 * Sets the balance to what it really is, logged as `reconciled`. A bank import that was already
 * counted uses the same step with action `import adjustment` (and its own log id).
 */
export async function reconcileAccount(
  a: StorageAdapter,
  accountId: string,
  newBalance: number,
  opts: { action?: "reconciled" | "import adjustment"; logId?: string } = {},
): Promise<Row<"accounts">> {
  return a.transaction(ACCOUNT_TABLES, async (tx) => {
    const acct = await tx.get("accounts", accountId);
    if (!acct) throw new MoneyRuleError("That account no longer exists");
    const at = now();
    const next = { ...acct, balance: await toMinor(tx, newBalance), updatedAt: at };
    await tx.put("accounts", next);
    await tx.put("accountLogs", {
      id: opts.logId ?? uuid(), accountId, at, action: opts.action ?? "reconciled", balance: next.balance,
      previousBalance: acct.balance, createdAt: at, updatedAt: at,
    });
    return next;
  });
}

// ---- transactions ----

/** Whether a reimbursement receivable has payments, throwing the standard refusal if so. */
async function assertNoPayments(a: StorageAdapter, receivableId: string) {
  if ((await paymentsOf(a, receivableId)).length > 0) throw new MoneyRuleError(PAYMENTS_FIRST);
}

export async function addTransaction(a: StorageAdapter, draft: TxDraft): Promise<Row<"transactions">> {
  return a.transaction(TX_TABLES, async (tx) => {
    const at = now();
    // `reimbursable` is owned by markReimbursable, which creates the receivable it depends on.
    const row = { ...draft, amount: await toMinor(tx, draft.amount), reimbursable: false, id: uuid(), createdAt: at, updatedAt: at };
    await tx.put("transactions", row);
    await applyDeltas(tx, balanceDeltas(row, await kindsOf(tx)));
    return row;
  });
}

/** An expense and its "I'll get this back" entry, written all-or-nothing. `amount` is the part you'll get back (all of it when left out). */
export async function addReimbursableExpense(
  a: StorageAdapter,
  draft: TxDraft,
  input: { who: string; dueDate?: string | null; amount?: number },
): Promise<{ transaction: Row<"transactions">; receivable: Row<"receivables"> }> {
  return a.transaction(TX_TABLES, async (tx) => {
    const who = input.who.trim();
    if (!who) throw new MoneyRuleError("Say who will pay you back");
    const added = await addTransaction(tx, draft);
    const receivable = await markReimbursable(tx, added.id, { who, dueDate: input.dueDate, amount: input.amount });
    return { transaction: (await tx.get("transactions", added.id))!, receivable };
  });
}

/**
 * Edits a transaction, moving balances by the difference. For an expense being paid back,
 * `getBack` sets the part you'll get back; without it, a full reimbursement follows the new amount
 * and a partial one (a split bill) stays as it is, so the expense can't drop below it.
 */
export async function updateTransaction(
  a: StorageAdapter,
  id: string,
  input: TxDraft,
  getBack?: number,
): Promise<Row<"transactions">> {
  return a.transaction(TX_TABLES, async (tx) => {
    const draft = { ...input, amount: await toMinor(tx, input.amount) };
    const old = await tx.get("transactions", id);
    if (!old) throw new MoneyRuleError("That transaction no longer exists");
    const receivable = await linkedReceivable(tx, id);
    if (receivable) {
      if (draft.type !== "expense") {
        throw new MoneyRuleError("This expense is marked as being paid back — remove that first to change its type");
      }
      const payments = await paymentsOf(tx, receivable.id);
      const received = cleanMoney(payments.reduce((s, p) => s + p.amount, 0));
      const full = receivable.amount >= old.amount;
      const back = getBack !== undefined ? await toMinor(tx, getBack) : full ? draft.amount : receivable.amount;
      if (getBack === undefined && full && draft.amount < received) {
        throw new MoneyRuleError(
          "This expense has already been partly paid back — the amount can't go below what you received",
        );
      }
      if (!(back > 0)) throw new MoneyRuleError("Enter an amount above zero to get back");
      if (back > draft.amount) throw new MoneyRuleError(getBack !== undefined ? MORE_THAN_EXPENSE : BELOW_GET_BACK);
      if (back < received) throw new MoneyRuleError("What you'll get back can't be less than what you've already received");
      if (back !== receivable.amount) {
        const at = now();
        const next = { ...receivable, amount: back, updatedAt: at };
        next.settledAt = outstanding(next, payments) === 0 ? (receivable.settledAt ?? at) : null;
        await tx.put("receivables", next);
      }
    }
    const kinds = await kindsOf(tx);
    const row = { ...old, ...draft, reimbursable: receivable !== undefined, updatedAt: now() };
    await tx.put("transactions", row);
    await applyDeltas(tx, [...negate(balanceDeltas(old, kinds)), ...balanceDeltas(row, kinds)]);
    return row;
  });
}

/**
 * What an edit does to "I'll get this back": turn it on (for `amount`, all of it when left out),
 * turn it off, or, when it is already on, set how much you'll get back.
 */
export type ReimbursementChange =
  | { on: true; who: string; dueDate?: string | null; amount?: number }
  | { on: false }
  | { getBack: number };

/**
 * An edit plus, optionally, a change to "I'll get this back" — all-or-nothing, so a refusal
 * (say, payments already recorded) leaves the transaction exactly as it was.
 */
export async function editTransaction(
  a: StorageAdapter,
  id: string,
  input: TxDraft,
  reimbursement?: ReimbursementChange,
): Promise<Row<"transactions">> {
  return a.transaction(TX_TABLES, async (tx) => {
    if (reimbursement && "on" in reimbursement && !reimbursement.on) await unmarkReimbursable(tx, id);
    const getBack = reimbursement && "getBack" in reimbursement ? reimbursement.getBack : undefined;
    const row = await updateTransaction(tx, id, input, getBack);
    if (reimbursement && "on" in reimbursement && reimbursement.on) {
      const who = reimbursement.who.trim();
      if (!who) throw new MoneyRuleError("Say who will pay you back");
      await markReimbursable(tx, id, { who, dueDate: reimbursement.dueDate, amount: reimbursement.amount });
      return (await tx.get("transactions", id))!;
    }
    return row;
  });
}

export interface DeletedTransaction {
  transaction: Row<"transactions">;
  receivable: Row<"receivables"> | null;
}

export async function deleteTransaction(a: StorageAdapter, id: string): Promise<DeletedTransaction> {
  return a.transaction(TX_TABLES, async (tx) => {
    const old = await tx.get("transactions", id);
    if (!old) throw new MoneyRuleError("That transaction no longer exists");
    const receivable = (await linkedReceivable(tx, id)) ?? null;
    if (receivable) {
      await assertNoPayments(tx, receivable.id);
      await tx.delete("receivables", receivable.id);
    }
    await tx.delete("transactions", id);
    await applyDeltas(tx, negate(balanceDeltas(old, await kindsOf(tx))));
    return { transaction: old, receivable };
  });
}

/** Undo of deleteTransaction: same ids and fields, balances re-applied. */
export async function restoreTransaction(a: StorageAdapter, deleted: DeletedTransaction): Promise<Row<"transactions">> {
  return a.transaction(TX_TABLES, async (tx) => {
    await tx.put("transactions", deleted.transaction);
    if (deleted.receivable) await tx.put("receivables", deleted.receivable);
    await applyDeltas(tx, balanceDeltas(deleted.transaction, await kindsOf(tx)));
    return deleted.transaction;
  });
}

// ---- money owed to me ----

export async function lendMoney(
  a: StorageAdapter,
  input: { who: string; amount: number; reason: string; date: string; dueDate?: string | null; fromAccountId?: string | null },
): Promise<Row<"receivables">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const at = now();
    const row: Row<"receivables"> = {
      id: uuid(), who: input.who, kind: "lent", reason: input.reason, amount: await toMinor(tx, input.amount), date: input.date,
      dueDate: input.dueDate ?? null, fromAccountId: input.fromAccountId ?? null, transactionId: null,
      settledAt: null, archived: false, createdAt: at, updatedAt: at,
    };
    await tx.put("receivables", row);
    await applyDeltas(tx, await flow(tx, row.fromAccountId, "out", row.amount));
    return row;
  });
}

/** Edit who/reason/due date/amount. The amount can't drop below what was received, and a
 * reimbursement can't be for more than its expense. */
export async function updateReceivable(
  a: StorageAdapter,
  id: string,
  patch: { who?: string; reason?: string; dueDate?: string | null; amount?: number },
): Promise<Row<"receivables">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const r = await tx.get("receivables", id);
    if (!r) throw new MoneyRuleError("That entry no longer exists");
    const who = patch.who === undefined ? r.who : patch.who.trim();
    if (!who) throw new MoneyRuleError("Say who owes you");
    const amount = patch.amount === undefined ? r.amount : await toMinor(tx, patch.amount);
    if (!(amount > 0)) throw new MoneyRuleError("Enter an amount above zero");
    if (amount !== r.amount && r.transactionId) {
      const expense = await tx.get("transactions", r.transactionId);
      if (expense && amount > expense.amount) throw new MoneyRuleError(MORE_THAN_EXPENSE);
    }
    const payments = await paymentsOf(tx, id);
    const received = cleanMoney(payments.reduce((s, p) => s + p.amount, 0));
    if (amount < received) {
      throw new MoneyRuleError("The amount can't go below what has already been received");
    }
    const at = now();
    const next: Row<"receivables"> = {
      ...r, who, amount,
      reason: patch.reason ?? r.reason,
      dueDate: patch.dueDate === undefined ? r.dueDate : patch.dueDate,
      updatedAt: at,
    };
    next.settledAt = outstanding(next, payments) === 0 ? (r.settledAt ?? at) : null;
    await tx.put("receivables", next);
    if (amount !== r.amount) {
      await applyDeltas(tx, [
        ...negate(await flow(tx, r.fromAccountId, "out", r.amount)),
        ...(await flow(tx, r.fromAccountId, "out", amount)),
      ]);
    }
    return next;
  });
}

/** Marks an expense as being paid back, for `amount` (all of it when left out; a split bill is a share). */
export async function markReimbursable(
  a: StorageAdapter,
  transactionId: string,
  input: { who: string; dueDate?: string | null; amount?: number },
): Promise<Row<"receivables">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const t = await tx.get("transactions", transactionId);
    if (!t) throw new MoneyRuleError("That transaction no longer exists");
    if (t.type !== "expense") throw new MoneyRuleError("Only an expense can be marked as paid back later");
    if (t.reimbursable || (await linkedReceivable(tx, transactionId))) {
      throw new MoneyRuleError("This expense is already marked as being paid back");
    }
    const amount = input.amount === undefined ? t.amount : await toMinor(tx, input.amount);
    if (!(amount > 0)) throw new MoneyRuleError("Enter an amount above zero to get back");
    if (amount > t.amount) throw new MoneyRuleError(MORE_THAN_EXPENSE);
    const at = now();
    const row: Row<"receivables"> = {
      id: uuid(), who: input.who, kind: "reimbursement", reason: t.note ?? "", amount, date: t.date,
      dueDate: input.dueDate ?? null, fromAccountId: null, transactionId, settledAt: null, archived: false,
      createdAt: at, updatedAt: at,
    };
    await tx.put("receivables", row);
    await tx.put("transactions", { ...t, reimbursable: true, updatedAt: at });
    return row;
  });
}

export async function unmarkReimbursable(a: StorageAdapter, transactionId: string): Promise<void> {
  await a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const t = await tx.get("transactions", transactionId);
    if (!t) throw new MoneyRuleError("That transaction no longer exists");
    const receivable = await linkedReceivable(tx, transactionId);
    if (receivable) {
      await assertNoPayments(tx, receivable.id);
      await tx.delete("receivables", receivable.id);
    }
    await tx.put("transactions", { ...t, reimbursable: false, updatedAt: now() });
  });
}

export async function recordPayment(
  a: StorageAdapter,
  receivableId: string,
  input: { date: string; amount: number; toAccountId?: string | null; note: string },
): Promise<Row<"receivablePayments">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const r = await tx.get("receivables", receivableId);
    if (!r) throw new MoneyRuleError("That entry no longer exists");
    const amount = await toMinor(tx, input.amount);
    if (!(amount > 0)) throw new MoneyRuleError("Enter an amount above zero");
    const payments = await paymentsOf(tx, receivableId);
    const left = outstanding(r, payments);
    if (amount > left) throw new MoneyRuleError("That's more than is still owed");
    const at = now();
    const row: Row<"receivablePayments"> = {
      id: uuid(), receivableId, date: input.date, amount, toAccountId: input.toAccountId ?? null,
      note: input.note, createdAt: at, updatedAt: at,
    };
    await tx.put("receivablePayments", row);
    if (cleanMoney(left - amount) === 0) await tx.put("receivables", { ...r, settledAt: at, updatedAt: at });
    await applyDeltas(tx, await flow(tx, row.toAccountId, "in", row.amount));
    return row;
  });
}

export async function deletePayment(a: StorageAdapter, paymentId: string): Promise<Row<"receivablePayments">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const p = await tx.get("receivablePayments", paymentId);
    if (!p) throw new MoneyRuleError("That payment no longer exists");
    await tx.delete("receivablePayments", paymentId);
    const r = await tx.get("receivables", p.receivableId);
    if (r?.settledAt) {
      const rest = await paymentsOf(tx, r.id);
      if (outstanding(r, rest) > 0) await tx.put("receivables", { ...r, settledAt: null, updatedAt: now() });
    }
    await applyDeltas(tx, negate(await flow(tx, p.toAccountId, "in", p.amount)));
    return p;
  });
}

export async function deleteReceivable(
  a: StorageAdapter,
  id: string,
): Promise<{ receivable: Row<"receivables">; payments: Row<"receivablePayments">[] }> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const r = await tx.get("receivables", id);
    if (!r) throw new MoneyRuleError("That entry no longer exists");
    const payments = await paymentsOf(tx, id);
    const deltas = negate(await flow(tx, r.fromAccountId, "out", r.amount));
    for (const p of payments) deltas.push(...negate(await flow(tx, p.toAccountId, "in", p.amount)));
    await tx.deleteMany("receivablePayments", payments.map((p) => p.id));
    await tx.delete("receivables", id);
    if (r.transactionId) {
      const t = await tx.get("transactions", r.transactionId);
      if (t) await tx.put("transactions", { ...t, reimbursable: false, updatedAt: now() });
    }
    await applyDeltas(tx, deltas);
    return { receivable: r, payments };
  });
}

/** Undo of deletePayment: same id, account effect re-applied, settledAt re-set if now fully paid. */
export async function restorePayment(a: StorageAdapter, payment: Row<"receivablePayments">): Promise<Row<"receivablePayments">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const r = await tx.get("receivables", payment.receivableId);
    if (!r) throw new MoneyRuleError("That entry no longer exists");
    await tx.put("receivablePayments", payment);
    const at = now();
    if (!r.settledAt && outstanding(r, await paymentsOf(tx, r.id)) === 0) {
      await tx.put("receivables", { ...r, settledAt: at, updatedAt: at });
    }
    await applyDeltas(tx, await flow(tx, payment.toAccountId, "in", payment.amount));
    return payment;
  });
}

/** Undo of deleteReceivable: same ids, account effects and the expense's reimbursable flag restored. */
export async function restoreReceivable(
  a: StorageAdapter,
  deleted: { receivable: Row<"receivables">; payments: Row<"receivablePayments">[] },
): Promise<Row<"receivables">> {
  return a.transaction(RECEIVABLE_TABLES, async (tx) => {
    const { receivable: r, payments } = deleted;
    await tx.put("receivables", r);
    await tx.putMany("receivablePayments", payments);
    if (r.transactionId) {
      const t = await tx.get("transactions", r.transactionId);
      if (t) await tx.put("transactions", { ...t, reimbursable: true, updatedAt: now() });
    }
    const deltas = await flow(tx, r.fromAccountId, "out", r.amount);
    for (const p of payments) deltas.push(...(await flow(tx, p.toAccountId, "in", p.amount)));
    await applyDeltas(tx, deltas);
    return r;
  });
}
