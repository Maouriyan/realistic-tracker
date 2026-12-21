import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter, useFormatters, useNumberParser, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { applyBankImport, deleteImportBatch } from "@/data/repo/bankImport";
import { balanceDeltas, cleanMoney } from "@/domain/money";
import type { BankMapping, BankRow } from "@/imports/bankCsv";
import { rowKey } from "@/imports/rowKey";
import { CHUNK_ERROR_TEXT, isChunkLoadError, loadChunk } from "@/lib/chunks";

type Lib = typeof import("@/imports/bankCsv");
type Step = "pick" | "mapping" | "preview";

const DATE_FORMAT_HINTS: Record<BankMapping["dateFormat"], string> = {
  "YYYY-MM-DD": "2026-12-31",
  "DD/MM/YYYY": "31/12/2026",
  "MM/DD/YYYY": "12/31/2026",
  "DD-MM-YYYY": "31-12-2026",
  "DD MMM YYYY": "31 Dec 2026",
  "DD.MM.YYYY": "31.12.2026",
};

const PREVIEW_ROWS = 50;

const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();

/** Pick a statement CSV, tell the app which column is which, review the rows, then import them. */
export function BankImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const adapter = useAdapter();
  const fmt = useFormatters();
  const accounts = useRows("accounts").data;
  const moneyCategories = useRows("moneyCategories").data;
  const rulesQuery = useRows("importRules");
  const mappingsQuery = useRows("importMappings");
  const transactionsQuery = useRows("transactions");
  const [rules, mappings, transactions] = [rulesQuery.data, mappingsQuery.data, transactionsQuery.data];
  // Until these have loaded, "already imported" and "saved mapping" can't be told, so nothing proceeds.
  const loading = rulesQuery.isLoading || mappingsQuery.isLoading || transactionsQuery.isLoading;

  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<{ lib: Lib; text: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bankName, setBankName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [mapping, setMapping] = useState<BankMapping | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [saveRule, setSaveRule] = useState<Record<string, boolean>>({});
  const [ruleText, setRuleText] = useState<Record<string, string>>({});
  const [applying, setApplying] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [skipText, setSkipText] = useState<string | null>(null);
  const [skipError, setSkipError] = useState<string | null>(null);
  const [keepBalance, setKeepBalance] = useState(false);
  const num = useNumberParser();
  const latest = useRef(0);

  useEffect(() => {
    if (open) return;
    latest.current++;
    setStep("pick");
    setFile(null);
    setRead(null);
    setReading(false);
    setError(null);
    setBankName("");
    setAccountId("");
    setMapping(null);
    setPicks({});
    setSaveRule({});
    setRuleText({});
    setApplying(false);
    setShowAll(false);
    setSkipText(null);
    setSkipError(null);
    setKeepBalance(false);
  }, [open]);

  // Read the file and load the CSV code only now, so it isn't part of the app's first load.
  useEffect(() => {
    if (!file) return;
    const run = ++latest.current;
    setReading(true);
    setRead(null);
    setError(null);
    void (async () => {
      let next: { lib: Lib; text: string } | null = null;
      let message: string | null = null;
      try {
        const [lib, text] = await Promise.all([loadChunk(() => import("@/imports/bankCsv")), file.text()]);
        next = { lib, text };
      } catch (err) {
        console.error(err);
        message = isChunkLoadError(err) ? CHUNK_ERROR_TEXT : "Couldn't read that file.";
      }
      if (run !== latest.current) return;
      setRead(next);
      setError(message);
      setReading(false);
    })();
  }, [file]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [accounts],
  );
  const activeCategories = useMemo(
    () => moneyCategories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [moneyCategories],
  );
  const bankRules = useMemo(() => rules.filter((r) => r.source === "bank"), [rules]);

  const headers = useMemo(
    () => (read && mapping ? read.lib.readCsvHeaders(read.text, mapping.skipRows) : []),
    [read, mapping],
  );
  const result = useMemo(
    () => (read && mapping && step !== "pick" ? read.lib.parseBankCsv(read.text, mapping) : null),
    [read, mapping, step],
  );

  // The unmatched table is built without the manual picks, so a row stays put once you choose for it.
  const { groups, plan } = useMemo(() => {
    if (!read || !result) return { groups: [], plan: null };
    const opts = { categories: activeCategories };
    const base = read.lib.planBankImport(result.drafts, transactions, bankRules, accountId, { ...opts, manual: {} });
    const byKey = new Map<string, { type: BankRow["type"]; description: string; count: number; total: number }>();
    for (const t of base.toAdd) {
      if (t.moneyCategoryId || t.type === "transfer") continue;
      const key = read.lib.pickKey(t.type, t.note);
      const g = byKey.get(key) ?? { type: t.type, description: t.note, count: 0, total: 0 };
      g.count++;
      g.total += t.amount;
      byKey.set(key, g);
    }
    const manual: Record<string, string> = {};
    for (const key of byKey.keys()) if (picks[key]) manual[key] = picks[key];
    return { groups: [...byKey.entries()], plan: read.lib.planBankImport(result.drafts, transactions, bankRules, accountId, { ...opts, manual }) };
  }, [read, result, transactions, bankRules, accountId, activeCategories, picks]);

  const toMapping = () => {
    if (!read) return;
    const saved = mappings.find((m) => same(m.bankName, bankName));
    const start = saved ? read.lib.parseStoredMapping(saved.mapping) : null;
    const skip = start?.skipRows ?? 0;
    const hdrs = read.lib.readCsvHeaders(read.text, skip);
    const columns = read.lib.sampleColumns(read.text, skip);
    setMapping(start ? read.lib.fitMapping(start, hdrs, columns) : read.lib.guessMapping(hdrs, columns));
    setStep("mapping");
  };

  const patch = (change: Partial<BankMapping>) => {
    if (!read || !mapping) return;
    const next = { ...mapping, ...change };
    // A different number of preamble rows means different headers, so columns are re-guessed if they no longer fit.
    setMapping(
      change.skipRows !== undefined
        ? read.lib.fitMapping(next, read.lib.readCsvHeaders(read.text, next.skipRows), read.lib.sampleColumns(read.text, next.skipRows))
        : next,
    );
  };

  // Amounts like "1.234" read either way; when no amount settles it, say so by the decimal mark choice.
  const decimalUnclear = useMemo(
    () =>
      !!read && !!mapping &&
      read.lib.decimalMarkUnclear(read.lib.amountCells(mapping, read.lib.sampleColumns(read.text, mapping.skipRows))),
    [read, mapping],
  );
  const expenseTotal = (plan?.toAdd ?? []).filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  const incomeTotal = (plan?.toAdd ?? []).filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const categorised = (plan?.toAdd ?? []).filter((t) => t.moneyCategoryId).length;
  const willAdd = useMemo(() => new Map((plan?.toAdd ?? []).map((t) => [rowKey(t), t])), [plan]);
  const labelOfCategory = (id: string) => moneyCategories.find((c) => c.id === id)?.label ?? "Uncategorised";
  const labelOf = (id: string) => activeAccounts.find((a) => a.id === id)?.name ?? "";
  const target = activeAccounts.find((a) => a.id === accountId);
  const balanceAfter = target
    ? cleanMoney(
        (plan?.toAdd ?? [])
          .flatMap((t) => balanceDeltas(t, new Map([[target.id, target.kind]])))
          .reduce((sum, d) => sum + d.delta, target.balance),
      )
    : null;

  const newRules = groups
    .map(([key, g]) => ({ key, match: (ruleText[key] ?? g.description).trim() }))
    .filter(({ key, match }) => saveRule[key] && picks[key] && match !== "")
    .map(({ key, match }) => ({ match, targetId: picks[key] }));
  const canImport = !!plan && plan.toAdd.length > 0 && !applying && !loading;

  const apply = async () => {
    if (!plan || !mapping) return;
    setApplying(true);
    const done = await runWrite("your bank import", () =>
      applyBankImport(adapter, { drafts: plan.toAdd, newRules, bankName, mapping, keepBalance }),
    );
    setApplying(false);
    if (!done) return;
    const { added, skipped, rules: savedRules, batchId } = done;
    const noun = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const message =
      `Imported ${noun(added, "transaction", "transactions")}` +
      (skipped ? `, skipped ${skipped} already imported` : "") +
      (savedRules ? ` and saved ${noun(savedRules, "rule", "rules")}` : "");
    if (added > 0) {
      // Undo takes the transactions back out (balances too); kept rules and the mapping stay.
      toast.success(message, {
        action: {
          label: "Undo",
          onClick: () =>
            void runWrite("the import removal", () => deleteImportBatch(adapter, batchId), { success: "Import removed" }),
        },
      });
    } else {
      toast.success(message);
    }
    onOpenChange(false);
  };

  const columnSelect = (id: string, label: string, value: string | undefined, key: keyof BankMapping) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} className="h-10" value={value ?? ""} onChange={(e) => patch({ [key]: e.target.value })}>
        <option value="">Choose a column</option>
        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
      </NativeSelect>
    </div>
  );

  const description =
    step === "pick"
      ? "Choose a statement downloaded from your bank as a CSV file."
      : step === "mapping"
        ? "Tell us which column is which. This is remembered for next time."
        : "Check what will be added, then import.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import a bank statement</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {activeAccounts.length === 0 ? (
          <EmptyState>Add an account on the Money page first, then come back to import a statement.</EmptyState>
        ) : step === "pick" ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bank-file">Statement file</Label>
              <Input id="bank-file" type="file" accept=".csv,text/csv" className="h-10" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bank-name">Bank name</Label>
              <Input
                id="bank-name" className="h-10" list="bank-names" autoComplete="off" value={bankName}
                onChange={(e) => setBankName(e.target.value)}
              />
              <datalist id="bank-names">{mappings.map((m) => <option key={m.id} value={m.bankName} />)}</datalist>
              <p className="text-xs text-muted-foreground">Used to remember the column choices for this bank.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bank-account">Account</Label>
              <NativeSelect id="bank-account" className="h-10" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Choose an account</option>
                {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </NativeSelect>
            </div>
            <div aria-live="polite" className="text-sm">
              {reading && <p className="text-muted-foreground">Reading the file…</p>}
              {error && <p className="text-destructive">{error} Choose a .csv file to try again.</p>}
            </div>
          </div>
        ) : step === "mapping" ? (
          mapping && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="bank-skip">Rows to skip above the column names</Label>
                <Input
                  id="bank-skip" type="text" inputMode="numeric" className="h-10 w-28" value={skipText ?? num.toInput(mapping.skipRows)}
                  aria-invalid={skipError ? true : undefined} aria-describedby={skipError ? "bank-skip-error" : undefined}
                  onChange={(e) => {
                    setSkipText(e.target.value);
                    const n = num.parse(e.target.value);
                    if (n === null) return setSkipError(null); // still typing; the last good value stands
                    if (n === undefined || !Number.isInteger(n) || n < 0 || n > 1000) return setSkipError("Enter a whole number from 0 to 1000");
                    setSkipError(null);
                    patch({ skipRows: n });
                  }}
                  onBlur={() => !skipError && setSkipText(null)}
                />
                {skipError && <p id="bank-skip-error" role="alert" className="text-sm text-destructive">{skipError}</p>}
              </div>
              {headers.length === 0 ? (
                <EmptyState>No column names found. Change the rows to skip, or go back and choose another file.</EmptyState>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {columnSelect("bank-date", "Date column", mapping.dateColumn, "dateColumn")}
                    <div className="space-y-1.5">
                      <Label htmlFor="bank-date-format">Date format</Label>
                      <NativeSelect
                        id="bank-date-format" className="h-10" value={mapping.dateFormat}
                        onChange={(e) => patch({ dateFormat: e.target.value as BankMapping["dateFormat"] })}
                      >
                        {read!.lib.DATE_FORMATS.map((f) => <option key={f} value={f}>{f} (like {DATE_FORMAT_HINTS[f]})</option>)}
                      </NativeSelect>
                    </div>
                    {columnSelect("bank-desc", "Description column", mapping.descriptionColumn, "descriptionColumn")}
                    <div className="space-y-1.5">
                      <Label htmlFor="bank-mode">Amounts are</Label>
                      <NativeSelect
                        id="bank-mode" className="h-10" value={mapping.amountMode}
                        onChange={(e) => patch({ amountMode: e.target.value as BankMapping["amountMode"] })}
                      >
                        <option value="signed">In one column, with a minus sign</option>
                        <option value="debitCredit">In two columns, money out and money in</option>
                      </NativeSelect>
                    </div>
                    {mapping.amountMode === "signed" ? (
                      columnSelect("bank-amount", "Amount column", mapping.amountColumn, "amountColumn")
                    ) : (
                      <>
                        {columnSelect("bank-debit", "Money out column", mapping.debitColumn, "debitColumn")}
                        {columnSelect("bank-credit", "Money in column", mapping.creditColumn, "creditColumn")}
                      </>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="bank-decimal">Decimal mark in amounts</Label>
                      <NativeSelect
                        id="bank-decimal" className="h-10" value={mapping.decimalSeparator}
                        onChange={(e) => patch({ decimalSeparator: e.target.value as BankMapping["decimalSeparator"] })}
                      >
                        <option value=".">Point (1,234.56)</option>
                        <option value=",">Comma (1.234,56)</option>
                      </NativeSelect>
                      {decimalUnclear && (
                        <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                          Check the decimal mark — 1.234 could be 1234 or 1.234.
                        </p>
                      )}
                    </div>
                  </div>
                  {mapping.amountMode === "signed" && (
                    <label className="flex min-h-10 items-center gap-2 text-sm">
                      <Checkbox checked={mapping.negativeIsExpense} onCheckedChange={(c) => patch({ negativeIsExpense: c === true })} />
                      A minus sign means money going out
                    </label>
                  )}
                </>
              )}
              <div aria-live="polite" className="text-sm">
                {result && result.errors.length === 0 && result.drafts.length > 0 && (
                  <p className="text-muted-foreground">
                    Reads {result.drafts.length} {result.drafts.length === 1 ? "row" : "rows"} with these choices.
                  </p>
                )}
                {result && result.drafts.length === 0 && result.errors.length === 0 && headers.length > 0 && (
                  <EmptyState>No rows found below the column names. Check the rows to skip, or choose another file.</EmptyState>
                )}
                {result && result.errors.length > 0 && (
                  <p className="text-destructive">
                    {result.drafts.length} {result.drafts.length === 1 ? "row reads" : "rows read"} fine. Row {result.errors[0].row}:{" "}
                    {result.errors[0].message}
                    {result.errors.length > 1 && ` ${result.errors.length - 1} more can't be read.`}
                  </p>
                )}
              </div>
            </div>
          )
        ) : (
          plan &&
          result && (
            <div className="space-y-4" aria-live="polite">
              {plan.toAdd.length === 0 ? (
                <EmptyState>
                  {plan.duplicates > 0
                    ? "Everything in this file was already imported. Choose another file, or go back to check the columns."
                    : "No rows could be read. Go back and check the columns and date format."}
                </EmptyState>
              ) : (
                <div className="space-y-1 text-sm">
                  <p>
                    {plan.toAdd.length} {plan.toAdd.length === 1 ? "transaction" : "transactions"} will be added to {labelOf(accountId)}:{" "}
                    {fmt.money(expenseTotal)} out, {fmt.money(incomeTotal)} in.
                  </p>
                  <p className="text-muted-foreground">
                    {categorised} filed by your rules{groups.length > 0 ? `, ${plan.toAdd.length - categorised} to file below` : ""}.
                  </p>
                  {target && balanceAfter !== null && (
                    <p>
                      {keepBalance || balanceAfter === target.balance
                        ? `${target.name} balance will stay at ${fmt.money(target.balance)}.`
                        : `${target.name} balance will go from ${fmt.money(target.balance)} to ${fmt.money(balanceAfter)}.`}
                    </p>
                  )}
                  <label className="flex min-h-10 items-center gap-2">
                    <Checkbox checked={keepBalance} onCheckedChange={(c) => setKeepBalance(c === true)} />
                    <span>These are already counted in my balance (don&apos;t change it)</span>
                  </label>
                </div>
              )}
              {plan.duplicates > 0 && plan.toAdd.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  {plan.duplicates} already imported and will be skipped.
                </p>
              )}
              {result.errors.length > 0 && (
                <div className="space-y-1 text-sm">
                  <p className="text-destructive">
                    {result.errors.length} {result.errors.length === 1 ? "row" : "rows"} can't be read and will be skipped:
                  </p>
                  <ul className="list-disc pl-5 text-muted-foreground">
                    {result.errors.slice(0, 8).map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}
                  </ul>
                  {result.errors.length > 8 && <p className="text-muted-foreground">And {result.errors.length - 8} more.</p>}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-sm font-medium">Every row</h3>
                <table className="w-full text-sm">
                  <caption className="sr-only">Rows in the file and what happens to each</caption>
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-1 pr-2 font-medium">Date</th>
                      <th className="px-2 py-1 font-medium">Description</th>
                      <th className="px-2 py-1 text-right font-medium">Out</th>
                      <th className="px-2 py-1 text-right font-medium">In</th>
                      <th className="py-1 pl-2 font-medium">Category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAll ? result.drafts : result.drafts.slice(0, PREVIEW_ROWS)).map((r) => {
                      const key = rowKey(r);
                      const will = willAdd.get(key);
                      const category = will?.moneyCategoryId ? labelOfCategory(will.moneyCategoryId) : null;
                      return (
                        <tr key={`${key}`} className={`border-b last:border-0 ${will ? "" : "text-muted-foreground"}`}>
                          <td className="whitespace-nowrap py-1 pr-2">{fmt.date(r.date, "short")}</td>
                          <td className="px-2 py-1">{r.description || "(no description)"}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{r.type === "expense" ? fmt.money(r.amount) : ""}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{r.type === "income" ? fmt.money(r.amount) : ""}</td>
                          <td className="py-1 pl-2">{will ? (category ?? "Uncategorised") : "Already imported, skipped"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {result.drafts.length > PREVIEW_ROWS && (
                  <Button variant="outline" size="lg" onClick={() => setShowAll(!showAll)}>
                    {showAll ? `Show the first ${PREVIEW_ROWS}` : `Show all ${result.drafts.length} rows`}
                  </Button>
                )}
              </div>

              {groups.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium">No rule matched these. Pick a category, or leave them uncategorised.</h3>
                  <table className="w-full text-sm">
                    <caption className="sr-only">Transactions without a category</caption>
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1 pr-2 font-medium">Description</th>
                        <th className="px-2 py-1 font-medium">Category</th>
                        <th className="py-1 pl-2 font-medium">Keep as rule</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map(([key, g]) => (
                        <tr key={key} className="border-b align-top last:border-0">
                          <th scope="row" className="py-1 pr-2 text-left font-normal">
                            {g.description || "(no description)"}
                            <span className="block text-xs text-muted-foreground">
                              {g.count} {g.count === 1 ? "row" : "rows"}, {fmt.money(g.total)} {g.type === "expense" ? "out" : "in"}
                            </span>
                          </th>
                          <td className="px-2 py-1">
                            <NativeSelect
                              aria-label={`Category for ${g.description || "(no description)"} (${g.type})`} className="h-10 w-auto"
                              value={picks[key] ?? ""} onChange={(e) => setPicks({ ...picks, [key]: e.target.value })}
                            >
                              <option value="">Uncategorised</option>
                              {activeCategories.filter((c) => c.kind === g.type).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                            </NativeSelect>
                          </td>
                          <td className="space-y-1 py-1 pl-2">
                            <label className="flex min-h-10 items-center gap-2">
                              <Checkbox
                                aria-label={`Save “${g.description}” as a rule`} disabled={!picks[key] || g.description === ""}
                                checked={!!saveRule[key] && !!picks[key]}
                                onCheckedChange={(c) => setSaveRule({ ...saveRule, [key]: c === true })}
                              />
                              <span aria-hidden="true">Save as rule</span>
                            </label>
                            {saveRule[key] && picks[key] && (
                              <Input
                                aria-label={`Rule text for ${g.description}`} className="h-10" value={ruleText[key] ?? g.description}
                                onChange={(e) => setRuleText({ ...ruleText, [key]: e.target.value })}
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {groups.some(([key]) => saveRule[key] && picks[key]) && (
                    <p className="text-xs text-muted-foreground">
                      A rule files any future row whose description contains its text. Shorten it to the shop's name to catch more.
                    </p>
                  )}
                </div>
              )}
            </div>
          )
        )}

        <DialogFooter>
          <Button variant="ghost" size="lg" onClick={() => onOpenChange(false)}>Cancel</Button>
          {step !== "pick" && (
            <Button variant="outline" size="lg" onClick={() => setStep(step === "preview" ? "mapping" : "pick")}>Back</Button>
          )}
          {step === "pick" && (
            <Button size="lg" disabled={!read || reading || loading || bankName.trim() === "" || accountId === "" || activeAccounts.length === 0} onClick={toMapping}>
              Next
            </Button>
          )}
          {step === "mapping" && (
            <Button size="lg" disabled={!result || result.drafts.length === 0 || loading} onClick={() => setStep("preview")}>Preview</Button>
          )}
          {step === "preview" && <Button size="lg" disabled={!canImport} onClick={() => void apply()}>Import</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
