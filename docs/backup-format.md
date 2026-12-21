# Backup file format

The backup is an `.xlsx` workbook, `realistic-tracker-backup-YYYY-MM-DD.xlsx` (the date is the local day of the export). It is meant to be read and edited by a person in Excel, and the same sheets are the data part of the Excel template. The code that defines the layout is `src/backup/layout.ts`; the exporter is `src/backup/export.ts`. If this document and `layout.ts` disagree, `layout.ts` wins.

## Conventions

- **One header row per sheet**, with the exact header text below. Sheets are in the order listed here. Columns are matched by header text, and a sheet may be empty apart from its header.
- **Rows link by label, not by id.** A transaction's `Category` holds the money category's label ("Groceries") and `Account` holds the account's name ("HDFC Savings"). On import an unknown label creates the item. Archived items are included, so their labels still resolve.
- **`id` and `updatedAt` are optional.** They sit at the far right of a sheet. Leave them blank (or delete the column) for rows you type by hand. When `id` is present the row is matched by it; otherwise by label or natural key. A row with no `updatedAt` always wins a merge. The file cannot grey these columns out (the spreadsheet library can't style cells), so leave them alone unless you know what you're doing.
- **Dates** are real Excel date cells (shown as `yyyy-mm-dd`). Time-stamped columns (`When`, `updatedAt`) are date cells with a time of day. Dates are calendar days with no time zone.
- **Amounts and counts** are numbers, never text. A currency symbol or thousands separator in a cell makes it text.
- **Yes/no columns** (`Archived`, `Counts as sleep`, `Get back`, `Done`, ...) hold `Yes`, or are blank for no.
- **Blank** means no value (`null`). An empty string and a missing value are the same thing.
- **Order** is the sort position within its list (0, 1, 2, ...). Blank means "after the others".
- **Times of day** (`Start`, `End`) and the Hours column headers are 24-hour `HH:mm` text, such as `09:30`.

### Reading dates in code

SheetJS keeps a date cell's value as the wall-clock time read as UTC, so `cell.v` shifts by the local UTC offset when read with `cellDates: true`. Read sheets with `XLSX.utils.sheet_to_json(ws, { cellDates: true })` (which corrects for this), or use the `getUTC*` getters on the raw value. Do not mix the two.

## Sheets

### Preferences — `Key, Value`
One row per setting, taken from the settings record (every field except `id`): `appName`, `currency` (ISO code such as `INR`), `locale` (such as `en-IN`), `weightUnit` (`kg` or `lb`), `weekStart` (`mon` or `sun`), `clock` (`12h` or `24h`), `theme` (`light`, `dark` or `system`), `backupReminderDays`, `lastBackupAt`, `onboarded` (`Yes` or blank), `schemaVersion`, `firstUsedAt`, `backupSnoozedUntil`, `createdAt`, `updatedAt`. Timestamps are ISO 8601 text. 

### Setup — `Type, Label, Color, Kind, Target, Unit, Decimals, Monthly budget, Counts as sleep, Archived, Order, id`
One row per setup item, grouped by `Type`, each group in `Order`.

| Type | Columns used |
|---|---|
| `Time category` | Label, Color, Counts as sleep, Archived, Order |
| `Habit` | Label, Kind (`build` or `avoid`), Target (whole number, at least 1), Unit (optional), Archived, Order |
| `Metric` | Label, Unit, Decimals (0 to 6), Archived, Order |
| `Money category` | Label, Color, Kind (`expense` or `income`), Monthly budget (optional number), Archived, Order |
| `Weekly group` | Label, Color, Archived, Order |

`Color` is a CSS colour such as `#fecaca`. Columns a type doesn't use are blank. Labels are unique within a type, ignoring case and spaces. `id` is optional.

### Accounts — `Name, Kind, Balance, Archived, Order, id`
`Kind` is `bank`, `cash`, `savings` or `credit_card`. `Balance` is the current balance as a number (what is owed, for a credit card). `id` is optional.

### Hours — `Date, 00:00, 00:30, ... 23:30`
49 columns: `Date`, then one column per half-hour, 48 in all. One row per day **that has any data**. A cell holds a time category's label, or several joined by ` + ` (for example `Food + Family`) when the half-hour has more than one. Several labels are written in the categories' `Order`; the order doesn't matter when importing. Blank cells are empty half-hours. A label that isn't in Setup creates a time category.

### Habits — `Date, <one column per habit>`
`Date`, then one column per habit, headed by the habit's label, in Setup `Order` (archived habits included). The cell is the count for that day (`1` = done for a simple habit; `0` is a logged zero, blank is nothing logged). One row per day with any habit entry.
If a habit's label would repeat an earlier header (a habit called `Date`, say), that header gets ` (2)`, ` (3)`, ... appended so headers never repeat. Treat the habit columns as positional: the n-th habit column after `Date` is the n-th habit in Setup order.

### Daily — `Date, Mood, Balance, <one column per metric>`
Mood, daily balance and metric values, one row per day with any of them. `Mood` is a whole number 1 to 5. `Balance` is the day's balance as a number. Each metric column is headed `{label} ({unit})`, such as `Weight (kg)`, or just `{label}` when the metric has no unit, in Setup `Order`. The same de-duplication rule as Habits applies (a metric called `Mood` becomes `Mood (2)`), and the metric columns are positional too.

### Transactions — `Date, Type, Amount, Category, Account, To account, Get back, Note, id, updatedAt`
`Type` is `expense`, `income` or `transfer`. `Amount` is a positive number. `Category` is a money category label, blank when uncategorised (and for transfers). `Account` is the account name (the source, for a transfer). `To account` is only for transfers. `Get back` is `Yes` for an expense that is owed back to you (see Owed to me). `id`, `updatedAt` optional.

### Owed to me — `Date, Who, Kind, Reason, Amount, Due date, From account, Settled, Expense id, id, updatedAt`
Money other people owe you. `Kind` is `lent`, `reimbursement` or `other`. `Amount` is the full amount, positive. `Due date` and `From account` are optional. `Settled` is the day it was fully paid back, blank while something is outstanding. `Expense id` links a `reimbursement` to its transaction's `id`; blank for the others. `id`, `updatedAt` optional.
The archived flag isn't written to this sheet.

### Owed payments — `Date, Owed id, Who, Amount, Into account, Note, id`
Money received against an Owed to me row. `Owed id` is that row's `id` and is how the payment finds its debt; `Who` repeats the debtor's name for people reading the sheet. `Into account` is an account name, blank if the money wasn't put in an account. `id` optional.

### Account history — `When, Account, Action, Balance, Previous balance, id`
The log of balance changes. `When` is a date with a time. `Action` is `created`, `updated`, `reconciled` or `transaction`. `Balance` is the balance after, `Previous balance` the one before (blank for `created`). `id` optional.

### Tasks — `Date, Block, Start, End, Task, Done, Order, id`
The daily plan. One row per task; a block with no tasks is one row with `Task` empty. A block is identified by `Date`, `Block` (its title), `Start` and `End`; rows sharing those four belong to the same block, and block order follows `Start`. `Order` is the task's position inside its block. `id` is the task's id and is optional. The block's own id is not written.

### Weekly tasks — `Week start, Group, Task, Done, Order, id, updatedAt`
`Week start` is the date the week begins on (Monday or Sunday, per `weekStart`). `Group` is a weekly group label. `Order` is the position within the group for that week. `id`, `updatedAt` optional.

### Journal — `Date, Text`
One row per day with an entry.

### Import rules — `Source, Keyword, Target, Order`
Rules for file imports. `Source` is `calendar` (an event whose title contains `Keyword` goes to the time category `Target`) or `bank` (a statement line containing `Keyword` goes to the money category `Target`). `Order` is the rule's position, oldest first.

### _meta — `Key, Value`
| Key | Value |
|---|---|
| `schemaVersion` | `1`. The layout version. |
| `exportedAt` | ISO 8601 timestamp of the export. |
| `appVersion` | App version that wrote the file. |
| `dashboardLayout` | JSON `{"layouts": {"lg": [...], "md": [...], "sm": [...], "xs": [...]}, "hidden": [...]}`, or blank. |
| `importMappings` | JSON array of `{"id", "updatedAt", "bankName", "mapping"}`, saved bank-statement column mappings. `[]` when there are none. |

The two JSON values are written by the app and are not meant to be edited by hand.

## Which columns can be left out

Everything under a header named `id` or `updatedAt`; and any blank cell in a column that isn't a date, label or name. A row needs its date (or `Week start`) where the sheet has one, and its label or name, to be usable.
