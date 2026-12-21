import { useState, type FormEvent } from "react";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAdapter, useNumberParser, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { addReimbursableExpense, addTransaction, editTransaction, type ReimbursementChange, type TxDraft } from "@/data/repo/money";
import { TX_TYPES, type Row, type TxType } from "@/data/schema";
import { isValidDateStr, type DateStr } from "@/lib/dates";


const TYPE_NAMES: Record<TxType, string> = { expense: "Expense", income: "Income", transfer: "Transfer" };

/** Add a transaction (dated `date` unless changed), or edit `initial`. Calls `onDone` after a successful save. */
export function TxForm({
  date, initial, onDone, onCancel,
}: {
  date: DateStr;
  initial?: Row<"transactions">;
  onDone: () => void;
  onCancel: () => void;
}) {
  const a = useAdapter();
  const num = useNumberParser();
  const { data: allCategories } = useRows("moneyCategories");
  const { data: allAccounts } = useRows("accounts");
  const { data: receivables } = useRows("receivables");
  const linked = initial ? receivables.find((r) => r.transactionId === initial.id) : undefined;
  const [type, setType] = useState<TxType>(initial?.type ?? "expense");
  const [amount, setAmount] = useState(initial ? num.toInput(initial.amount) : "");
  const [categoryId, setCategoryId] = useState(initial?.moneyCategoryId ?? "");
  const [accountId, setAccountId] = useState(initial?.accountId ?? "");
  const [toAccountId, setToAccountId] = useState(initial?.toAccountId ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [dateValue, setDateValue] = useState(initial?.date ?? date);
  const [reimbursable, setReimbursable] = useState(initial?.reimbursable ?? false);
  const [who, setWho] = useState("");
  const [dueDate, setDueDate] = useState("");
  // Blank means all of it; a split bill's share is shown as it is.
  const [getBack, setGetBack] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const categories = allCategories
    .filter((c) => c.kind === type && (!c.archived || c.id === initial?.moneyCategoryId))
    .sort((x, y) => x.sortOrder - y.sortOrder);
  const accounts = allAccounts
    .filter((x) => !x.archived || x.id === initial?.accountId || x.id === initial?.toAccountId)
    .sort((x, y) => x.sortOrder - y.sortOrder);
  const isTransfer = type === "transfer";
  const canReimburse = type === "expense";
  // Turning it on needs a name; once on, who/when is edited from Owed to me.
  const turningOn = canReimburse && reimbursable && !initial?.reimbursable;
  const keepsOn = canReimburse && reimbursable && !!initial?.reimbursable;
  const getBackText = getBack ?? (linked && initial && linked.amount < initial.amount ? num.toInput(linked.amount) : "");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = num.parse(amount);
    const back = getBackText.trim() === "" ? value : num.parse(getBackText);
    const problem =
      value === undefined ? `Enter the amount as a number, like ${num.example}`
      : !value || value <= 0 ? "Enter an amount above zero"
      : (turningOn || keepsOn) && back === undefined ? `Enter what you'll get back as a number, like ${num.example}`
      : (turningOn || keepsOn) && !(back && back > 0) ? "Enter an amount above zero to get back"
      : (turningOn || keepsOn) && back! > value ? "What you'll get back can't be more than the expense"
      : isTransfer && (!accountId || !toAccountId) ? "Pick the account the money leaves and the one it goes to"
      : isTransfer && accountId === toAccountId ? "A transfer needs two different accounts"
      : !isValidDateStr(dateValue) ? "Pick a valid date"
      : dueDate && !isValidDateStr(dueDate) ? "Pick a valid due date"
      : turningOn && !who.trim() ? "Say who will pay you back"
      : null;
    setError(problem);
    if (problem || !value) return;
    const share = back ?? value;

    const draft: TxDraft = {
      date: dateValue, amount: value, type, reimbursable: false,
      moneyCategoryId: isTransfer ? null : categoryId || null,
      accountId: accountId || null, toAccountId: isTransfer ? toAccountId : null,
      note: note.trim(), importBatchId: initial?.importBatchId ?? null, importHash: initial?.importHash ?? null,
    };
    const saved = await runWrite("the transaction", async () => {
      if (initial) {
        const change: ReimbursementChange | undefined = turningOn
          ? { on: true, who, dueDate: dueDate || null, amount: share }
          : initial.reimbursable && !(canReimburse && reimbursable) ? { on: false }
          : keepsOn ? { getBack: share }
          : undefined;
        await editTransaction(a, initial.id, draft, change);
      } else if (canReimburse && reimbursable) await addReimbursableExpense(a, draft, { who, dueDate: dueDate || null, amount: share });
      else await addTransaction(a, draft);
      return true;
    });
    if (saved) onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border p-3" aria-label={initial ? "Edit transaction" : "Add transaction"}>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="tx-type">Type</Label>
          <NativeSelect
            id="tx-type" className="h-10" value={type}
            onChange={(e) => {
              setType(e.target.value as TxType);
              setCategoryId("");
            }}
          >
            {TX_TYPES.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="tx-amount">Amount</Label>
          <Input id="tx-amount" className="h-10" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        {!isTransfer && (
          <div className="space-y-1">
            <Label htmlFor="tx-category">Category</Label>
            <NativeSelect id="tx-category" className="h-10" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </NativeSelect>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="tx-account">{isTransfer ? "From account" : "Account"}</Label>
          <NativeSelect id="tx-account" className="h-10" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{isTransfer ? "Choose…" : "No account"}</option>
            {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </NativeSelect>
        </div>
        {isTransfer && (
          <div className="space-y-1">
            <Label htmlFor="tx-to-account">To account</Label>
            <NativeSelect id="tx-to-account" className="h-10" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
              <option value="">Choose…</option>
              {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </NativeSelect>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="tx-date">Date</Label>
          <Input id="tx-date" type="date" className="h-10" value={dateValue} onChange={(e) => setDateValue(e.target.value)} />
        </div>
        <div className="col-span-2 space-y-1">
          <Label htmlFor="tx-note">Note</Label>
          <Input id="tx-note" className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>

      {canReimburse && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Switch id="tx-reimbursable" checked={reimbursable} onCheckedChange={setReimbursable} />
            <Label htmlFor="tx-reimbursable">I'll get this back</Label>
          </div>
          {(turningOn || keepsOn) && (
            <div className="space-y-1">
              <Label htmlFor="tx-get-back">Amount I'll get back</Label>
              <Input
                id="tx-get-back" type="text" inputMode="decimal" className="h-10" placeholder="All of it"
                value={getBackText} onChange={(e) => setGetBack(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Leave it blank to get it all back. For a split bill, enter the others' share: only your part counts as spending.
              </p>
            </div>
          )}
          {turningOn && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="tx-who">Who pays you back?</Label>
                <Input id="tx-who" className="h-10" value={who} onChange={(e) => setWho(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tx-due">Due date (optional)</Label>
                <Input id="tx-due" type="date" className="h-10" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="h-10">{initial ? "Save" : "Add"}</Button>
        <Button type="button" variant="ghost" className="h-10" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
