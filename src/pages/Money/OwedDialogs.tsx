import { useState, type FormEvent, type ReactNode } from "react";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter, useFormatters, useNumberParser, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { lendMoney, recordPayment, updateReceivable } from "@/data/repo/money";
import { isValidDateStr, type DateStr } from "@/lib/dates";
import type { NumberParser } from "@/lib/parse";
import type { OwedEntry } from "@/domain/owed";

function FormDialog({
  title, description, submitLabel, error, onSubmit, onClose, children,
}: {
  title: string; description: string; submitLabel: string; error: string | null;
  onSubmit: (e: FormEvent) => void; onClose: () => void; children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">{children}</div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" className="h-10" onClick={onClose}>Cancel</Button>
            <Button type="submit" className="h-10">{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function AccountSelect({ id, value, onChange, emptyLabel }: { id: string; value: string; onChange: (v: string) => void; emptyLabel: string }) {
  const { data } = useRows("accounts");
  return (
    <NativeSelect id={id} className="h-10" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {data.filter((x) => !x.archived).sort((x, y) => x.sortOrder - y.sortOrder).map((x) => (
        <option key={x.id} value={x.id}>{x.name}</option>
      ))}
    </NativeSelect>
  );
}

/** Amounts here are always positive numbers; returns an error message or the value. */
const positive = (raw: string, num: NumberParser): number | string => {
  const n = num.parse(raw);
  if (n === undefined) return `Enter the amount as a number, like ${num.example}`;
  return n && n > 0 ? n : "Enter an amount above zero";
};

export function LendDialog({ today, onClose }: { today: DateStr; onClose: () => void }) {
  const a = useAdapter();
  const num = useNumberParser();
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState<string>(today);
  const [dueDate, setDueDate] = useState("");
  const [fromAccountId, setFromAccountId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = positive(amount, num);
    const problem =
      !who.trim() ? "Say who you lent it to"
      : typeof value === "string" ? value
      : !isValidDateStr(date) ? "Pick a valid date"
      : dueDate && !isValidDateStr(dueDate) ? "Pick a valid due date"
      : null;
    setError(problem);
    if (problem || typeof value === "string") return;
    const saved = await runWrite("the loan", async () => {
      await lendMoney(a, {
        who: who.trim(), amount: value, reason: reason.trim(), date, dueDate: dueDate || null,
        fromAccountId: fromAccountId || null,
      });
      return true;
    }, { success: "Added to Owed to me" });
    if (saved) onClose();
  };

  return (
    <FormDialog
      title="I lent money" description="Add money you lent so you don't forget it's coming back."
      submitLabel="Save" error={error} onSubmit={submit} onClose={onClose}
    >
      <Field id="lend-who" label="Who" className="col-span-2">
        <Input id="lend-who" className="h-10" value={who} onChange={(e) => setWho(e.target.value)} />
      </Field>
      <Field id="lend-amount" label="Amount">
        <Input id="lend-amount" className="h-10" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field id="lend-date" label="Date">
        <Input id="lend-date" type="date" className="h-10" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field id="lend-reason" label="Reason" className="col-span-2">
        <Input id="lend-reason" className="h-10" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Field id="lend-due" label="Due date (optional)">
        <Input id="lend-due" type="date" className="h-10" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </Field>
      <Field id="lend-account" label="Paid from">
        <AccountSelect id="lend-account" value={fromAccountId} onChange={setFromAccountId} emptyLabel="No account" />
      </Field>
    </FormDialog>
  );
}

export function PaymentDialog({ entry, today, onClose }: { entry: OwedEntry; today: DateStr; onClose: () => void }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const num = useNumberParser();
  const [amount, setAmount] = useState(() => num.toInput(entry.outstanding));
  const [date, setDate] = useState<string>(today);
  const [toAccountId, setToAccountId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const who = entry.receivable.who.trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = positive(amount, num);
    const problem = typeof value === "string" ? value : !isValidDateStr(date) ? "Pick a valid date" : null;
    setError(problem);
    if (problem || typeof value === "string") return;
    const saved = await runWrite("the payment", async () => {
      await recordPayment(a, entry.receivable.id, { date, amount: value, toAccountId: toAccountId || null, note: note.trim() });
      return true;
    }, { success: "Payment recorded" });
    if (saved) onClose();
  };

  return (
    <FormDialog
      title={`Record payment from ${who}`} description={`${fmt.money(entry.outstanding)} is still owed.`}
      submitLabel="Record payment" error={error} onSubmit={submit} onClose={onClose}
    >
      <Field id="pay-amount" label="Amount">
        <Input id="pay-amount" className="h-10" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field id="pay-date" label="Date">
        <Input id="pay-date" type="date" className="h-10" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field id="pay-account" label="Into account" className="col-span-2">
        <AccountSelect id="pay-account" value={toAccountId} onChange={setToAccountId} emptyLabel="No account" />
      </Field>
      <Field id="pay-note" label="Note" className="col-span-2">
        <Input id="pay-note" className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

export function EditReceivableDialog({ entry, onClose }: { entry: OwedEntry; onClose: () => void }) {
  const a = useAdapter();
  const num = useNumberParser();
  const r = entry.receivable;
  const [who, setWho] = useState(r.who);
  const [reason, setReason] = useState(r.reason);
  const [dueDate, setDueDate] = useState(r.dueDate ?? "");
  const [amount, setAmount] = useState(() => num.toInput(r.amount));
  const [error, setError] = useState<string | null>(null);
  const fmt = useFormatters();
  const { data: transactions } = useRows("transactions");
  const expense = r.transactionId ? transactions.find((t) => t.id === r.transactionId) : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = positive(amount, num);
    const problem =
      !who.trim() ? "Say who owes you"
      : typeof value === "string" ? value
      : expense && value > expense.amount ? "What you'll get back can't be more than the expense"
      : dueDate && !isValidDateStr(dueDate) ? "Pick a valid due date"
      : null;
    setError(problem);
    if (problem || typeof value === "string") return;
    const saved = await runWrite("the entry", async () => {
      await updateReceivable(a, r.id, { who, reason: reason.trim(), dueDate: dueDate || null, amount: value });
      return true;
    }, { success: "Entry updated" });
    if (saved) onClose();
  };

  return (
    <FormDialog
      title={`Edit ${r.who.trim()}`} description="Change who owes you, why, or when it's due."
      submitLabel="Save" error={error} onSubmit={submit} onClose={onClose}
    >
      <Field id="edit-who" label="Who" className="col-span-2">
        <Input id="edit-who" className="h-10" value={who} onChange={(e) => setWho(e.target.value)} />
      </Field>
      <Field id="edit-reason" label="Reason" className="col-span-2">
        <Input id="edit-reason" className="h-10" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Field id="edit-due" label="Due date (optional)">
        <Input id="edit-due" type="date" className="h-10" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </Field>
      <Field id="edit-amount" label={expense ? "Amount I'll get back" : "Amount"}>
        <Input id="edit-amount" className="h-10" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      {expense && (
        <p className="col-span-2 text-sm text-muted-foreground">
          Up to the expense's {fmt.money(expense.amount)}. For a split bill, enter the others' share.
        </p>
      )}
    </FormDialog>
  );
}
