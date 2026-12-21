# Realistic Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Realistic Tracker, a local-first life tracker (hours, habits, mood, numbers, money, tasks, journal, reports). It runs entirely in the browser, ships as a hosted static PWA plus a single downloadable HTML file, and backs up to a human-editable `.xlsx`.

**Architecture:** A plain Vite + React single-page app with hash routing. All data goes through one `StorageAdapter` interface (an IndexedDB adapter via Dexie, plus an in-memory adapter for tests). A thin repository layer adds domain rules (balances, archiving, natural keys) and change notifications, and the UI reads through TanStack Query hooks that the adapter's change events invalidate. Pure domain modules (money, habits, sleep, hours, daily balance, backup layout, imports) hold the logic and carry most of the tests.

**Tech Stack:**
- Core: React 19, TypeScript 5, Vite, Tailwind 4 (`@tailwindcss/vite`), shadcn/Radix UI
- Routing and data: TanStack Router (hash history), TanStack Query, Dexie 4, zod
- Charts, layout and dates: Recharts 2, react-grid-layout 2, date-fns 4
- UI extras: sonner, lucide-react
- Spreadsheets and imports: SheetJS CE 0.20.3 (from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), ical.js 2, papaparse 5
- Build: vite-plugin-pwa (hosted target), vite-plugin-singlefile (single-file target)
- Tests: Vitest + jsdom + fake-indexeddb + Testing Library, Playwright, @axe-core/playwright

**Spec:** `docs/superpowers/specs/2026-12-21-realistic-tracker-design.md` (copied into the new repo in Task 1). Read it before starting any task.

## Global Constraints

- **Repo and history:**
  - New repo at `/Users/maouriyan/Projects/realistic-tracker` (git init, default branch `main`).
  - Never modify `/Users/maouriyan/mood-marker-tool`. It is Lovable-connected. Read it only, to copy shadcn UI components and the `src/styles.css` token structure.
  - Nothing is carried over from the owner's Lovable app or data. No migration.
- **Package manager:** npm. Node ≥ 22. Pin exact versions in `package.json` (no `^`).
- **No network carrying user data.** At runtime the app makes zero requests except loading its own files on the hosted build. No CDN fonts or scripts. A Content-Security-Policy meta tag sets `connect-src 'none'` (single file) / `connect-src 'self'` (hosted).
- **Must run from `file://`:** hash routing; no service worker in the single-file build; all assets inlined.
- **Hosted address:**
  - App at `https://realistic-tracker.pages.dev/app/`, landing page at `/`, download at `/realistic-tracker.html`.
  - File names: `realistic-tracker.html`; backups `realistic-tracker-backup-YYYY-MM-DD.xlsx`.
- **Product name:** "Realistic Tracker". It is the default `settings.appName` and the user can rename it. Nothing in the app may mention Nyx, Digitech, Clever Smith, LifeTrack, Lovable, or Supabase.
- **Bundle:** single-file build under 1.5 MB gzipped.
- **Optional browser features:** `serviceWorker`, `navigator.storage.persist`, the File System Access API, and `crypto.randomUUID` are each feature-detected. A missing one must never throw.
- **Formatting:**
  - Money, dates, and times always go through `src/lib/format.ts`, which uses `Intl` with the settings `locale`, `currency`, `clock`, and `weekStart`.
  - Hard-coded `₹`, `kg`, Monday-start, or 12h formats anywhere else fail review.
- **Writes:** every UI write goes through `runWrite` (Task 4). No bare `await adapter.put` in components.
- **Archiving:** removing a category, habit, metric, money category, account, or weekly group archives it. Only Settings → Archived can delete forever, and it shows a count of affected records first.
- **IDs:**
  - Entity tables use UUIDs.
  - Per-day log tables use deterministic natural-key ids, so the same fact always has the same id. This keeps merges and uniqueness correct (a plan decision supporting the spec's merge rules):
    - `timeSlots`: `ts:{date}:{hour}:{half}:{categoryId}`
    - `habitLogs`: `hl:{date}:{habitId}`
    - `moods`: `mood:{date}`
    - `metricLogs`: `ml:{date}:{metricId}`
    - `dailyBalances`: `bal:{date}`
    - `journal`: `j:{date}`
- **Dates:** stored as local `YYYY-MM-DD` strings. Timestamps are ISO strings. Half-hour index: `hour` 0–23, `half` 0 (:00) or 1 (:30).
- **Labels:** unique per setup type (case-insensitive, trimmed), including archived ones, because backups link by label.
- **Look:**
  - System font stack, calm neutral background, one accent (`--primary`), and the pastel category palette from Task 2.
  - Category chips always use dark text (`#1f2937`) on the pastel fill, in both themes.
  - Minimum 40×40 px tap targets on the hourly grid and habit controls.
- **Copy:** empty states tell the user what to do next. Error toasts read `Couldn't save {thing}. Your input is still here — try again.`

## Review Focus

1. **Browser refuses storage** (Safari private mode, a downloaded file opened where IndexedDB is blocked, a Firefox file moved to another folder). Expected: a clear full-screen message that says what happened and offers the hosted link and "Restore from backup". Never a blank page. Tests: Task 3 (`open()` throws `StorageUnavailableError`) and Task 4 (`<StorageGate>` renders the message).
2. **Duplicate or renamed labels**, which break a label-linked backup (two habits both called "Water", or a rename to an existing label). Expected: the editor refuses with "A habit called “Water” already exists". Export never emits two columns with the same header. Tests: Task 8 and Task 15.
3. **Human-typed backup cells in Excel:**
   - Accepted: text dates like `2026-12-21` and real Excel dates; numbers stored as text (`"1,200"`); stray spaces; trailing blank rows; reordered columns.
   - Rejected: `31/02/2026` and mood `7`, with sheet + row + column named.
   - Test: Task 16.
4. **Re-importing the same bank CSV, or a statement with two identical real purchases** (same day, amount, and text). Expected: the first import keeps both; the re-import adds zero. Test: Task 18.
5. **Changing week start (Mon ↔ Sun) after adding weekly tasks.** Expected: existing tasks still show in the week that contains their stored `weekStart`. Test: Task 10.

---

## File Structure (new repo)

```
realistic-tracker/
  package.json, vite.config.ts, tsconfig.json, vitest.config.ts, playwright.config.ts, eslint.config.js, index.html
  docs/superpowers/specs/…design.md, docs/superpowers/plans/…md, docs/backup-format.md
  site/index.html                      landing page (static)
  public/icons/*                       PWA icons
  src/
    main.tsx, App.tsx, router.tsx, styles.css
    components/ui/*                    shadcn components (copied)
    components/layout/AppShell.tsx     nav, theme, banners
    components/common/*                ListEditor, ColorPicker, InfoButton, ConfirmDialog, DateNav, EmptyState
    data/schema.ts                     zod schemas, TableName, Row<T>, Snapshot
    data/ids.ts                        uuid() + natural-key id builders
    data/adapter.ts                    StorageAdapter interface + errors
    data/dexieAdapter.ts, data/memoryAdapter.ts
    data/repo/*.ts                     domain-aware reads/writes per area
    data/hooks.ts                      useRows, useSettings, useLiveQuery wiring
    data/mutate.ts                     runWrite, undo
    data/starterSets.ts, data/localeDefaults.ts
    domain/money.ts, habits.ts, sleep.ts, hours.ts, dailyBalance.ts, budget.ts
    lib/dates.ts, lib/format.ts, lib/hash.ts, lib/utils.ts
    backup/layout.ts, export.ts, parse.ts, merge.ts, restore.ts
    imports/ics.ts, bankCsv.ts, rules.ts
    pages/{Dashboard,Day,Week,Calendar,Journal,Money,Reports,Settings,Onboarding}/*
    widgets/*                          dashboard widgets
    quotes.ts
  tests/unit/**  (mirrors src)         tests/e2e/**
```

---

### Task 1: Scaffold the repo, app shell, and test harness

**Files:**
- Create: everything top-level in the tree above, plus `src/main.tsx`, `src/App.tsx`, `src/router.tsx`, `src/styles.css`, `src/components/ui/*`, `src/components/layout/AppShell.tsx`, `src/pages/*/index.tsx` (placeholders)
- Test: `tests/unit/shell.test.tsx`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces:
  - `router` with routes `/` → redirect `/dashboard`, plus `/dashboard`, `/day`, `/week`, `/calendar`, `/journal`, `/money`, `/reports`, `/settings`, `/welcome`.
  - Search params: `?date=YYYY-MM-DD` on `/day`, `/week`, `/calendar`.
  - `AppShell` renders sidebar nav on ≥ md and a sheet menu on mobile.
- Scripts: `dev`, `test` (vitest run), `test:e2e` (playwright), `lint`, `typecheck`, `build` (filled in by Task 20).

- [ ] **Step 1: Initialise the repo**
  - Run `git init -b main` in `/Users/maouriyan/Projects/realistic-tracker`.
  - Copy the spec and this plan into `docs/superpowers/`.
  - Add a `.gitignore` for `node_modules dist test-results playwright-report`.
- [ ] **Step 2: Install pinned dependencies** listed in Tech Stack.
  - Copy the shadcn components the app needs from `/Users/maouriyan/mood-marker-tool/src/components/ui/`: button, card, input, label, select, checkbox, dialog, alert-dialog, dropdown-menu, popover, sheet, tabs, tooltip, textarea, switch, badge, separator, scroll-area, calendar, sonner, progress, toggle-group.
  - Copy `lib/utils.ts`.
  - Do not copy anything that imports Supabase or Lovable.
- [ ] **Step 3: Write `src/styles.css`** with the same `@theme inline` token structure as the source.
  - New calm palette in oklch: neutral background, a single teal-blue `--primary`, and `.dark` overrides.
  - Body font is the system stack.
  - Import react-grid-layout and react-resizable CSS.
- [ ] **Step 4: Write the failing test** `tests/unit/shell.test.tsx`
  - `renders all eight nav links`: render `<App/>` with a memory history. Assert links named Dashboard, Day, Week, Calendar, Journal, Money, Reports, Settings exist.
  - `shows app name`: assert the text "Realistic Tracker" is present.
- [ ] **Step 5: Run** `npx vitest run tests/unit/shell.test.tsx`. Expected: FAIL (App not defined).
- [ ] **Step 6: Implement `router.tsx`** (`createHashHistory`, code-based routes), `AppShell`, the placeholder pages, `App.tsx` (QueryClientProvider + RouterProvider + `<Toaster/>`), and `main.tsx`.
- [ ] **Step 7: Run unit test.** Expected: PASS.
- [ ] **Step 8: Write the e2e smoke test** `tests/e2e/smoke.spec.ts`. Playwright `webServer` runs `vite --port 5179`. The test opens `/#/dashboard` and expects the heading "Dashboard". Run `npx playwright test smoke`. Expected: PASS.
- [ ] **Step 9: Verify** `npm run lint && npm run typecheck`. Both exit 0.
- [ ] **Step 10: Commit** `chore: scaffold Realistic Tracker app shell and test harness`.

---

### Task 2: Schema, ids, dates, formatting, palette

**Files:**
- Create: `src/data/schema.ts`, `src/data/ids.ts`, `src/lib/dates.ts`, `src/lib/format.ts`, `src/lib/hash.ts`, `src/data/palette.ts`
- Test: `tests/unit/data/schema.test.ts`, `tests/unit/data/ids.test.ts`, `tests/unit/lib/dates.test.ts`, `tests/unit/lib/format.test.ts`, `tests/unit/lib/hash.test.ts`

**Interfaces:**
- Produces (`schema.ts`):
  - `TABLES` (readonly tuple): `settings, categories, timeSlots, habits, habitLogs, moods, metrics, metricLogs, accounts, accountLogs, dailyBalances, moneyCategories, transactions, receivables, receivablePayments, taskBlocks, dailyTasks, weeklyTaskGroups, weeklyTasks, journal, dashboardLayout, importRules, importMappings`
  - `type TableName`, `type Row<T extends TableName>`, `type Snapshot = { [K in TableName]: Row<K>[] }`, `emptySnapshot(): Snapshot`
  - zod `schemas: { [K in TableName]: ZodType<Row<K>> }`
- Base fields `{ id: string; createdAt: string; updatedAt: string }`. Table fields are exactly the spec's Data model, plus these plan additions:
  - `settings.firstUsedAt: string | null` (for the "after first week" backup reminder)
  - `settings.backupSnoozedUntil: string | null` (the reminder's "Later" button)
  - `settings.id = "settings"`; `dashboardLayout.id = "layout"`
  - `importMappings: { bankName: string; mapping: BankMapping }` (BankMapping is defined in Task 18; typed `unknown` + zod passthrough here)
  - `transactions.moneyCategoryId: string | null` (null = "Uncategorised")
  - `transactions.reimbursable: boolean` (default false; only meaningful for expenses)
  - `accounts.kind` is `bank | cash | savings | credit_card`. There is no `owed_to_me` kind; that's the `receivables` table.
  - `weeklyTasks.text`, `dailyTasks.text`
- `ids.ts`:
  - `uuid(): string`. Uses `crypto.randomUUID` if present, otherwise a v4 built from `crypto.getRandomValues`.
  - `slotId(date, hour, half, categoryId)`, `habitLogId(date, habitId)`, `moodId(date)`, `metricLogId(date, metricId)`, `balanceId(date)`, `journalId(date)`, in the formats from Global Constraints.
- `dates.ts`:
  - `type DateStr = string`
  - `toDateStr(d: Date): DateStr`, `parseDateStr(s): Date`, `addDays(s: DateStr, n): DateStr`
  - `weekStartOf(s: DateStr, weekStart: "mon"|"sun"): DateStr`
  - `datesBetween(from, to): DateStr[]` (inclusive)
  - `isValidDateStr(s): boolean`. Rejects 2026-02-31.
  - `halfLabel(hour, half): string` → `"07:30"`
- `format.ts`:
  - `makeFormatters(settings: Row<"settings">)` returns `{ money(n), number(n, decimals), date(s, style: "short"|"long"), weekday(s), time(hour, half), monthYear(s) }`
- `hash.ts`: `fnv1a(s: string): string` (8 hex chars).
- `palette.ts`: `CATEGORY_PALETTE` with 16 pastel hex colours, `CATEGORY_TEXT = "#1f2937"`.

- [ ] **Step 1: Write the failing tests:**
  - `ids.test`:
    - `uuid matches v4 regex`
    - `uuid works when crypto.randomUUID is undefined` (stub it out)
    - `slotId("2026-12-21",7,1,"c1") === "ts:2026-12-21:7:1:c1"`
  - `dates.test`:
    - `weekStartOf("2026-12-24","mon") === "2026-12-21"` and `weekStartOf("2026-12-24","sun") === "2026-12-20"`
    - `isValidDateStr("2026-02-31") === false`
    - `datesBetween("2026-12-30","2027-01-02").length === 4`
    - `addDays` across the DST change date `2026-03-08` returns `2026-03-09` (with `TZ=America/New_York`)
  - `format.test`:
    - `money(1234.5)` with `{locale:"en-IN",currency:"INR"}` → `"₹1,234.50"`
    - with `{locale:"en-US",currency:"USD"}` → `"$1,234.50"`
    - `time(13,1)` with clock 24h → `"13:30"`, with 12h → `"1:30 PM"`
  - `schema.test`:
    - every table in `TABLES` has a schema
    - `schemas.moods.parse({...base, date:"2026-12-21", score:6})` throws
    - `schemas.transactions` rejects `type:"transfer"` without `toAccountId`
    - `schemas.transactions` rejects transfer with `accountId === toAccountId`
  - `schemas.receivablePayments` rejects `amount <= 0`
  - `hash.test`: stable output for `"abc"`, different for `"abd"`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/data tests/unit/lib`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above with the signatures given.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: data schema, ids, date and format helpers`.

---

### Task 3: Storage adapters (Dexie + memory) with a shared contract suite

**Files:**
- Create: `src/data/adapter.ts`, `src/data/dexieAdapter.ts`, `src/data/memoryAdapter.ts`
- Test: `tests/unit/data/adapterContract.ts` (shared suite), `tests/unit/data/dexieAdapter.test.ts`, `tests/unit/data/memoryAdapter.test.ts`

**Interfaces:**
- Produces (`adapter.ts`):

```ts
export type Filter<T extends TableName> = {
  eq?: Partial<Row<T>>;
  range?: { field: keyof Row<T> & string; from: string; to: string }; // inclusive, string compare
};
export interface StorageAdapter {
  open(): Promise<void>;                                   // throws StorageUnavailableError
  list<T extends TableName>(table: T, filter?: Filter<T>): Promise<Row<T>[]>;
  get<T extends TableName>(table: T, id: string): Promise<Row<T> | undefined>;
  put<T extends TableName>(table: T, row: Row<T>): Promise<void>;
  putMany<T extends TableName>(table: T, rows: Row<T>[]): Promise<void>;
  delete(table: TableName, id: string): Promise<void>;
  deleteMany(table: TableName, ids: string[]): Promise<void>;
  snapshot(): Promise<Snapshot>;
  replaceAll(snapshot: Snapshot): Promise<void>;
  transaction<R>(tables: TableName[], fn: (tx: StorageAdapter) => Promise<R>): Promise<R>;
  subscribe(listener: (changed: TableName[]) => void): () => void; // fires once per committed write/transaction
  requestPersistence(): Promise<boolean>;                  // false if unsupported
}
export class StorageUnavailableError extends Error {}
export class ValidationError extends Error { constructor(public table: TableName, public issues: string[]) }
```

- Both adapters validate with `schemas[table]` on every write. An invalid row throws `ValidationError`.
- Dexie indexes: `id` primary key. `date` indexed on every table that has one. `weekStart` on weeklyTasks. `blockId` on dailyTasks. `accountId` on accountLogs and transactions. `importHash` on transactions.
- DB name `realistic-tracker`, version 1.

- [ ] **Step 1: Write the shared contract suite** `runAdapterContract(make: () => Promise<StorageAdapter>)` with these tests:
  - `put then get returns row`
  - `list with eq filter`
  - `list with date range is inclusive`
  - `put invalid row throws ValidationError and stores nothing`
  - `transaction rolls back all writes when fn throws`
  - `replaceAll replaces every table`
  - `snapshot round-trips replaceAll`
  - `subscribe fires once with changed tables after a transaction touching two tables`
  - `unsubscribe stops notifications`
- [ ] **Step 2: Write `dexieAdapter.test.ts`.** It runs the contract with `fake-indexeddb`, plus:
  - `open() throws StorageUnavailableError when indexedDB is undefined`
  - `open() throws StorageUnavailableError when indexedDB.open errors` (stub it to fire `onerror`). **(Review Focus 1)**
  - `requestPersistence returns false when navigator.storage is absent`

  `memoryAdapter.test.ts` runs the contract.
- [ ] **Step 3: Run** `npx vitest run tests/unit/data/*Adapter*`. Expected: FAIL.
- [ ] **Step 4: Implement the memory adapter.** Use a `Map` per table. A transaction runs on a deep clone and swaps it in on success.
- [ ] **Step 5: Implement the Dexie adapter.**
  - Dexie `transaction("rw", …)`. Notify subscribers after commit.
  - `replaceAll`: clear and bulkPut every table inside one rw transaction over all tables.
- [ ] **Step 6: Run tests.** Expected: PASS.
- [ ] **Step 7: Commit** `feat: storage adapter interface with Dexie and memory adapters`.

---

### Task 4: Data provider, hooks, write helper, storage gate

**Files:**
- Create: `src/data/DataProvider.tsx`, `src/data/hooks.ts`, `src/data/mutate.ts`, `src/components/layout/StorageGate.tsx`
- Modify: `src/App.tsx`
- Test: `tests/unit/data/hooks.test.tsx`, `tests/unit/data/mutate.test.tsx`, `tests/unit/layout/storageGate.test.tsx`

**Interfaces:**
- Consumes: `StorageAdapter`, `StorageUnavailableError` (Task 3).
- Produces:
  - `<DataProvider adapter={StorageAdapter}>`
  - `useAdapter(): StorageAdapter`
  - `useRows<T>(table: T, filter?: Filter<T>, deps?: unknown[]): { data: Row<T>[]; isLoading: boolean }`
    - Query key: `["rows", table, filter]`.
    - Adapter `subscribe` invalidates every query whose key[1] is in `changed`.
  - `useDerived<R>(tables: TableName[], key: unknown[], fn: (a: StorageAdapter) => Promise<R>)`, for multi-table reads. Key: `["derived", ...tables, ...key]`. Invalidated when any listed table changes.
  - `useSettings(): Row<"settings"> | undefined`
  - `useFormatters()` → `makeFormatters(settings)`
  - `runWrite<T>(what: string, fn: () => Promise<T>, opts?: { undo?: () => Promise<void>; success?: string }): Promise<T | undefined>`
    - On error: `toast.error("Couldn't save {what}. Your input is still here — try again.")` and returns `undefined`.
    - With `undo`: `toast(success ?? "Deleted", { action: { label: "Undo", onClick } })`.
  - `<StorageGate>`:
    - Calls `adapter.open()`. On `StorageUnavailableError` it renders a full-screen message:
      - title: "This browser won't let Realistic Tracker save data here"
      - text explaining private mode / downloaded file limits
      - a link to `https://realistic-tracker.pages.dev/app/`
      - a "Restore from a backup" note
    - On success it renders children.
    - After the first successful open it calls `requestPersistence()` once.

- [ ] **Step 1: Write the failing tests:**
  - `hooks.test`:
    - `useRows re-renders after adapter.put on same table`
    - `useRows does not refetch for unrelated table` (spy on `list`)
  - `mutate.test`:
    - `runWrite returns value on success`
    - `runWrite shows error toast and returns undefined on throw` (mock sonner)
    - `undo action calls undo fn`
  - `storageGate.test`:
    - `renders refusal screen when open throws StorageUnavailableError` (assert the title text and the hosted link). **(Review Focus 1)**
    - `renders children when open succeeds`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `App.tsx` builds `createDexieAdapter()` once and wraps the router in `<DataProvider><StorageGate>`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: data hooks, write helper with undo, storage gate`.

---

### Task 5: Money domain and repository (balances, transfers, reconcile, budgets)

**Files:**
- Create: `src/domain/money.ts`, `src/domain/budget.ts`, `src/data/repo/money.ts`
- Test: `tests/unit/domain/money.test.ts`, `tests/unit/domain/budget.test.ts`, `tests/unit/data/repo/money.test.ts`

**Interfaces:**
- `money.ts`:
  - `isLiability(kind: AccountKind): boolean` (only `credit_card`)
  - `balanceDeltas(tx: Pick<Row<"transactions">,"type"|"amount"|"accountId"|"toAccountId">, kinds: Map<string, AccountKind>): { accountId: string; delta: number }[]`
  - `netWorth(accounts: Row<"accounts">[], outstandingOwed: number): number`. Assets + outstanding owed − card balances. Archived accounts are included, since they still hold money until zeroed.
  - `totalsByKind(accounts): Record<AccountKind, number>`
  - `cashOnHand(accounts): number`. Sums `bank + cash + savings`, non-archived. Used by "Fill from accounts".
  - `outstanding(r: Row<"receivables">, payments: Row<"receivablePayments">[]): number`. `amount − sum(payments)`, floored at 0.
  - `receivableStatus(r, payments, today): "open"|"partly"|"settled"|"overdue"`. Overdue means not settled and `dueDate < today`.
- Delta rules (exact):

| tx | asset account | credit_card |
|---|---|---|
| expense on X | −amount | +amount |
| income to X | +amount | −amount |
| transfer from X | −amount | +amount |
| transfer to Y | +amount | −amount |

- `budget.ts`: `monthSpendByCategory(txs, month: "YYYY-MM"): Map<string|null, number>` (expenses only; transfers and `reimbursable` expenses excluded); `waitingToBePaidBack(txs, receivables, payments): number`; `budgetProgress(categories, spend): { categoryId, budget, spent, ratio }[]` (only categories with a `monthlyBudget`).
- `repo/money.ts`. All of these run in one `adapter.transaction(["transactions","accounts","accountLogs"], …)` and write an `accountLogs` row per touched account with `action:"transaction"`:
  - `addTransaction(a: StorageAdapter, draft: TxDraft): Promise<Row<"transactions">>`
  - `updateTransaction(a, id, draft)`. Reverses the old deltas, then applies the new ones.
  - `deleteTransaction(a, id): Promise<Row<"transactions">>`. Returns the deleted row so the caller can offer undo by re-adding it.
  - `reconcileAccount(a, accountId, newBalance)`. Logs `action:"reconciled"` with `previousBalance`.
  - `createAccount(a, input)`. Logs `action:"created"`.
  - `TxDraft = Omit<Row<"transactions">, "id"|"createdAt"|"updatedAt">`.
  - Receivables. These run in one transaction over `["receivables","receivablePayments","accounts","accountLogs","transactions"]`:
    - `lendMoney(a, { who, amount, reason, date, dueDate?, fromAccountId? })`. Creates a receivable of kind `lent`. If `fromAccountId` is set, that asset balance goes down (a card balance goes up) and an account log is written.
    - `markReimbursable(a, transactionId, { who, dueDate? })`. Sets `reimbursable:true` and creates a `reimbursement` receivable for the expense amount, linked by `transactionId`.
    - `unmarkReimbursable(a, transactionId)`. Only allowed when no payments exist; deletes the receivable.
    - `recordPayment(a, receivableId, { date, amount, toAccountId?, note })`. Raises the `toAccountId` balance and logs it. Sets `settledAt` when the payments reach the amount. Rejects any amount above the outstanding balance with "That's more than the X still owed".
    - `deletePayment(a, paymentId)`. Reverses the account change and clears `settledAt` if needed. Returns the row, for undo.
    - `deleteReceivable(a, id)`. Reverses `fromAccountId` and its payments' account changes. If it was linked to an expense, clears `reimbursable`. Returns the rows, for undo.
    - Deleting a transaction that has a linked receivable with payments is refused ("Remove the payments recorded against this first"). With no payments, it deletes the receivable too.

- [ ] **Step 1: Write the failing tests:**
  - `money.test`: one test per table cell above.
  - `money.test`: `netWorth` with bank 1000, savings 500, card 300 and outstanding owed 200 → `1400`.
  - `money.test`: `cashOnHand` for the same accounts → `1500`.
  - `budget.test`: `transfers never count toward spend`; `uncategorised expenses keyed null`; `reimbursable expense excluded from month spend`; `waitingToBePaidBack sums open reimbursements' outstanding`.
  - `money.test`: `outstanding 500 with payments 200+100 → 200`; `status overdue when dueDate yesterday and unpaid`; `settled when paid in full even if due date passed`.
  - `repo/money.test` (memory adapter):
    - `expense lowers bank and writes one log`
    - `paying card bill (transfer bank→card) lowers both`
    - `update changing account moves the delta from old to new account`
    - `update changing type expense→income flips the delta`
    - `delete restores balance`
    - `reconcile logs previous and new`
    - `failed write leaves balances unchanged` (inject a throwing put)
    - `lendMoney from bank lowers bank 300 and creates open receivable 300`
    - `recordPayment 100 into bank raises bank, outstanding 200, status partly`
    - `recordPayment above outstanding throws with message`
    - `final payment sets settledAt`
    - `markReimbursable links receivable and expense leaves month spend`
    - `deleting expense with paid reimbursement is refused`
    - `deleteReceivable restores bank balance`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with the signatures above.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: money rules, transfers, reconcile and budgets`.

---

### Task 6: Habits, sleep, hours, daily balance domain

**Files:**
- Create: `src/domain/habits.ts`, `src/domain/sleep.ts`, `src/domain/hours.ts`, `src/domain/dailyBalance.ts`
- Test: one test file per module in `tests/unit/domain/`

**Interfaces:**
- `habits.ts`:
  - `isDone(habit, count: number): boolean`. Build: `count >= target`. Avoid: `count === 0`.
  - `streaks(habit, countsByDate: Map<DateStr, number>, today: DateStr): { current: number; best: number }`
    - Days with no log count as 0.
    - Counting starts at the habit's `createdAt` date.
    - If today isn't done yet, the current streak counts back from yesterday, so an unfinished today doesn't break it.
  - `monthGrid(habits, logs, month): { date: DateStr; byHabit: Record<string, boolean | null> }[]`. `null` means the date is before the habit was created or in the future.
- `sleep.ts`: `sleepMinutes(date: DateStr, slots: Row<"timeSlots">[], sleepCategoryIds: Set<string>): number`
  - The window is from 18:00 on `date−1` up to (not including) 18:00 on `date`.
  - Each half-hour counts once (30 min) if any of its categories is a sleep category.
- `hours.ts`:
  - `hoursByCategory(slots): Map<string, number>`. Each slot row is 0.5 h. A half-hour with two categories gives 0.5 h to each, matching how the current app counts.
  - `loggedHours(slots): number`. Counts distinct half-hours × 0.5.
  - `daySlotsMap(slots): Map<"H-h", string[]>`.
- `dailyBalance.ts`: `balanceCheck(balances: Row<"dailyBalances">[], date: DateStr, loggedExpense: number)` returns `{ today?: number; previous?: { date; amount }; spent?: number; received?: number; unlogged?: number }`
  - `spent = previous − today` when positive, else `received = today − previous`.
  - `unlogged = max(0, spent − loggedExpense)`.
  - `previous` is the nearest earlier date that has a balance.
  - Also produces `currentBalance(balances): { date; amount } | undefined` (the latest entry).

- [ ] **Step 1: Write the failing tests:**
  - habits:
    - `avoid habit with no logs since creation has streak = days since creation`
    - `build streak survives unfinished today`
    - `best streak across a gap`
    - `target 8 glasses: 7 not done, 8 done`
  - sleep:
    - `23:00–07:00 sleep on night before 2026-12-21 → 480 for 2026-12-21`
    - `afternoon nap 14:00–15:00 counts toward same day`
    - `17:30 slot counts toward same day; 18:00 counts toward next day`
    - `half with Sleep + Rest counts 30 once`
  - hours:
    - `two categories in one half → 0.5 each, loggedHours 0.5`
  - dailyBalance:
    - `1000 → 850 gives spent 150`
    - `logged 100 gives unlogged 50`
    - `rise gives received`
    - `skips days without entry for previous`
    - `no previous → spent undefined`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: habit streaks, sleep, hours and daily balance maths`.

---

### Task 7: Starter sets, locale defaults, onboarding

**Files:**
- Create: `src/data/starterSets.ts`, `src/data/localeDefaults.ts`, `src/data/repo/setup.ts`, `src/pages/Onboarding/index.tsx`
- Modify: `src/router.tsx` (redirect to `/welcome` while `!settings?.onboarded`)
- Test: `tests/unit/data/starterSets.test.ts`, `tests/unit/data/localeDefaults.test.ts`, `tests/unit/pages/onboarding.test.tsx`, `tests/e2e/onboarding.spec.ts`

**Interfaces:**
- `STARTER_SETS: Record<"professional"|"student"|"freelancer"|"parent"|"blank", StarterSet>`
  - `StarterSet = { name; description; categories: {label; countsAsSleep?}[]; habits: {label; kind; target?; unit?}[]; metrics: {label; unit; decimals}[]; moneyCategories: {label; kind}[]; weeklyGroups: string[] }`
  - Colours are assigned from `CATEGORY_PALETTE` in order.
  - The weight metric's unit comes from `weightUnit` at seed time.
  - Every non-blank set has the categories Sleep (countsAsSleep), Work, Exercise, Family, Friends, Food, Chores, Rest, Getting ready, and Commute/Travel. Each set adds its own on top:

| Set | Extra categories | Habits | Weekly groups |
|---|---|---|---|
| Working professional | Deep work, Meetings, Learning, Hobbies, Partner | Exercise, Meditate, Drink water (8 glasses), Read, Junk food (avoid) | Big tasks, Small tasks, Admin, Personal |
| Student | Classes, Study, Assignments, Hobbies | | Assignments, Exams, Reading, Personal |
| Freelancer / side-hustler | Client work, Side project, Admin/Sales, Learning | | Client work, Side project, Admin, Personal |
| Parent | Kids, School run, Partner, Me time | | |

  - Blank seeds only Sleep, plus the weight metric.
  - All sets get money categories: Groceries, Eating out, Transport, Rent/Bills, Shopping, Health, Entertainment, Other (expense); Salary, Other income (income).
- `guessDefaults(locale: string): { locale; currency; weightUnit; weekStart; clock }`
  - Currency: map from region. IN→INR, US→USD, GB→GBP, CA→CAD, AU→AUD, NZ→NZD, JP→JPY, SG→SGD, AE→AED, ZA→ZAR, BR→BRL, MX→MXN, Eurozone countries→EUR, default USD.
  - Weight unit: `lb` for US, LR, MM.
  - Week start: `Intl.Locale#getWeekInfo`/`weekInfo` where available, else Sunday for US/CA/JP/BR/IL, Monday otherwise.
  - Clock: from `Intl.DateTimeFormat().resolvedOptions().hourCycle`.
- `seedStarterSet(a, key, prefs): Promise<void>`. One transaction. Writes settings with `onboarded:true` and `firstUsedAt: now`, plus every seeded row.
- Onboarding is three steps exactly as in the spec. The final step's copy:
  > "Your data stays in this browser on this device. Nothing is sent anywhere. Back it up now and then from Settings → Data. If you use the downloaded file, keep it in the same folder — some browsers tie your data to where the file lives."

  Task 16 adds a "Restore from a backup instead" button to this final step, once the restore dialog exists.

- [ ] **Step 1: Write the failing tests:**
  - `starterSets.test`:
    - `no set contains forbidden words` (Nyx, Digitech, Clever, LifeTrack — case-insensitive)
    - `labels unique within each type`
    - `exactly one countsAsSleep per non-blank set`
  - `localeDefaults.test`: `en-IN → INR, kg`; `en-US → USD, lb, sun, 12h`; `de-DE → EUR, kg, mon, 24h`; `getWeekInfo missing → falls back to the region table`.
  - `onboarding.test`: `choosing Student and finishing writes settings.onboarded and Student categories`.
  - e2e `onboarding.spec`: a fresh context lands on `/welcome`. After finishing, it reaches `/dashboard`. Reloading stays on the dashboard.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** unit + `npx playwright test onboarding`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: starter sets, locale defaults and onboarding`.

---

### Task 8: Settings — preferences, setup editors, archive and delete forever

**Files:**
- Create: `src/data/repo/setup.ts` (extend), `src/components/common/ListEditor.tsx`, `src/components/common/ColorPicker.tsx`, `src/components/common/ConfirmDialog.tsx`, `src/pages/Settings/{index,Preferences,SetupLists,Archived,ImportRules}.tsx`
- Test: `tests/unit/data/repo/setup.test.ts`, `tests/unit/pages/settings.test.tsx`

**Interfaces:**
- `repo/setup.ts`:
  - `type SetupTable = "categories"|"habits"|"metrics"|"moneyCategories"|"weeklyTaskGroups"|"accounts"`. The label field is `name` for accounts and `label` for everything else.
  - `createItem(a, table, input)`, `renameItem(a, table, id, label)`, `updateItem(a, table, id, patch)`, `reorder(a, table, orderedIds)`, `archiveItem(a, table, id)`, `unarchiveItem(a, table, id)`. Create and rename throw `DuplicateLabelError(label)` on a case-insensitive, trimmed match against any row of the same table, archived ones included.
  - `countDependents(a, table, id): Promise<{ table: TableName; count: number }[]>`
  - `deleteForever(a, table, id)`. One transaction:
    - categories: delete their timeSlots and the importRules that target them
    - habits: delete their logs
    - metrics: delete their logs
    - moneyCategories: their transactions become uncategorised (`moneyCategoryId → null`); delete their rules
    - accounts: their transactions keep `accountId → null` (and `toAccountId → null`); receivables' `fromAccountId` and payments' `toAccountId` → null; delete their accountLogs
    - weeklyTaskGroups: delete their weekly tasks
- `ListEditor` props: `{ table: SetupTable; fields: FieldSpec[] }`. Covers inline rename, colour, kind, target/unit, reorder (up/down buttons, keyboard-friendly), and archive.
- Preferences: appName, currency (`Intl.supportedValuesOf("currency")`), locale, weightUnit, weekStart, clock, theme, backupReminderDays.
- Archived section: lists archived items with "Restore" and "Delete forever…". The confirm dialog shows "This also removes 312 time entries." built from `countDependents`.
- Import rules editor: source, keyword, target picker.

- [ ] **Step 1: Write the failing tests:**
  - `repo/setup.test`:
    - `create duplicate label (different case, extra spaces) throws DuplicateLabelError` **(Review Focus 2)**
    - `rename to archived item's label throws` **(Review Focus 2)**
    - `archive hides from active list but keeps logs`
    - `deleteForever category removes its slots and rules`
    - `deleteForever account nulls tx accountId and keeps tx`
    - `countDependents counts slots`
  - `settings.test`: `adding duplicate habit shows “A habit called “Water” already exists”`; `changing currency re-formats a money value on the page`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Theme preference toggles the `dark` class on `<html>` (system follows `prefers-color-scheme`). That lives in `AppShell`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings with setup editors, archive and delete forever`.

---

### Task 9: Day page

**Files:**
- Create: `src/data/repo/day.ts`, `src/components/common/{DateNav,InfoButton,EmptyState}.tsx`, `src/pages/Day/{index,HourGrid,HabitList,MoodPicker,Numbers,BalanceToday,DayTransactions,TaskBlocks,JournalBox}.tsx`
- Test: `tests/unit/data/repo/day.test.ts`, `tests/unit/pages/hourGrid.test.tsx`, `tests/unit/pages/day.test.tsx`, `tests/e2e/day.spec.ts`

**Interfaces:**
- `repo/day.ts`:
  - `toggleSlot(a, date, hour, half, categoryId, on: boolean)`
  - `assignRange(a, date, halves: {hour;half}[], categoryId)`. Adds the category to each half and keeps existing ones.
  - `clearHalves(a, date, halves)`
  - `setHabitCount(a, date, habitId, count)`. Count 0 deletes the log.
  - `setMood(a, date, score | null)`
  - `setMetric(a, date, metricId, value | null)`
  - `setDailyBalance(a, date, amount | null)`
  - Task blocks: `addBlock`, `updateBlock`, `deleteBlock` (returns the block and its tasks, for undo), `addTask`, `toggleTask`, `updateTask`, `deleteTask` (returns the row)
  - `setJournal(a, date, text)`, `appendJournal(a, date, line)`. Appends `"HH:mm — line"` on a new line.
- `HourGrid`, `{ date }`:
  - 24 rows × 2 half cells. Each cell shows its category chips. Tap or Enter opens a popover with chip toggles for non-archived categories.
  - "Select range" mode: tap a start and an end half, then pick a category (calls `assignRange`) or "Clear".
  - Keyboard: roving tabindex. Arrow Up/Down moves by hour, Left/Right moves between halves, Shift+Arrow extends the selection, Enter opens the picker.
  - Cells have `aria-label` like "07:30, Work".
  - Shows `loggedHours` and `sleepMinutes` (formatted "7 h 30 m") above the grid.
- `BalanceToday`:
  - An amount input plus an `InfoButton` with the spec's exact copy: "Sometimes you just don't know how much is in your account. Note your total balance once a day. The drop from yesterday shows what you really spent, even the spending you forgot to log."
  - A "Fill from accounts" link sets `cashOnHand`. It is hidden when there are no accounts.
  - Below: "Spent today: X · Logged: Y · Unlogged: Z", or "+ received X", from `balanceCheck`.
- `DayTransactions`:
  - Uses `src/components/money/TxForm.tsx` (created in this task, reused by Task 11).
  - Add form: type, amount, category, account, note (plus a to-account field for transfers). Expenses also get an **"I'll get this back"** toggle; turning it on asks "Who pays you back?" and calls `markReimbursable` after the add.
  - List with edit/delete. Delete goes through `runWrite` with undo (re-add the returned row).
- Page order on mobile: Hours, Habits, Mood, Numbers, Balance, Money, Tasks, Journal. On ≥ lg: two columns, Hours on the left.
- Empty state: "Tap an hour to log what you did."

- [ ] **Step 1: Write the failing tests:**
  - `repo/day.test`:
    - `toggleSlot on uses slotId`
    - `assignRange keeps existing categories`
    - `setHabitCount 0 deletes`
    - `appendJournal adds timestamped line to existing text`
    - `deleteTask returns row and re-add restores it`
  - `hourGrid.test`:
    - `ArrowDown moves focus one hour`
    - `Shift+ArrowDown x2 then pick Work assigns three halves`
    - `cell aria-label lists categories`
  - `day.test`:
    - `BalanceToday shows Spent 150 · Logged 100 · Unlogged 50 for 1000→850 with 100 logged`
    - `info button reveals exact copy`
    - `Fill from accounts hidden with no accounts`
  - e2e `day.spec`: log 07:00 as Work, tick a habit, add an expense, reload, and all three persist.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: day page with hour grid, habits, mood, numbers, balance, money, tasks, journal`.

---

### Task 10: Week, Calendar, Journal pages

**Files:**
- Create: `src/data/repo/week.ts`, `src/pages/Week/index.tsx`, `src/pages/Calendar/index.tsx`, `src/pages/Journal/index.tsx`
- Test: `tests/unit/data/repo/week.test.ts`, `tests/unit/pages/calendar.test.tsx`, `tests/unit/pages/journal.test.tsx`

**Interfaces:**
- `repo/week.ts`:
  - `listWeekTasks(a, displayedWeekStart: DateStr)`. Returns weekly tasks whose stored `weekStart` is in `[displayedWeekStart, displayedWeekStart+6]`.
  - `addWeekTask(a, weekStart, groupId, text)`, `toggleWeekTask`, `updateWeekTask`, `deleteWeekTask` (returns the row, for undo)
- Week page:
  - The week comes from `weekStartOf(date, settings.weekStart)`.
  - One column per non-archived group (stacked on mobile).
  - Week summary: hours per category for the 7 days (a bar list using category colours).
- Calendar: month grid that respects `weekStart`. Each day shows a mood dot (colour scale 1–5) and a mini bar of its top 3 categories. Clicking a day goes to `/day?date=`; clicking a week number goes to `/week?date=`.
- Journal: newest-first list of non-empty entries, a text search (case-insensitive substring), and click through to the day.

- [ ] **Step 1: Write the failing tests:**
  - `repo/week.test`:
    - `task stored with Monday weekStart shows in Sunday-start week containing it` **(Review Focus 5)**
    - `and in Monday-start week`
    - `not in the following week`
  - `calendar.test`: `Sunday start puts Sunday in first column`; `day with mood 5 renders dot with label "Mood 5 of 5"`.
  - `journal.test`: `search filters entries`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: week, calendar and journal pages`.

---

### Task 11: Money page

**Files:**
- Create: `src/pages/Money/{index,Accounts,Transactions,Budgets}.tsx`
- Test: `tests/unit/pages/money.test.tsx`, `tests/e2e/money.spec.ts`

**Interfaces:**
- Consumes: Task 5 repo and domain, plus `setup.ts` for accounts.
- Accounts section:
  - Grouped by kind, with a total per kind and net worth.
  - One-line description: "Your accounts and cards. Transactions you log here update their balances automatically."
  - Edit a balance via "Reconcile" (shows previous → new).
  - Add an account; archive one.
- Transactions:
  - Filters: date range (default this month), type, category (including Uncategorised), account, text search.
  - Edit and delete-with-undo.
  - Add form: `TxForm` from Task 9.
- Budgets: this month's progress bars per budgeted category, plus income vs expense totals for the month.
- **Owed to me** (`src/pages/Money/OwedToMe.tsx`):
  - Open/Settled tabs, a filter by person, and a total outstanding.
  - Rows show who, reason, amount, received so far, outstanding, date and due date, with overdue rows highlighted.
  - Actions: "I lent money" dialog, "Record payment" dialog, edit, delete with undo.
  - One-line description: "Money people or work owe you. Mark an expense “I'll get this back”, or add money you lent." 

- [ ] **Step 1: Write the failing tests:**
  - `money.test`:
    - `net worth renders 1400 for fixture`
    - `filter by Uncategorised shows null-category tx`
    - `budget bar shows 75% for 750/1000`
  - e2e `money.spec`: create a bank (1000) and a card (0), add a 200 card expense, then pay the card with 200 from the bank. Expect bank 800, card 0, net worth 800.
  - e2e `money.spec`: lend Sam 300 from the bank. Expect bank 500, net worth 800, and "Sam" under Owed to me. Record a payment of 300 into the bank; expect bank 800 and Sam under Settled.
  - `money.test`: `overdue receivable row has “Overdue” badge`; `filter by person`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: money page with accounts, transactions and budgets`.

---

### Task 12: Dashboard and widgets

**Files:**
- Create: `src/pages/Dashboard/index.tsx`, `src/widgets/{Clock,NowNext,Pomodoro,Quote,TimeStrip,Spending,Balance,OwedToMe,WeeklyTop3,QuickNotes,Accounts,MoodToday,HabitStreaks}.tsx`, `src/components/layout/OverdueBanner.tsx`, `src/widgets/registry.ts`, `src/quotes.ts`
- Test: `tests/unit/widgets/pomodoro.test.tsx`, `tests/unit/widgets/registry.test.ts`, `tests/unit/pages/dashboard.test.tsx`

**Interfaces:**
- `WIDGETS: { key; title; component; defaultLayout: {x;y;w;h} }[]` for the 13 widgets (the 12 above plus `OwedToMe`), on a 12-column `lg` layout. Breakpoints `lg/md/sm/xs`, with cols `12/8/4/1`.
- Layout is stored in `dashboardLayout` as `{ layouts: Record<breakpoint, LayoutItem[]>; hidden: string[] }`.
- Saves are debounced 800 ms through `runWrite`, and unsaved changes are flushed on `visibilitychange`→hidden.
- Pomodoro:
  - Deadline-based (`endsAt = Date.now() + remaining`); the display recalculates from `endsAt`, so it stays accurate when the tab is in the background.
  - Work 25 / break 5, with play/pause, stop, reset, and switch.
  - Optional chime via WebAudio when it reaches 0, if the user has interacted.
- WeeklyTop3: first 3 undone tasks of the first non-archived weekly group for the current week.
- Balance widget: `currentBalance` "as of {date}", plus today's spent / logged / unlogged.
- HabitStreaks: the top 5 current streaks, plus a line "Sleep last night: 7 h 30 m".
- QuickNotes calls `appendJournal(today, text)`.
- OwedToMe widget: total outstanding, then up to 5 open entries ordered overdue first, then oldest. Each has a "Record payment" button.
- `OverdueBanner` on the dashboard reads: "{n} payment(s) owed to you are past due", linking to Money → Owed to me. Hidden when there are none.
- Quote: deterministic by day-of-year from `quotes.ts` (≥ 60 public-domain quotes with authors), with a "next" button.
- Widgets with empty data show their empty-state copy.

- [ ] **Step 1: Write the failing tests:**
  - `pomodoro.test` (fake timers + mocked `Date.now`): `after 60s hidden with timers throttled, shows 24:00`; `pause freezes remaining`.
  - `registry.test`: `13 widgets, unique keys, every lg layout fits 12 cols`.
  - `dashboard.test`: `overdue banner shows count 2 with two overdue receivables, hidden with none`.
  - `dashboard.test`: `dragging fires one save after 800ms not per move` (spy on `put`); `hiding a widget persists hidden list`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: dashboard with widgets, owed-to-me and debounced layout`.

---

### Task 13: Reports page

**Files:**
- Create: `src/pages/Reports/{index,HoursReport,MetricsReport,HabitsReport,MoodPixels,BalanceReport,SpendingReport,AccountHistory,RawTables}.tsx`, `src/lib/csv.ts`
- Test: `tests/unit/lib/csv.test.ts`, `tests/unit/pages/reports.test.tsx`

**Interfaces:**
- `toCSV(rows: Record<string, unknown>[]): string`. RFC 4180 quoting. Formula-injection guard: cells starting with `= + - @` get a leading `'`.
- `downloadFile(name: string, data: BlobPart, mime: string): void`
- Tabs:
  - **Hours:** pie and bar chart by category for day, week, or a custom range. Default range is the last 30 days.
  - **Numbers:** a line chart per metric, plus a sleep-hours line.
  - **Habits:** month grid and streak table.
  - **Mood:** year-in-pixels. 12 × 31 grid for the selected year, colour per score, blank where nothing is logged. Each cell has a title like "21 Dec: 4".
  - **Balance:** a daily balance line, and bars of spend-by-balance vs logged spend.
  - **Spending:** by category for the month, and by month for the last 12 months. A separate "Waiting to be paid back" figure is shown; reimbursable expenses are never in spending.
  - **Accounts:** account history table.
  - **Raw:** tables with CSV export.
- Every query uses date range filters. No unbounded full-table reads except the setup tables.

- [ ] **Step 1: Write the failing tests:**
  - `csv.test`: `quotes commas and newlines`; `prefixes =SUM( with '`.
  - `reports.test`: `mood pixels renders 365 cells for 2026 with 2 filled`; `hours tab default range is last 30 days` (spy on the `list` range argument).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: reports with mood pixels, balance and CSV export`.

---

### Task 14: Backup layout and export

**Files:**
- Create: `src/backup/layout.ts`, `src/backup/export.ts`, `docs/backup-format.md`
- Test: `tests/unit/backup/export.test.ts`

**Interfaces:**
- `layout.ts` is the single source of truth, shared with project 3. It exports `SHEETS` in this order:

| Sheet | Columns (exact headers) |
|---|---|
| `Preferences` | `Key, Value`. Rows are the settings fields except `id`. |
| `Setup` | `Type, Label, Color, Kind, Target, Unit, Decimals, Monthly budget, Counts as sleep, Archived, Order, id`. Type ∈ `Time category, Habit, Metric, Money category, Weekly group`. |
| `Accounts` | `Name, Kind, Balance, Archived, Order, id`. Kind ∈ `bank, cash, savings, credit_card`. |
| `Hours` | `Date, 00:00, 00:30, …, 23:30` (49 columns). A cell is labels joined with ` + `. |
| `Habits` | `Date`, then one column per habit label (in order). The value is the count. |
| `Daily` | `Date, Mood, Balance`, then one column per metric as `{label} ({unit})`. |
| `Transactions` | `Date, Type, Amount, Category, Account, To account, Get back, Note, id, updatedAt` |
| `Owed to me` | `Date, Who, Kind, Reason, Amount, Due date, From account, Settled, Expense id, id, updatedAt`. `Settled` is a date or blank. `Expense id` links a reimbursement to its transaction. |
| `Owed payments` | `Date, Owed id, Who, Amount, Into account, Note, id` |
| `Account history` | `When, Account, Action, Balance, Previous balance, id` |
| `Tasks` | `Date, Block, Start, End, Task, Done, Order, id`. A block with no tasks becomes one row with an empty Task. |
| `Weekly tasks` | `Week start, Group, Task, Done, Order, id, updatedAt` |
| `Journal` | `Date, Text` |
| `Import rules` | `Source, Keyword, Target, Order` |
| `_meta` | `Key, Value`. Holds `schemaVersion`=1, `exportedAt`, `appVersion`, `dashboardLayout` (JSON), and `importMappings` (JSON). |

- Grid sheets only include dates that have data. Dates are written as Excel date cells (`cellDates`). Amounts are numbers. Booleans are written as `Yes` / blank.
- `exportWorkbook(snapshot: Snapshot): XLSX.WorkBook`, `exportBackupFile(a): Promise<{ blob: Blob; filename: string }>`. Sets `settings.lastBackupAt`. The filename is `realistic-tracker-backup-YYYY-MM-DD.xlsx`.
- The `id` and `updatedAt` columns sit at the far right with their exact headers. SheetJS CE can't style cells, so they aren't greyed. `docs/backup-format.md` says they are optional, and it documents every sheet for project 3 and for people editing in Excel.

- [ ] **Step 1: Write the failing tests:**
  - `sheet order and headers match SHEETS exactly`
  - `Hours row for 2026-12-21 has "Sleep" at 00:00 and "Food + Family" at 13:00`
  - `habit columns use labels, no duplicate headers` **(Review Focus 2)**
  - `transaction Category is label, uncategorised is blank`
  - `filename uses today's date`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with SheetJS (`XLSX.utils.aoa_to_sheet`, `book_append_sheet`, `write` type `array`). Lazy-import `xlsx` with dynamic `import()`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: human-editable xlsx backup export and format doc`.

---

### Task 15: Backup parse and validation

**Files:**
- Create: `src/backup/parse.ts`
- Test: `tests/unit/backup/parse.test.ts`, `tests/unit/backup/roundtrip.test.ts`, `tests/fixtures/backup/*.xlsx` (generated in test setup)

**Interfaces:**
- `parseWorkbook(wb: XLSX.WorkBook): { snapshot: Snapshot; created: { table: SetupTable; label: string }[]; errors: RestoreIssue[] }`
- `type RestoreIssue = { sheet: string; row: number; column?: string; message: string }`. `row` is the 1-based Excel row number.
- Matching and creation:
  - Rows are matched by `id` when one is present; otherwise by label, resolved against the `Setup` and `Accounts` sheets.
  - An unknown label in Hours, Habits, Daily, Transactions or Weekly tasks creates the setup item (recorded in `created`).
- Rows without `updatedAt` get `updatedAt = ""`. The merge in Task 16 treats an empty `updatedAt` as "incoming wins".
- Lenient input (accepted):
  - Header matching is trimmed and case-insensitive.
  - Columns may appear in any order.
  - Fully blank rows are skipped.
  - Excel date cells, `YYYY-MM-DD` text, and `DD/MM/YYYY` text are all accepted. `DD/MM/YYYY` is read using the `Preferences` locale order, falling back to day-first unless the locale is en-US.
  - Numbers stored as text with thousands separators or a currency symbol are accepted.
  - `Yes`/`TRUE`/`1`/`x` count as true.
- Strict input: `Mood` must be 1–5, `Type` must be a known value, and dates must be real calendar dates. Anything else produces an issue.

- [ ] **Step 1: Write the failing tests:**
  - `roundtrip.test`: `export → parse yields identical snapshot`. Ids and all user fields are compared. `createdAt`/`updatedAt` are ignored for grid-derived tables (timeSlots, habitLogs, moods, metricLogs, dailyBalances, journal). The fixture covers every table, multi-category halves, a transfer, an archived habit, a blank-task block, a partly paid loan, and a settled reimbursement linked to an expense.
  - `parse.test`: **(Review Focus 3)**
    - `accepts text date "2026-12-21" and Excel date cell`
    - `accepts "1,200" and " ₹1,200 " as 1200`
    - `ignores trailing blank rows`
    - `accepts reordered columns and "date" lower-case header`
    - `rejects 31/02/2026 with sheet Daily row 5 column Date`
    - `rejects mood 7 with message "Mood must be 1–5"`
    - `unknown category "Gardening" in Hours is listed in created`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: lenient, validated backup parsing`.

---

### Task 16: Merge, restore flow, reset, backup reminder

**Files:**
- Create: `src/backup/merge.ts`, `src/backup/restore.ts`, `src/pages/Settings/Data.tsx`, `src/components/layout/BackupBanner.tsx`, `src/components/backup/RestoreDialog.tsx`
- Test: `tests/unit/backup/merge.test.ts`, `tests/unit/backup/restore.test.ts`, `tests/unit/layout/backupBanner.test.tsx`, `tests/e2e/backup.spec.ts`

**Interfaces:**
- `merge(current: Snapshot, incoming: Snapshot): { result: Snapshot; summary: Record<TableName, { added; updated; unchanged }> }`
  - Rows match by `id`. For setup tables, a label match is also enough.
  - When both sides have a row, the incoming row wins if its `updatedAt` is empty or newer.
  - Rows that exist only on the current side are kept.
  - Account balances are taken from whichever `Accounts` row wins. Transactions are not re-applied, because balances are already in the backup.
- `prepareRestore(a, file: File, mode: "replace"|"merge"): Promise<{ ok: true; summary; created; apply(): Promise<void> } | { ok: false; errors: RestoreIssue[] }>`
  - `apply` calls `adapter.replaceAll(result)` once.
  - The restored settings always keep `onboarded: true`.
- `resetEverything(a)`. Runs `replaceAll(emptySnapshot())`, which sends the user back to onboarding.
- Data page:
  - "Back up now", plus the last backup date.
  - "Restore…" opens a dialog: pick a file, choose Replace or Merge, see the summary table and created items, then Apply.
  - Merge note: "Merging adds and updates; things you deleted elsewhere won't be deleted here."
  - Origin note: "The online app and the downloaded file keep separate data. Use a backup to move between them."
  - Reset: confirmation that requires typing `RESET`.
  - Import calendar and Import bank CSV buttons (wired up in Tasks 17–18).
- `BackupBanner` appears when `lastBackupAt` is null and `firstUsedAt` is at least 7 days ago, or when `lastBackupAt` is older than `backupReminderDays`. It never shows while `backupSnoozedUntil` is in the future. "Back up now" runs the export directly. "Later" sets `backupSnoozedUntil` to now + 3 days.
- Adds the "Restore from a backup instead" button to the last onboarding step (Task 7), opening `RestoreDialog`.

- [ ] **Step 1: Write the failing tests:**
  - `merge.test`:
    - `incoming newer wins`
    - `incoming empty updatedAt wins`
    - `current-only rows kept`
    - `setup label match merges instead of duplicating`
    - `summary counts`
  - `restore.test`:
    - `invalid file returns errors and writes nothing` (spy on `replaceAll` not called)
    - `replace mode keeps onboarded true`
    - `non-xlsx file returns "This isn't a Realistic Tracker backup (.xlsx)"`
  - `backupBanner.test`: `shows after 7 days with no backup`; `hidden when snoozed`; `shows when last backup older than reminder days`.
  - e2e `backup.spec`: seed data, click Back up (capture the download), Reset, Restore the downloaded file with Replace, and the data is back.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: restore with merge or replace, reset and backup reminder`.

---

### Task 17: Calendar (.ics) import

**Files:**
- Create: `src/imports/rules.ts`, `src/imports/ics.ts`, `src/components/imports/CalendarImportDialog.tsx`
- Test: `tests/unit/imports/rules.test.ts`, `tests/unit/imports/ics.test.ts`, `tests/fixtures/ics/{google.ics,outlook.ics,apple.ics}`

**Interfaces:**
- `matchRule(text: string, rules: Row<"importRules">[], source): string | undefined`. Case-insensitive substring match; the first rule by `sortOrder` wins.
- `parseIcs(text: string, range: { from: DateStr; to: DateStr }): CalEvent[]`
  - `CalEvent = { uid: string; title: string; start: Date; end: Date; allDay: boolean }`
  - Uses ical.js. It expands `RRULE`, respects `EXDATE` and `RECURRENCE-ID` overrides, converts `TZID` and UTC times to local time, and clips events to the range.
- `planCalendarImport(events, opts: { rules; existing: Row<"timeSlots">[]; overwrite: boolean; includeAllDay: boolean; manual: Record<uid, categoryId> }): { slots: Row<"timeSlots">[]; unmatched: CalEvent[]; skippedFilled: number }`
  - A half-hour is covered when the event overlaps at least 15 of its minutes.
  - Events that cross midnight split across dates.
  - With `overwrite` false, half-hours that already have any slot are skipped.
- The dialog has three steps:
  1. Pick the file and date range (default the last 30 days).
  2. Preview: matched counts per category, plus an unmatched table with a category picker per event title and "Save as rule" checkboxes.
  3. Apply in one transaction (`putMany` slots plus new rules).

- [ ] **Step 1: Write the failing tests:**
  - `rules.test`: `case-insensitive`; `first by sortOrder wins`.
  - `ics.test`:
    - `google weekly RRULE with EXDATE expands 3 of 4 weeks`
    - `outlook TZID Asia/Kolkata event 09:00–10:00 maps to local halves` (`TZ=UTC`)
    - `apple all-day event skipped by default`
    - `23:30–00:30 event fills 23:30 on day 1 and 00:00 on day 2`
    - `10-minute event covers no half; 20-minute event covers one`
    - `existing filled half skipped unless overwrite`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Lazy-import ical.js.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: calendar file import with rules and preview`.

---

### Task 18: Bank statement CSV import

**Files:**
- Create: `src/imports/bankCsv.ts`, `src/components/imports/BankImportDialog.tsx`
- Test: `tests/unit/imports/bankCsv.test.ts`, `tests/fixtures/csv/{signed.csv,debit-credit.csv,decimal-comma.csv,preamble.csv}`

**Interfaces:**
- `type BankMapping = { skipRows: number; dateColumn: string; dateFormat: "YYYY-MM-DD"|"DD/MM/YYYY"|"MM/DD/YYYY"|"DD-MM-YYYY"|"DD MMM YYYY"|"DD.MM.YYYY"; amountMode: "signed"|"debitCredit"; amountColumn?: string; debitColumn?: string; creditColumn?: string; negativeIsExpense: boolean; descriptionColumn: string; decimalSeparator: "."|"," }`
- `readCsvHeaders(text, skipRows): string[]` (papaparse, delimiter auto-detect).
- `parseAmount(raw: string, decimalSeparator): number | null`
  - Handles thousands separators, currency symbols and codes, `(45.00)` as negative, a trailing `-`, and `CR`/`DR` suffixes.
- `parseBankCsv(text, mapping): { drafts: BankRow[]; errors: { row: number; message: string }[] }`
  - `BankRow = { date; amount; type: "expense"|"income"; description; importHash }`
  - `importHash = fnv1a(date|amount|normalisedDescription|occurrenceIndex)`. `occurrenceIndex` numbers identical (date, amount, description) rows within the file: 0, 1, …
- `planBankImport(rows, existing: Row<"transactions">[], rules, accountId): { toAdd: TxDraft[]; duplicates: number }`. Skips rows whose `importHash` already exists.
- The dialog:
  - Steps: file, bank name, mapping (pre-filled from the saved `importMappings` for that bank name), account, preview (with category pickers per row and "Save as rule"), apply.
  - Apply uses `addTransaction` for each row inside one transaction, so balances update. It saves the mapping and sets `importBatchId`.

- [ ] **Step 1: Write the failing tests:**
  - `parseAmount`: `"1,234.50"→1234.5`, `"1.234,56"(",")→1234.56`, `"(45.00)"→-45`, `"₹ 300"→300`, `"120.00 DR"→-120`, `"abc"→null`.
  - `signed.csv`: `negatives become expenses`.
  - `debit-credit.csv`: `debit → expense, credit → income`.
  - `preamble.csv` with `skipRows 4`: `reads headers after preamble`.
  - `bad date row reported with row number, others imported`.
  - **(Review Focus 4)** `two identical coffee rows same day both imported`; `re-importing same file adds 0 and reports 2 duplicates`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Lazy-import papaparse.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: bank CSV import with mapping, rules and de-duplication`.

---

### Task 19: Look, dark mode, accessibility and phone pass

**Files:**
- Modify: `src/styles.css`, page and widget components as needed
- Test: `tests/e2e/a11y.spec.ts`, `tests/e2e/mobile.spec.ts`

**Interfaces:** none new.

- [ ] **Step 1: Write the failing e2e tests:**
  - `a11y.spec`: for each of the 8 pages in light and dark (seeded data), `@axe-core/playwright` reports 0 violations of `serious` or `critical` impact (including colour contrast).
  - `mobile.spec`: at the iPhone 13 viewport:
    - every page has no horizontal scroll (`scrollWidth <= clientWidth`)
    - hour-grid cells and habit buttons have bounding boxes ≥ 40×40
- [ ] **Step 2: Run** `npx playwright test a11y mobile`. Expected: FAIL wherever the pages still fall short.
- [ ] **Step 3: Fix** contrast, labels, focus rings, spacing, and layout until both pass. Keep animation to the shadcn defaults.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `style: calm theme, dark mode, accessibility and phone fixes`.

---

### Task 20: Build targets, landing page, privacy guarantees

**Files:**
- Modify: `vite.config.ts`, `package.json`, `index.html`, `src/main.tsx`
- Create: `site/index.html`, `public/icons/{icon-192.png,icon-512.png,maskable-512.png}`, `scripts/assemble-dist.mjs`
- Test: `tests/e2e/targets.spec.ts`, `tests/e2e/no-network.spec.ts`

**Interfaces:**
- `VITE_TARGET` is `"hosted"` or `"single"`.
- `npm run build:hosted`:
  - `base: "/app/"`, output `dist/app/`.
  - vite-plugin-pwa: `registerType: "autoUpdate"`, precache everything; manifest name "Realistic Tracker", `start_url: "/app/"`, `scope: "/app/"`, theme colour from `--primary`.
  - CSP `connect-src 'self'`.
- `npm run build:single`:
  - vite-plugin-singlefile, `base: "./"`, output `dist/realistic-tracker.html`.
  - No PWA. CSP `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src blob:`.
- `npm run build` = typecheck → test → both builds → `assemble-dist.mjs` (copies `site/index.html` to `dist/index.html` and writes `dist/_headers` with security headers for Cloudflare Pages).
- `main.tsx` registers the SW only when `VITE_TARGET === "hosted" && "serviceWorker" in navigator && isSecureContext`.
- Landing page:
  - Static, no JS frameworks, light/dark via CSS.
  - Content: app name; one-line pitch "Track your hours, habits, mood and money. Free. Nothing leaves your device."
  - Buttons: "Open the app" (`/app/`), "Download the file" (`/realistic-tracker.html`, `download` attribute).
  - "Install on your phone": iOS Safari → Share → Add to Home Screen; Android Chrome → ⋮ → Install app.
  - A privacy paragraph, and a "Coming soon: Excel template · Claude version" line.

- [ ] **Step 1: Write the failing e2e tests:**
  - `targets.spec`:
    - `single file opens from file:// , completes onboarding, logs an hour, survives reload`
    - `hosted build served by vite preview at /app/ works offline after first load` (`context.setOffline(true)`, reload, page renders)
    - `single-file gzipped size < 1.5 MB` (fs + zlib)
  - `no-network.spec`: for both targets, record every request through `page.on("request")` while running onboarding → day logging → backup export → reports. Assert that every request URL starts with the app's own origin, or is `file://`, `data:` or `blob:`. Zero requests to anywhere else.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the configs, landing page, icons (simple generated glyph), and the assemble script.
- [ ] **Step 4: Run** `npm run build && npx playwright test targets no-network`. Expected: PASS.
- [ ] **Step 5: Commit** `build: hosted PWA, single-file download, landing page, CSP`.

---

### Task 21: Performance check, README, release instructions

**Files:**
- Create: `scripts/seed-large.ts` (dev-only, exposed in dev builds as `window.__seedLarge()`), `README.md`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- `seedLarge(a, years = 3)` generates realistic data:
  - all 48 halves filled on 90% of days
  - 2 new receivables a month, most settled within 30 days
  - 6 habits, 3 metrics, mood on 80% of days
  - 3 transactions a day
  - daily balances, journal entries on 50% of days, and weekly tasks
- `perf.spec` (dev server, seeded): for Dashboard, Day, and Reports, the time from navigation to the page heading plus first data element visible is under 1000 ms on the CI machine. Interaction to the hour-grid popover opening is under 100 ms.
- `README.md` sections:
  - what it is
  - privacy guarantee
  - develop (`npm i`, `npm run dev`)
  - test
  - build
  - **Deploy once** (owner's steps):
    1. create a free Cloudflare account
    2. `npx wrangler pages project create realistic-tracker`
    3. `npm run build && npx wrangler pages deploy dist --project-name realistic-tracker`
    4. never rename the project
  - where to list it ($0 on Gumroad/itch.io linking to the landing page)
  - backup format (link to `docs/backup-format.md`)

- [ ] **Step 1: Write `perf.spec`.** Run it. Expected: it may FAIL and expose slow queries.
- [ ] **Step 2: Fix** any slow paths: range-bounded queries, memoised derived data, virtualised long lists in Raw tables and Journal. Re-run until PASS.
- [ ] **Step 3: Write the README.** Verify that every command in it runs (except the deploy commands, which need the owner's account).
- [ ] **Step 4: Run the full suite** `npm run build && npx playwright test`. Expected: all pass.
- [ ] **Step 5: Commit** `docs: README, release steps; perf: three-year dataset check`.
