# Realistic Tracker — local-first web app design

Date: 2026-12-21
Status: draft for approval
Scope: project 1 of 3 (the self-contained web app). Projects 2 (Claude artifact) and 3 (Excel template) get their own design docs later; this doc fixes the pieces they share.

## Intent

The owner built a personal life dashboard in Lovable (hourly time tracking, habits, weight, daily/weekly tasks, journal, bank accounts and expenses, reports). It was inspired by a $5 hourly-tracking Excel sheet sold through an Instagram reel. They now want to **give it away** to anyone, as a one-time release, with:

- **No servers they pay for.** Usage by others must cost them nothing.
- **No custody of anyone's data.** People will enter sensitive things (money, health, journal). The owner must never hold it, so there are no privacy-policy or data-handling questions.
- **No maintenance and no business.** Not a SaaS, not monetised, no support burden.
- **No friction for the user.** Someone who has never hosted anything should be using it within a minute, the way you'd make a copy of a spreadsheet.
- **Generic.** Nothing personal to the owner. Everything is customisable.
- **Pleasant and calm to look at.** Not flashy. "A tracker that works."

The owner will use it themselves, so the core stays close to what they use today. **This is a fresh template:** nothing is carried over from the owner's Lovable app or their data, and no migration of the owner's data is built.

## Goals

1. A web app that runs entirely in the user's browser, storing all data on their device.
2. Two ways to get it: a **hosted link** (static files, free host) and a **single downloadable HTML file**.
3. Everything in the current app keeps working, made generic, with the flaws listed below fixed.
4. A small set of additions people actually look for in trackers (mood, streaks, budgets, custom numbers).
5. File-based imports that stand in for "connectors" (calendar and bank statement).
6. Reliable backup and restore, in a format that is also the Excel template's layout.

## Non-goals

- Sync between devices or browsers. (Impossible without a server; backup/restore is the bridge.)
- Accounts, login, or multi-user.
- Live third-party connections (Google OAuth, bank APIs). They need a registered app, review and ongoing upkeep.
- Payments, licensing, or analytics.
- Translations. English UI only in v1; numbers, dates and currency follow the chosen locale.
- Habit schedules (e.g. "3× a week"). Habits are daily in v1.

## Anti-goals (failure even if it technically works)

- Any network request that carries user data. The app must work with the network off after it loads.
- Anything that needs the user to install a runtime, run a command, or make an account.
- Losing a user's data silently: a failed save nobody sees, or a browser wipe with no backup prompt ever shown.
- Anything that needs the owner to keep updating it for it to keep working (expiring keys, hosted APIs, store reviews).

## Constraints

- **Separate repository.** The current repo is connected to Lovable and syncs pushes into the owner's live app. The new app is built in a new repo (`realistic-tracker`). The Lovable app and its data are left untouched; nothing is migrated from it.
- **Works from `file://`.** The downloaded single file must run by double-clicking: no service worker, hash-based routing, all assets inlined.
- **Works on static hosting** with offline support and "Install app" (PWA) on the hosted version.
- **The hosted address must never change**, because browser data belongs to the address. My call: a free **Cloudflare Pages** project at its own subdomain, `realistic-tracker.pages.dev` (or the nearest available name; fix it before launch and never change it). It is its own origin, free, and has no renewal. Avoid a GitHub Pages project path (`user.github.io/repo`), which shares storage with the owner's other GitHub pages. Also avoid a paid custom domain as the app's address, since if it lapses, users' data is stranded. A custom domain can still be used for the landing page only.
- **Mobile-first usable.** People fill trackers on their phones. Every page must work at phone width.
- **Data volume:** must stay fast with several years of data (≈17k half-hour slots a year, plus logs).

## Approaches considered (distribution)

| Approach | Trade-off | Decision |
|---|---|---|
| A. Local-first web app (hosted static link + single-file download), data in browser storage | Keeps the full dashboard. Zero servers, zero custody. Data lives in one browser; needs backup prompts. Real rewrite of the data layer. | **Chosen, built first.** |
| B. Google Sheets / Excel template | Familiar, works on phones, zero hosting. Loses dashboard and widgets; logic becomes formulas. | **Also chosen**, as project 3, using the same layout as A's backup file. |
| C. Claude artifact | Usage billed to each viewer's own plan; can use the viewer's own Claude connectors (Calendar, Gmail) for real auto-logging. Needs a Claude account; data stored with Anthropic under the user's account. | **Also chosen**, as project 2, reusing A's app with a different storage adapter. |
| D. "Deploy your own copy" (Vercel + Supabase button) | Every user becomes a hoster. | Dropped. Brings back the friction. |
| E. Keep the hosted Supabase app open for sign-ups | It is already multi-user. | Dropped. It's the SaaS the owner doesn't want: their servers, their custody. |

Build order agreed with the owner: A → C → B.

## What the owner decided

- All three versions, in the order above.
- Generic defaults that suit everyone; users customise categories, habits and the rest.
- The change list below (genericise, fix flaws, additions, file-based connectors), approved as proposed.
- Priority on ease of use, easy install, no friction, and a calm, appealing look.

## Design

### Tech (builder's call unless noted)

Keep what the current app uses, minus the server: React 19, Vite, Tailwind 4, shadcn/Radix components, Recharts, react-grid-layout, date-fns, lucide icons, sonner toasts.

Changes:
- **Plain Vite single-page app**, not TanStack Start (no SSR, no server functions). TanStack Router can stay, with hash history.
- **Storage: IndexedDB** (e.g. via Dexie) behind a **storage adapter interface**. The interface is the seam project 2 swaps out for Claude artifact storage. All reads and writes go through it; no component touches storage directly.
- **Shape of the adapter (my call):** table-level and async: `list(table, filter?)`, `get`, `put`, `putMany`, `delete`, `replaceAll(snapshot)`, and `transaction(fn)`. Keep it coarse enough to back with a simple key-value store. An adapter that can't do true transactions must emulate `replaceAll` safely (write a full new snapshot, then switch to it).
- **Project 2 is meant to run this same app bundle** inside a Claude artifact with a different adapter. So the core app must avoid browser features an embedded page might not get, or must degrade cleanly without them: service worker, `navigator.storage.persist()`, File System Access API. The bundle should stay lean (target under ~1.5 MB gzipped for the single-file build). Artifact storage limits get checked at the start of project 2.
- Call `navigator.storage.persist()` on first run, so the browser is less likely to evict data.
- **Spreadsheet library:** the current `xlsx@0.18.5` from npm is unmaintained and has known vulnerabilities when parsing untrusted files. Use a maintained build (SheetJS current release from its own CDN tarball, or ExcelJS). Imports read files from users, so this matters.
- **Two build targets from one codebase:**
  - `hosted`: static site with service worker (offline, installable PWA).
  - `single-file`: one `.html` with everything inlined (e.g. `vite-plugin-singlefile`), no service worker.
- No network calls at runtime other than loading the app itself on the hosted build. No fonts or scripts from CDNs at runtime: bundle them.

### Data model

All records have `id` (UUID), `createdAt` and `updatedAt`. "Archived" items are hidden from pickers but kept for history.

- **settings** (single record): `appName`, `currency` (ISO code), `locale`, `weightUnit` (kg/lb), `weekStart` (Mon/Sun), `clock` (12h/24h), `theme` (light/dark/system), `backupReminderDays` (default 7), `lastBackupAt`, `onboarded`, `schemaVersion`.
- **categories** (time categories): `label`, `color`, `countsAsSleep` (bool), `sortOrder`, `archived`. Starter sets mark "Sleep" with `countsAsSleep`.
- **timeSlots**: `date`, `hour` (0–23), `half` (0/1), `categoryId`. Several categories per half-hour are allowed, as today. Unique on (date, hour, half, categoryId).
- **habits**: `label`, `kind` (`build` | `avoid`), `target` (count per day, default 1), `unit` (optional, e.g. "glasses"), `sortOrder`, `archived`.
- **habitLogs**: `date`, `habitId`, `count`. "Done" means count ≥ target for build habits. For avoid habits, the day is clean when count is 0.
- **moods**: `date`, `score` (1–5). One per day.
- **metrics** (custom numbers): `label`, `unit`, `decimals`, `sortOrder`, `archived`. Weight is seeded as a metric using `weightUnit`.
- **metricLogs**: `date`, `metricId`, `value`. One per metric per day.
- **accounts**: `name`, `kind` (`bank` | `cash` | `savings` | `credit_card`), `balance`, `sortOrder`, `archived`. Balances are stored as positive numbers. For `credit_card` the balance is **the amount owed** (a liability). All other kinds are assets.
- **receivables** (money owed to me): `who`, `kind` (`lent` | `reimbursement` | `other`), `reason`, `amount`, `date`, `dueDate` (optional), `fromAccountId` (optional, the account the money left from when lending), `transactionId` (optional, the expense being reimbursed), `settledAt` (set when fully received), `archived`.
- **receivablePayments**: `receivableId`, `date`, `amount`, `toAccountId` (optional), `note`. Partial payments allowed.
- **accountLogs**: `accountId`, `at`, `action` (created/updated/reconciled/transaction), `balance`, `previousBalance`.
- **dailyBalances**: `date`, `amount`. One per day. A quick "how much money do I have right now" snapshot. It is separate from accounts and deliberately simple (see "Daily balance check" below).
- **moneyCategories**: `label`, `kind` (expense/income), `color`, `monthlyBudget` (optional), `sortOrder`, `archived`.
- **transactions**: `date`, `amount` (positive), `type` (`expense` | `income` | `transfer`), `reimbursable` (bool, expenses only), `moneyCategoryId` (expense/income only), `accountId` (optional; the "from" account for transfers), `toAccountId` (transfers only), `note`, `importBatchId` (optional), `importHash` (optional, for de-duplication).
- **taskBlocks**: `date`, `title`, `start` (HH:mm), `end` (HH:mm), `sortOrder`.
- **dailyTasks**: `blockId`, `text`, `done`, `sortOrder`.
- **weeklyTaskGroups**: `label`, `color`, `sortOrder`, `archived`. These are editable; today they're hard-coded as coding/small/admin/big.
- **weeklyTasks**: `weekStart` (date), `groupId`, `text`, `done`, `sortOrder`.
- **journal**: `date`, `text`. Quick notes from the dashboard append to the day's entry.
- **dashboardLayout** (single record): widget positions and hidden widgets.
- **importRules**: `source` (calendar/bank), `match` (keyword, case-insensitive), `targetId` (category or money category).
- Quotes are a bundled static list (public-domain or self-written), not stored.

**Account balance behaviour (my call):**
- **Expense** on an asset account lowers its balance. Expense on a credit card raises the amount owed.
- **Income** into an asset account raises its balance. Income onto a credit card (a refund) lowers the amount owed.
- **Transfer** moves money between accounts: bank → savings, or bank → card (paying the bill, which lowers the amount owed). Transfers never count as spending or income, so budgets aren't double-counted.
- Every balance change writes an account log. Editing a balance by hand is a "reconcile" and is also logged.
- **Net worth** = sum of asset accounts + outstanding money owed to me − sum of credit card balances. The Money page shows totals per kind and net worth.
- Today expenses don't touch balances; that surprises most people.

**Money owed to me (owner's decision; details my call):** the owner forgets where money is due back to them, so this is a first-class feature, not an account type.
- Two ways in:
  - **"I lent money"**: who, amount, reason, optional due date, optional "paid from" account (lowers that account).
  - **"I'll get this back"**: a toggle on any expense (a work expense, a bill split with a flatmate). It creates a reimbursement entry linked to that expense, asking who will pay it back.
- **Recording money back**: "Record payment" on an entry, with amount, date, and optional "into" account (raises that account). Partial payments are allowed. The entry is settled when the payments reach the amount.
- **Outstanding** = amount − payments received. Neither lending nor getting money back counts as spending or income.
- **Reimbursable expenses are left out of spending and budgets.** Reports show them separately as "Waiting to be paid back" until settled. Once settled, they stay out of spending.
- **Visible where it will be noticed:**
  - a dashboard **Owed to me** widget: total outstanding, the oldest/overdue entries first, and overdue ones highlighted
  - an **Owed to me** section on the Money page with Open and Settled tabs, filterable by person
  - a gentle banner on the dashboard when something is past its due date

**Daily balance check (owner's decision; details my call):** the owner tracks one total balance per day. It answers two things: what is my balance right now, and how much did I actually spend today. That is often unclear from logged expenses alone.
- On the Day page, a "Balance today" field with an **(i) button** that explains in plain words why it exists: "Sometimes you just don't know how much is in your account. Note your total balance once a day. The drop from yesterday shows what you really spent, even the spending you forgot to log."
- A "Fill from accounts" link copies the current total of bank, cash and savings accounts into the field (money owed to you is tracked separately and not counted here), for people who keep accounts up to date. It's optional; the field works on its own.
- **Spent today (by balance)** = yesterday's balance − today's balance, using the nearest earlier day that has a balance. It is shown next to **logged expenses today**. The difference is shown as "unlogged" when positive.
- **Current balance** = the latest daily balance entered. It is shown on the dashboard with its date ("as of 21 Dec").
- Reports: a line chart of daily balance and a bar chart of daily spend by balance against logged spend.
- Income days make the balance rise. The app shows a negative "spent" as "+ received" rather than a negative spend.

**Sleep hours (my call):** "sleep for a day" is the half-hours in `countsAsSleep` categories from 18:00 the previous day to 18:00 that day. Night sleep counts towards the morning you wake up. It's shown on the Day page, as a line in Reports, and in a small dashboard line under Habit streaks.

### Pages

Same structure as today, renamed where it helps:

1. **Dashboard:** draggable widgets, as today. Clock, Now & Next (from today's task blocks), Pomodoro, Quote, Today's time strip, Spending (today, week, and month against budget), **Owed to me**, **Balance** (current daily balance with its date, and spent today by balance vs logged), Weekly top 3, Quick notes, Accounts. Add **Mood today** and **Habit streaks**. Layout saves are debounced.
2. **Day:** hourly tracker (half-hour cells, multi-select to fill a range), habits (tap, or +/− for counts), mood (5 faces), numbers (all metrics), balance today (with the (i) explanation), transactions for the day, task blocks, journal.
3. **Week:** weekly tasks by group; week summary of hours per category.
4. **Calendar:** month view; pick a day or week; each day shows a dot for mood and a mini category bar.
5. **Journal:** list and search of entries.
6. **Money:** accounts by kind with totals and net worth, **owed to me** (open and settled, by person), transactions list with filters, month budget progress per category, income vs expense this month.
7. **Reports:** hours by category (day, week, range), metric charts, habit monthly grid and streaks, **mood year-in-pixels**, daily balance and spend-by-balance, spending by category and month, account history, raw tables with CSV export.
8. **Settings:**
   - preferences
   - categories, habits, metrics, money categories, weekly groups (add, rename, recolour, reorder, archive)
   - import rules
   - **Data:** back up, restore, import calendar, import bank CSV, reset everything

### First run (onboarding)

A short three-step screen:

1. Pick a starter set: **Working professional, Student, Freelancer / side-hustler, Parent, Blank**. Each seeds time categories, habits, metrics, money categories and weekly groups.
2. Set currency, units, week start and clock. Defaults are guessed from the browser locale.
3. A one-paragraph explanation: "Your data stays in this browser on this device. Back it up now and then." Plus a button to restore from a backup file.

Starter sets contain only generic labels (e.g. Sleep, Work, Deep work, Study, Exercise, Family, Friends, Partner, Hobbies, Chores, Food, Commute/Travel, Rest, Getting ready). Nothing from the owner's own setup.

### Backup, restore and the shared file format

The backup file is also what Excel template users type into, so **it must be editable by a person** (my call).

- The **backup file is an `.xlsx` workbook**, one sheet per area, plus a `_meta` sheet (`schemaVersion`, `exportedAt`, app version).
- **Rows link by label, not by id.** For example, a transaction's Category column says "Groceries" and its Account column says "HDFC Savings". Each row may carry an `id` column at the far right (greyed, optional). On import: match by `id` if present, otherwise by label. An unknown label creates the item (a category, account, etc.) after the preview step shows it.
- **Time is a grid:** the "Hours" sheet has one row per day and 48 half-hour columns (00:00, 00:30 … 23:30). A cell holds a category label, or several separated by " + ".
- **Habits are a grid** too: one row per day, one column per habit, holding a count (1 = done for simple habits).
- **Mood, daily balance and metrics** go on a "Daily" sheet: one row per day, with columns Mood, Balance, and one per metric.
- Everything else is a plain list sheet: Transactions, Accounts, Account history, Owed to me, Owed payments, Tasks, Weekly tasks, Journal, and one Settings sheet listing categories, habits, metrics, money categories and weekly groups with their colours, kinds and targets.
- Dates are real Excel dates; amounts are numbers.
- **This same layout is the data part of the Excel template** (project 3), so a person can move between the web app, the artifact and Excel by exporting and importing.
- **Restore** offers two choices:
  - **Replace everything.**
  - **Merge**, for folding an older backup back in. It is *not* device sync. Rows match by `id` or by natural key (date + half-hour + category, date + habit, date + metric, label for setup items). On conflict the incoming row wins only if its `updatedAt` is newer; rows without `updatedAt` (typed in Excel) win. Deletions don't carry across a merge. The Data page says so.
  - Either way it shows a summary before applying.
- **Restore validates every sheet** and rejects a file with a clear message naming the sheet, row and problem. It never half-applies: the whole file is parsed and validated in memory first, then written in one storage transaction.
- **Backup reminder:** a gentle banner when `lastBackupAt` is older than `backupReminderDays`, and right after the first week of use.
- **Data does not move between the hosted link and the downloaded file** (they are different browser "origins"). The app says so in onboarding and on the Data page, and points to backup/restore as the way across.

### File-based connectors

- **Calendar import (`.ics`).** Works with exports from Google Calendar, Outlook and Apple Calendar.
  - Events map to time categories using import rules (keyword in the title becomes a category). Unmatched events can be assigned in a preview table.
  - By default it fills only empty half-hours. A toggle allows overwriting.
  - Handles time zones, all-day events (skipped by default) and recurring events within the chosen date range.
- **Bank statement import (CSV).**
  - A column-mapping step: date column and format, amount (either one signed column or separate debit/credit columns), description.
  - Pick the account. Import rules assign money categories by keyword.
  - Preview before applying. De-duplicates on (date, amount, description) using `importHash`.
  - Mappings are saved per bank name for next time.
- Neither import sends anything anywhere. Parsing happens in the browser.

### Fixes to today's flaws

- **Every write reports failure** with a toast, and keeps the user's input so they can retry. No silent `await` without checking the result.
- **Deleting a category, habit, metric, account or group archives it.** History stays. A true delete is possible from Settings with a count of affected records and a confirmation.
- **Deletes of entries** (tasks, transactions, notes) show an **Undo** toast.
- **Remove all hard-coded rupees, kg, Monday-start and 12h formatting.** Use settings plus `Intl.NumberFormat` and `Intl.DateTimeFormat`.
- **Make the two balance features clear.** Today the daily balance and the account balances sit side by side with no explanation. Keep both, but explain each: daily balance gets the (i) button, accounts get a one-line description, and the "Fill from accounts" link connects them.
- **Expenses get categories** (money categories).
- Dashboard layout saves are debounced. Today they save on every drag frame.
- Remove the owner's personal labels, the "LifeTrack" name (now "Realistic Tracker") and the Lovable-specific code (auth, Supabase, error reporting).

### Look and feel

- Calm and clean: neutral background, soft pastel category colours, one accent colour, generous spacing, clear type.
- Light and dark themes. Category colours stay readable in both.
- Built on the existing shadcn components. No heavy animation.
- Big tap targets on the hourly grid and habit checks for phone use.
- Empty states say what to do next ("Tap an hour to log what you did").

### Getting it to people (release package)

- The repo builds both targets.
- **A simple landing page** (static, same host) with:
  - "Open the app"
  - "Download the file"
  - "Install on your phone": how to add to home screen on iOS and Android
  - a short privacy line: "Nothing leaves your device"
  - later, links to the Excel template and the Claude artifact
- Optionally listed on Gumroad / itch.io at $0 linking to the same files. That's the owner's choice at release time.

### Quality bar

- **Unit tests** for the storage adapter, the balance rules, habit/streak maths, sleep-hours derivation, backup round-trip (export → import gives identical data), restore validation, and the `.ics` and CSV parsers (including messy real-world samples).
- **Browser tests** (e.g. Playwright) for onboarding, logging an hour, checking a habit, adding a transaction, back up and restore, and both build targets opening from disk and from a static server.
- **Performance:** a seeded three-year dataset loads the Dashboard, Day and Reports pages without visible lag.
- **Accessibility basics:** keyboard use of the hourly grid, labels on all inputs, sufficient contrast in both themes.

## Shared with projects 2 and 3 (fixed here)

- **Storage adapter interface**, which project 2 implements against Claude artifact storage.
- **Data model and the backup `.xlsx` layout**, which project 3's template uses as its data sheets.
- Starter sets and default labels.

## Left to the builder

- Choice of IndexedDB wrapper, PWA tooling and the single-file plugin.
- Exact component structure and file layout.
- The bundled quotes list (must be public domain or original).
- Exact palette, within "calm, pastel, one accent, light and dark".

## Naming

- Product name: **Realistic Tracker** (owner's decision). It is the default `settings.appName`; users can rename their copy.
- Download file name: `realistic-tracker.html`. Backup file name: `realistic-tracker-backup-YYYY-MM-DD.xlsx`.
