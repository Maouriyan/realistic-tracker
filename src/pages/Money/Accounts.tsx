import { useState, type FormEvent } from "react";
import { Archive } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter, useFormatters, useNumberParser, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { reconcileAccount } from "@/data/repo/money";
import { archiveItem, createItem, unarchiveItem } from "@/data/repo/setup";
import { ACCOUNT_KINDS, type AccountKind, type Row } from "@/data/schema";
import { totalsByKind } from "@/domain/money";

const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  bank: "Bank", cash: "Cash", savings: "Savings", credit_card: "Credit card",
};

export function Accounts() {
  const a = useAdapter();
  const fmt = useFormatters();
  const { data: all } = useRows("accounts");
  const [adding, setAdding] = useState(false);
  const [reconciling, setReconciling] = useState<Row<"accounts"> | null>(null);

  const accounts = all.filter((x) => !x.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const totals = totalsByKind(accounts);

  const archive = (acct: Row<"accounts">) =>
    void runWrite("the account", () => archiveItem(a, "accounts", acct.id), {
      success: `${acct.name} archived`,
      undo: () => unarchiveItem(a, "accounts", acct.id),
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Your accounts and cards. Transactions you log here update their balances automatically.
      </p>
      {accounts.length === 0 && !adding && (
        <EmptyState>Add your first account — a bank, a wallet or a card — to see your balances here.</EmptyState>
      )}
      {ACCOUNT_KINDS.map((kind) => {
        const ofKind = accounts.filter((x) => x.kind === kind);
        if (ofKind.length === 0) return null;
        return (
          <div key={kind} className="space-y-1">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-medium">{ACCOUNT_KIND_LABEL[kind]}</h3>
              <span className="text-sm text-muted-foreground">
                {ACCOUNT_KIND_LABEL[kind]} total: {fmt.money(totals[kind])}
              </span>
            </div>
            <ul className="divide-y rounded-md border">
              {ofKind.map((acct) => (
                <li key={acct.id} className="flex items-center gap-2 px-3 py-1">
                  <span className="min-w-0 flex-1 truncate">{acct.name}</span>
                  <span className="tabular-nums">{fmt.money(acct.balance)}</span>
                  <Button
                    variant="outline" size="sm" className="h-10" aria-label={`Reconcile ${acct.name}`}
                    onClick={() => setReconciling(acct)}
                  >
                    Reconcile
                  </Button>
                  <Button
                    variant="ghost" size="icon" className="h-10 w-10" aria-label={`Archive ${acct.name}`}
                    onClick={() => archive(acct)}
                  >
                    <Archive />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {adding ? (
        <AddAccountForm onDone={() => setAdding(false)} />
      ) : (
        <Button variant="outline" className="h-10" onClick={() => setAdding(true)}>Add account</Button>
      )}
      {reconciling && <ReconcileDialog account={reconciling} onClose={() => setReconciling(null)} />}
    </div>
  );
}

function AddAccountForm({ onDone }: { onDone: () => void }) {
  const a = useAdapter();
  const num = useNumberParser();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AccountKind>("bank");
  const [balance, setBalance] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = balance.trim() === "" ? 0 : num.parse(balance);
    const problem =
      !name.trim() ? "Give the account a name" : value == null ? `Enter the balance as a number, like ${num.example}` : null;
    setError(problem);
    if (problem || value == null) return;
    const saved = await runWrite("the account", async () => {
      await createItem(a, "accounts", { name, kind, balance: value });
      return true;
    });
    if (saved) onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border p-3" aria-label="Add account">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="acct-name">Account name</Label>
          <Input id="acct-name" className="h-10" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="acct-kind">Kind</Label>
          <NativeSelect id="acct-kind" className="h-10" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
            {ACCOUNT_KINDS.map((k) => <option key={k} value={k}>{ACCOUNT_KIND_LABEL[k]}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="acct-balance">Balance now</Label>
          <Input id="acct-balance" className="h-10" inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} />
        </div>
      </div>
      {kind === "credit_card" && (
        <p className="text-sm text-muted-foreground">For a card, enter what you owe on it right now.</p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="h-10">Add</Button>
        <Button type="button" variant="ghost" className="h-10" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

function ReconcileDialog({ account, onClose }: { account: Row<"accounts">; onClose: () => void }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const num = useNumberParser();
  const [value, setValue] = useState(() => num.toInput(account.balance));
  const [error, setError] = useState<string | null>(null);
  const next = num.parse(value);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next == null) return setError(`Enter the balance as a number, like ${num.example}`);
    setError(null);
    const saved = await runWrite("the balance", async () => {
      await reconcileAccount(a, account.id, next);
      return true;
    }, { success: "Balance updated" });
    if (saved) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Reconcile {account.name}</DialogTitle>
            <DialogDescription>Set the balance to what your bank or wallet really shows.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="reconcile-balance">New balance</Label>
            <Input id="reconcile-balance" className="h-10" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <p className="text-sm">
            {next == null ? "—" : `${fmt.money(account.balance)} → ${fmt.money(next)}`}
          </p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" className="h-10" onClick={onClose}>Cancel</Button>
            <Button type="submit" className="h-10">Save balance</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
