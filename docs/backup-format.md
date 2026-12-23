# Backup file format

The backup is an `.xlsx` workbook, `realistic-tracker-backup-YYYY-MM-DD.xlsx` (the date is the local day of the export). It is meant to be read and edited by a person in Excel, and the same sheets are the data part of the Excel template. The code that defines the layout is `src/backup/layout.ts`; the exporter is `src/backup/export.ts`. If this document and `layout.ts` disagree, `layout.ts` wins.

## Conventions

- **One header row per sheet**, with the exact header text below. Sheets are in the order listed here. Columns are matched by header text, and a sheet may be empty apart from its header.
- **Rows link by label, not by id.** A transaction's `Category` holds the money category's label ("Groceries") and `Account` holds the account's name ("HDFC Savings"). On import an unknown label creates the item. Archived items are included, so their labels still resolve.
- **`id` and `updatedAt` are optional.** Where a sheet has them they sit at the far right (`id` last, or `id, updatedAt`). Leave them blank (or delete the column) for rows you type by hand. When `id` is present the row is matched by it; otherwise by label or natural key. A row with no `updatedAt` (a blank cell, or a sheet that has no such column) counts as changed at the file's `_meta` `exportedAt`; if the file has no readable `exportedAt`, the moment it is read stands in. See "Merging" below. The file cannot grey these columns out (the spreadsheet library can't style cells), so leave them alone unless you know what you're doing.
- **Dates** (`Date`, `Due date`, `Settled`, `Week start`) are real Excel date cells shown as `yyyy-mm-dd`. They are calendar days with no time of day and no time zone: the cell holds midnight of that day, written so it is the same day in every zone.
- **Moments** (`updatedAt`, `Created`, Account history `When`, `_meta` `exportedAt`, and the timestamps in Preferences) are **ISO 8601 UTC text**, exactly as stored, such as `2026-12-21T08:00:00.123Z`. They are text on purpose: a date cell cannot carry a zone, and the merge rule compares `updatedAt` to the millisecond. If you type one by hand, use the same form (or leave it blank).
- **`createdAt` is not exported**, except as `Created` on Setup rows. On import the parser sets `createdAt` to the row's `updatedAt` cell, or to `exportedAt` when that is blank (Setup rows use `Created`, falling back to `exportedAt`).
- **Amounts and counts** are numbers, never text. A currency symbol or thousands separator in a cell makes it text.
- **Yes/no columns** (`Archived`, `Counts as sleep`, `Get back`, `Done`, ...) hold `Yes`, or are blank for no. On import, `yes`, `y`, `true`, `1`, `x` and `✓` (any case) mean yes; `no`, `n`, `false`, `0` and blank mean no; anything else is reported with its sheet, row and column.
- **Blank** means no value (`null`). An empty string and a missing value are the same thing.
- **Order** is the sort position within its list (0, 1, 2, ...). Blank means "after the others".
- **Times of day** (`Start`, `End`) and the Hours column headers are 24-hour `HH:mm` text, such as `09:30`.

### Reading dates in code

Read the workbook with `XLSX.read(data, { type: "array", cellDates: true })`. A date cell then holds UTC midnight of its calendar day. Take the day from the UTC getters, or read with `XLSX.utils.sheet_to_json(ws, { UTC: true })` and take `toISOString().slice(0, 10)`. Do **not** use the local getters or the default `sheet_to_json` conversion: they shift the day or add a time of day in zones with a DST gap at midnight (for example America/Santiago).

Moments are plain text; compare them as strings or parse them with `new Date(text)`.

## Sheets

### Preferences — `Key, Value`
One row per setting, taken from the settings record (every field except `id`): `appName`, `currency` (ISO code such as `INR`), `locale` (such as `en-IN`), `weightUnit` (`kg` or `lb`), `weekStart` (`mon` or `sun`), `clock` (`12h` or `24h`), `theme` (`light`, `dark` or `system`), `backupReminderDays`, `lastBackupAt`, `onboarded` (`Yes` or blank), `schemaVersion`, `firstUsedAt`, `backupSnoozedUntil`, `createdAt`, `updatedAt`. Timestamps are ISO 8601 UTC text. 

### Setup — `Type, Label, Color, Kind, Target, Unit, Decimals, Monthly budget, Counts as sleep, Archived, Order, Created, id, updatedAt`
One row per setup item, grouped by `Type`, each group in `Order`.

| Type | Columns used |
|---|---|
| `Time category` | Label, Color, Counts as sleep, Archived, Order |
| `Habit` | Label, Kind (`build` or `avoid`), Target (whole number, at least 1), Unit (optional), Archived, Order |
| `Metric` | Label, Unit, Decimals (0 to 6), Archived, Order |
| `Money category` | Label, Color, Kind (`expense` or `income`), Monthly budget (optional number), Archived, Order |
| `Weekly group` | Label, Color, Archived, Order |

`Color` is a CSS colour such as `#fecaca`. Columns a type doesn't use are blank. Labels are unique within a type, ignoring case and spaces. `Created` is the item's creation moment (ISO text); habit streaks count from it, so keep it. Blank means the export moment (`exportedAt`). `id` and `updatedAt` are optional.

### Accounts — `Name, Kind, Balance, Archived, Order, id, updatedAt`
`Kind` is `bank`, `cash`, `savings` or `credit_card`. `Balance` is the current balance as a number (what is owed, for a credit card). Every balance change moves `updatedAt`, which is how a merge tells which side's balance is newer. `id` and `updatedAt` are optional.

### Hours — `Date, 00:00, 00:30, ... 23:30`
49 columns: `Date`, then one column per half-hour, 48 in all. One row per day **that has any data**. A cell holds a time category's label, or several joined by ` + ` (for example `Food + Family`) when the half-hour has more than one. Several labels are written in the categories' `Order`; the order doesn't matter when importing. Blank cells are empty half-hours. A label that isn't in Setup creates a time category.

### Habits — `Date, <one column per habit>`
`Date`, then one column per habit, headed by the habit's label, in Setup `Order` (archived habits included). The cell is the count for that day (`1` = done for a simple habit; `0` is a logged zero, blank is nothing logged). On import a tick (`Yes`, `y`, `true`, `x`, `✓` or a TRUE cell) also counts as `1`, and a FALSE cell (an unticked checkbox) as blank. One row per day with any habit entry.
If a habit's label would repeat an earlier header (a habit called `Date`, say), that header gets ` (2)`, ` (3)`, ... appended so headers never repeat. Columns are matched by header text, in any order: run `habitHeaders` over the labels of the file's own Habit rows in Setup to get the expected headers (this covers the ` (2)` case). Any other header is an unknown habit label and creates a new habit.

### Daily — `Date, Mood, Balance, <one column per metric>`
Mood, daily balance and metric values, one row per day with any of them. `Mood` is a whole number 1 to 5. `Balance` is the day's balance as a number. Each metric column is headed `{label} ({unit})`, such as `Weight (kg)`, or just `{label}` when the metric has no unit, in Setup `Order`. The same de-duplication rule as Habits applies (a metric called `Mood` becomes `Mood (2)`). Metric columns are matched by header text too: map each Metric row in Setup through `metricHeader(label, unit)`, then run `metricHeaders` over those headers; any other header after `Balance` is an unknown metric and creates one (the unit is read from the trailing `(...)`).

### Transactions — `Date, Type, Amount, Category, Account, To account, Get back, Note, Import hash, Import batch, id, updatedAt`
`Type` is `expense`, `income` or `transfer`. `Amount` is a positive number. `Category` is a money category label, blank when uncategorised (and for transfers). `Account` is the account name (the source, for a transfer). `To account` is only for transfers. `Get back` is `Yes` for an expense that is owed back to you (see Owed to me). `Import hash` and `Import batch` are set on rows that came from a bank-statement import (they stop the same line being imported twice); blank otherwise. `Import hash` is the 64-bit FNV-1a hash (over UTF-8 bytes) of `{date}|{amount}|{description}|{n}`, as 16 lowercase hex characters, where the amount has 2 decimals, the description is trimmed, lowercased and has its spaces collapsed, and `n` counts identical earlier lines in the same file (0, 1, ...). Files from before this change hold 8-character hashes; they are kept as they are. `id`, `updatedAt` optional.

### Owed to me — `Date, Who, Kind, Reason, Amount, Due date, From account, Settled, Archived, Expense id, id, updatedAt`
Money other people owe you. `Kind` is `lent`, `reimbursement` or `other`. `Amount` is the full amount, positive. `Due date` and `From account` are optional. `Settled` is the day it was fully paid back (a date cell), blank while something is outstanding; the parser restores it as the start of that day in local time. `Archived` is `Yes` or blank. `Expense id` links a `reimbursement` to its transaction's `id`; blank for the others. `id`, `updatedAt` optional.

### Owed payments — `Date, Owed id, Who, Amount, Into account, Note, id`
Money received against an Owed to me row. `Owed id` is that row's `id` and is how the payment finds its debt; `Who` repeats the debtor's name for people reading the sheet. `Into account` is an account name, blank if the money wasn't put in an account. `id` optional.

### Account history — `When, Account, Action, Balance, Previous balance, id`
The log of balance changes. `When` is the moment as ISO 8601 UTC text. `Action` is `created`, `updated`, `reconciled`, `transaction`, `merge` (a merge settled the balance) or `import adjustment` (a bank import that was already counted in the balance put it back). `Balance` is the balance after, `Previous balance` the one before (blank for `created`). `id` optional.

### Tasks — `Date, Block, Start, End, Task, Done, Order, Block order, Block id, id`
The daily plan. One row per task; a block with no tasks is one row with `Task` empty. Rows sharing `Block id` belong to the same block; when `Block id` is blank, rows sharing `Date`, `Block` (its title), `Start` and `End` do. `Block order` is the block's position within its day (the block's sortOrder, not derived from `Start`). `Order` is the task's position inside its block. `Block id` and `id` (the task's id) are optional; an empty block's row has no `id`.

### Weekly tasks — `Week start, Group, Task, Done, Order, id, updatedAt`
`Week start` is the date the week begins on (Monday or Sunday, per `weekStart`). `Group` is a weekly group label. `Order` is the position within the group for that week. `id`, `updatedAt` optional.

### Journal — `Date, Text`
One row per day with an entry.

### Import rules — `Source, Keyword, Target, Order, id`
Rules for file imports. `Source` is `calendar` (an event whose title contains `Keyword` goes to the time category `Target`) or `bank` (a statement line containing `Keyword` goes to the money category `Target`). `Order` is the rule's position, oldest first. `id` is optional.

### _meta — `Key, Value`
| Key | Value |
|---|---|
| `schemaVersion` | `1`. The layout version. |
| `exportedAt` | ISO 8601 UTC text of the export moment. |
| `appVersion` | App version that wrote the file. |
| `dashboardLayout` | JSON `{"layouts": {"lg": [...], "md": [...], "sm": [...], "xs": [...]}, "hidden": [...]}`, or blank. |
| `importMappings` | JSON array of `{"id", "updatedAt", "bankName", "mapping"}`, saved bank-statement column mappings. `[]` when there are none. |

The two JSON values are written by the app and are not meant to be edited by hand.

## Merging

Restore offers Replace and Merge. Replace swaps everything for the file, and rows keep the stamps above. Merge matches rows by `id`, a setup item or account also by its label, and per-day rows by their natural key:

- A row only in the file is added; a row only here is kept. Deleting something doesn't carry across a merge.
- When both have a row, the file's row replaces the one here only if its `updatedAt` is **strictly newer**. A tie keeps what is here. Since a row with no stamp counts as changed at `exportedAt`, an edit made here after the export survives.
- **Balances follow the money.** A balance already includes every transaction, loan (`From account`) and payment (`Into account`) on its own side. For an account both sides have, the newer `Accounts` row wins, plus the effect of the money rows only the other side has: if this browser's row wins, add the file-only rows; if the file's row wins, add the rows only this browser has. A money row both sides have, even with a different amount, adds nothing: the winning row and the winning balance are kept as they are. Each account whose balance here changes gets one Account history row with Action `merge`.

## Which columns can be left out

Everything under a header named `id` or `updatedAt`; and any blank cell in a column that isn't a date, label or name. A row needs its date (or `Week start`) where the sheet has one, and its label or name, to be usable.
