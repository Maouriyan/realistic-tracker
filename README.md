# Realistic Tracker

**A calm, private tracker for your whole day.** Log your hours, habits, mood, weight or steps, money, who owes you, tasks and a journal, all in one place.

It runs in your browser and keeps everything on your device. There is no account, no sign-up, no subscription and no server.

**Try it now:** [download `realistic-tracker.html`](https://github.com/Maouriyan/realistic-tracker/releases/latest/download/realistic-tracker.html), then double-click it.

![The Realistic Tracker dashboard](docs/screenshots/dashboard.png)

---

## Contents

- [Start in one minute](#start-in-one-minute)
- [What you can track](#what-you-can-track)
- [Your data and privacy](#your-data-and-privacy)
- [Back up and move devices](#back-up-and-move-devices)
- [Prefer a spreadsheet? The Excel template](#prefer-a-spreadsheet-the-excel-template)
- [Use it inside Claude](#use-it-inside-claude)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
- [Host your own copy (optional)](#host-your-own-copy-optional)
- [For developers](#for-developers)

---

## Start in one minute

1. Download **[`realistic-tracker.html`](https://github.com/Maouriyan/realistic-tracker/releases/latest/download/realistic-tracker.html)** (it's also on the [latest release](../../releases/latest) page).
2. Save it somewhere you'll find again, such as Documents or your desktop.
3. Double-click it. It opens in your browser. Chrome, Edge, Firefox and Safari all work.
4. Pick a starting point (Working professional, Student, Freelancer, Parent or Blank) and press **Start tracking**.

That's it. The file works offline. Bookmark it, or pin the tab.

![Choosing a starting point](docs/screenshots/onboarding.png)

> **Good to know:** your entries are saved in the browser you open the file with, on that device. If you open the same file in a different browser, it starts empty there. To move between browsers or devices, use a [backup](#back-up-and-move-devices).

**On a phone?** The best way to use it on a phone is a hosted copy you can add to your Home Screen. See [Host your own copy](#host-your-own-copy-optional).

---

## What you can track

### Your day, hour by hour

Tap a half-hour slot and pick what you were doing: Sleep, Work, Deep work, Family, Exercise and so on. You can also select a range to fill several hours at once. Sleep is added up for you. On the same page you can tick habits, pick a mood, note your weight or steps, plan time blocks with tasks, and write a journal entry.

![The Day page](docs/screenshots/day.png)

### Habits, mood and numbers

- **Habits to build** (exercise, read, drink water 8 glasses) and **habits to avoid** (junk food).
- **Mood**: one tap a day, shown as a year of colour in Reports.
- **Numbers**: weight, steps, or anything else you want to follow, such as sleep score, pages read or blood pressure.

### Your week

Weekly task lists in groups you name, plus a summary of where your hours went this week.

![The Week page](docs/screenshots/week.png)

### Money

- **Accounts**: bank, cash, savings and credit cards. Balances update as you log spending, and a credit card shows what you owe.
- **Transactions**: expenses, income and transfers. Transfers between your own accounts are never counted as spending.
- **Monthly budgets** per category, with a warning when you go over.
- **Balance today**: once a day, note your total balance. The drop from yesterday shows what you really spent, including the spending you forgot to log. The ⓘ button next to it explains this.
- **Bank import**: bring in a CSV export from your bank. Rows you already have are skipped, you see the balance change before you import, and you can undo the import.

![The Money page](docs/screenshots/money.png)

### Money owed to you

Never forget who owes you.

- **Lent money**: "Sam owes me $85 for concert tickets."
- **"I'll get this back"**: mark an expense as one you'll be paid back for, such as a work trip or a bill you split. Only your own share counts as spending.
- **Partial payments**: record what's been paid so far. Due dates are optional, and overdue items show a gentle banner.

### Reports

Hours by category, habit streaks, mood over the year, weight and steps over time, balance history, spending by category and by month, and account history. The **Raw** tab lets you export any of your data as CSV.

| Hours | Spending |
| --- | --- |
| ![Hours report](docs/screenshots/reports.png) | ![Spending report](docs/screenshots/reports-spending.png) |

### And more

- **Dashboard** made to stay open on a screen all day. It fits one screen and shows the clock and year progress, what you're doing now and next, spending, balance, today's hours, mood, a daily quote, who owes you, accounts, habit streaks, this week's top tasks, a Pomodoro timer and quick notes. Use **Customize** to choose which cards show. Drag a card by its title to move it, drag its corner to resize it, or reset the layout at any time.
- **Calendar**: import a `.ics` file from Google Calendar, Outlook or Apple Calendar to fill in your hours. Rules can map event titles to categories automatically.
- **Journal**: one entry a day, searchable.
- **Light and dark mode** (follows your system, or choose one).
- **Works on phones**.

![Dashboard in dark mode](docs/screenshots/dashboard-dark.png)

| On a tablet | On a phone |
| --- | --- |
| ![Dashboard on a tablet](docs/screenshots/tablet-dashboard.png) | ![Dashboard on a phone](docs/screenshots/phone-dashboard.png) |

---

## Your data and privacy

**Your data never leaves your device.**

- Everything is saved in your browser's own storage (IndexedDB) on your device, and nowhere else.
- The app makes no network connections. The downloaded file cannot connect to anything at all, because its built-in security policy blocks every connection (`connect-src 'none'`). Automated tests check this.
- There are no analytics, ads, cookies or trackers, and no fonts or scripts from other sites.
- Nobody else can see your data, including the person who gave you this app. That also means nobody can recover it for you, so please **back up now and then**.

---

## Back up and move devices

Go to **Settings → Data → Back up now**. You get an Excel file (`.xlsx`) with all your data in it. You can open it in Excel, Numbers or Google Sheets, read it, and even edit it.

- **Restore** with **Settings → Data → Restore** and pick a backup file.
  - **Merge** combines the backup with what's already there. The newer version of each entry wins.
  - **Replace** swaps everything for the backup. It shows you what will be removed first and offers to back up before it does.
- **Move to a new device or browser**: back up on the old one, then restore on the new one.
- The app reminds you when it's been a while since your last backup. You can choose how often in Settings.

The backup layout is documented in [`docs/backup-format.md`](docs/backup-format.md).

![Settings](docs/screenshots/settings.png)

---

## Prefer a spreadsheet? The Excel template

If you'd rather keep everything in a spreadsheet, there's a free Excel version of the tracker: **[download `realistic-tracker-template.xlsx`](https://github.com/Maouriyan/realistic-tracker/raw/main/excel/realistic-tracker-template.xlsx)**.

- It has the same sheets as a backup: Hours (one row per day of 2027, one column per half-hour), Habits, Daily (mood, weight, steps), Transactions, Owed to me, Tasks, Journal and Setup.
- Pick a category from a dropdown in each half-hour, tick your habits, type your mood and add what you spend. A **Dashboard** sheet adds up your hours, sleep, spending against budgets, money owed to you, habit streaks and your mood over the last two weeks.
- It works in Excel 2016 or newer (Windows and Mac), Google Sheets and LibreOffice. There are no macros.
- The **Start here** sheet explains everything, including how to add your own categories and change the currency (it starts in USD).
- The **Examples** tab shows a few filled-in rows for every sheet you type into, with a note on what each row means. Nothing on it is counted or imported.

**See a filled-in example:** [download `realistic-tracker-example.xlsx`](https://github.com/Maouriyan/realistic-tracker/raw/main/excel/realistic-tracker-example.xlsx). It's the same workbook with two weeks of made-up data (1 to 14 January 2027), so every part of the Dashboard is filled in. To start your own, use the blank template above.

**Google Sheets:** upload the file to Google Drive and open it with Google Sheets, or use **File → Import** in Sheets.

**Move to the app whenever you like:** in the app, go to **Settings → Data → Restore** and choose the file (on first start, **Restore from a backup instead**). Everything you typed comes across. From Google Sheets, first use **File → Download → Microsoft Excel (.xlsx)**. Please don't rename the sheets or the header rows, because that's how the app reads the file.

---

## Use it inside Claude

You can also keep Realistic Tracker in your own **Claude** account, as an artifact. You paste one prompt into Claude once, and you get your own private copy of the tracker. Its data is saved in your Claude account where only you can read it, and it's there on every device where you use Claude.

Steps, and the prompt to paste: [`docs/claude-artifact.md`](docs/claude-artifact.md).

---

## Make it yours

Everything in **Settings** can be changed:

- Time categories, with names and colours, and which category counts as sleep
- Habits, with targets and units
- Numbers you track, with units and decimals
- Money categories and monthly budgets
- Weekly task groups
- Accounts
- Import rules for calendar and bank imports
- Preferences: currency, week start, 12/24-hour clock, theme and backup reminders

Items you archive are hidden but keep their history. You can bring them back from **Settings → Archived**.

---

## Questions

**Do I need to install anything?**
No. It's a single web page, so you just open it in a browser.

**Does it work offline?**
Yes, fully.

**Is there a subscription?**
No. It's yours to keep.

**I cleared my browser data and everything is gone. Can it be recovered?**
Only from a backup. Clearing site data deletes the app's storage. Keep a recent backup somewhere safe.

**Can I use it on my phone and my laptop at the same time?**
Each device keeps its own data, and there is no automatic sync, because syncing would need a server. Back up on one device and restore with **Merge** on the other.

**Why does the same file show nothing in another browser?**
Each browser keeps its own private storage. Restore a backup there.

**iPhone: is anything different?**
If you use a hosted copy, add it to your Home Screen before you start. The Home Screen app keeps its own data, separate from Safari.

**Can I edit the backup in Excel and restore it?**
Yes. Keep the column headers as they are. Rows you add or change are picked up on restore, and the app tells you about any problem before it changes anything.

---

## Host your own copy (optional)

You don't need to host anything to use the app. A hosted copy is only useful if you want to install it on a phone's Home Screen or open it from a link.

The release also includes **`realistic-tracker-site.zip`**, a ready-to-upload static site. Any free static host works:

- **Cloudflare Pages** (recommended, because it applies the included security headers): create a project, choose "Upload assets" and drop in the unzipped folder.
- **Netlify**: drag the unzipped folder onto app.netlify.com/drop.
- **GitHub Pages**: fork this repository, then turn on Settings → Pages → Source: *GitHub Actions*. The included workflow (`.github/workflows/pages.yml`) builds and publishes it on every push to `main`.

Your copy then has a landing page at `/` and the installable app at `/app/`. It is still fully private, because each visitor's data stays in their own browser.

---

## For developers

You need Node 22 or newer.

```sh
npm install
npm run dev            # http://localhost:5173
```

### Test

```sh
npm test                           # unit tests (Vitest)
npm run typecheck                  # TypeScript
npm run lint                       # ESLint
npx playwright install chromium    # once, to get the browser for the end-to-end tests
npx playwright test                # end-to-end tests, incl. accessibility, offline and three-year performance checks
```

The two tests that check the production builds (`targets` and `no-network`) run only when `dist/` exists, so run `npm run build` first to include them.

### Build

```sh
npm run build
```

This type-checks, runs the unit tests and writes everything to `dist/`:

| File | What it is |
| --- | --- |
| `dist/index.html` | the landing page |
| `dist/app/` | the hosted app (installable, works offline) |
| `dist/realistic-tracker.html` | the whole app as one downloadable file |
| `dist/_headers` | security headers for Cloudflare Pages |

To try the hosted build locally, run `npm run preview` and open http://localhost:4173/app/.

### Excel template

`excel/build_template.py` builds two files with openpyxl: the blank `excel/realistic-tracker-template.xlsx` and `excel/realistic-tracker-example.xlsx`, the same workbook filled with two weeks of made-up data (its example rows and the Dashboard's pinned date are in the script). Their data sheets follow `src/backup/layout.ts`, and `tests/unit/excel/template.test.ts` restores both committed files through the app's own code, so rebuild and commit both after changing the layout, the starter set or the examples:

```sh
python3 -m venv excel/.venv
excel/.venv/bin/pip install -r excel/requirements.txt
excel/.venv/bin/python excel/build_template.py
```

One run writes both files, byte for byte the same each time. `--sample OUT` writes a third copy with a few edge-case rows (and Today fixed at 6 Jan 2027) for checking the Dashboard; don't commit it. The data sheets must stay free of formulas, because the app reads cached cell values: formulas belong on Dashboard and the hidden Lists sheet.

### Claude artifact build

```sh
npm run build:artifact    # dist-artifact/: app.js, app.css, index.html, loader.html, PROMPT.md, package/
npm run pack:artifact     # builds, then checks what the npm package would contain (npm pack --dry-run)
npm run test:artifact     # end-to-end tests of the artifact build against a stand-in for Claude's runtime
```

- **How the build works:** the same app with a different storage adapter (`src/data/claudeDbAdapter.ts`). It saves into the artifact's `db` capability, under the viewer's private `data/users/<id>` path. `src/lib/platform.ts` holds the few other differences: file saving and wording.
- **Who it's for:** each buyer publishes `loader.html` as their own artifact (`artifact/PROMPT.md` asks Claude to do it). It loads `app.js` and `app.css` from jsDelivr, which serves them from the npm package `realistic-tracker`.
- **Publishing a new version:**
  1. Bump `version` in `package.json`.
  2. Run `npm run build:artifact`, then `cd dist-artifact/package && npm publish`.
  3. Commit the regenerated `artifact/PROMPT.md`.

  Existing copies stay on the version they were made with.

### Screenshots

```sh
npm run screenshots
```

This fills a browser with made-up demo data (`scripts/seed-demo.ts`) and saves the README images to `docs/screenshots/`.

### Deploy to Cloudflare Pages from the command line

```sh
npx wrangler pages project create realistic-tracker
npm run build && npx wrangler pages deploy dist --project-name realistic-tracker
```

Don't rename the project after people start using it. The name is part of the address, and installed apps and bookmarks depend on it.

### Dev-only helpers

In dev builds only, `window.__rt.adapter` exposes the storage layer, `window.__seedLarge()` fills three years of data for performance testing, and `window.__seedDemo()` fills the demo history. Production builds don't contain them.

### Tech

React 19, TypeScript, Vite, Tailwind, Radix UI, TanStack Router and Query, and Dexie (IndexedDB). Backups use SheetJS, and charts use Recharts.
