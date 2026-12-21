# Realistic Tracker

A calm, private tracker for your days: the hours you spend, habits, mood, numbers like weight or steps, money, what people owe you, tasks and a journal. It is free.

Everything stays in your own browser. There is no account, no server and no sign-up.

- **Landing page:** https://realistic-tracker.pages.dev
- **Use it online:** https://realistic-tracker.pages.dev/app/ (installable as an app from the browser menu)
- **Download one file:** https://realistic-tracker.pages.dev/realistic-tracker.html (open it in a browser; it works offline)

On iPhone, add it to your Home Screen before you start: the Home Screen app keeps its own data, separate from Safari. The downloaded file also keeps its own data, separate from the online app. Use a backup (**Settings → Data**) to move between them.

## Privacy

Your data never leaves your device.

- It is saved in your browser's own storage (IndexedDB) and nowhere else.
- The app sends nothing over the network. Opened from the downloaded file it cannot, because its security policy blocks all connections (`connect-src 'none'`). The hosted app can only load its own files (`connect-src 'self'`).
- There are no analytics, no ads, no cookies, no fonts or scripts from other sites.
- Nobody, including whoever runs the website, can see, recover or delete your data. That also means nobody can restore it for you, so use **Settings → Data → Back up now** now and then. The backup is an Excel file you can read and edit yourself.

The security policy is checked by automated tests (`tests/e2e/no-network.spec.ts`).

## Develop

You need Node 22 or newer.

```sh
npm i
npm run dev
```

The dev server opens at http://localhost:5173.

In dev builds only, two helpers exist on `window` for testing: `__rt.adapter` (the storage layer) and `__seedLarge()`, which fills three years of realistic data (see `scripts/seed-large.ts`). Production builds do not contain them.

## Test

```sh
npm test                           # unit tests (Vitest)
npm run typecheck                  # TypeScript
npm run lint                       # ESLint
npx playwright install chromium    # once, to get the browser for the end-to-end tests
npx playwright test                # end-to-end tests, including the three-year performance check
```

`npx playwright test` runs the app on a dev server. The two tests that check the production builds (`targets` and `no-network`) run only when `dist/` exists, so run `npm run build` first to include them.

## Build

```sh
npm run build
```

This type-checks, runs the unit tests, and writes everything to `dist/`:

| File | What it is |
| --- | --- |
| `dist/index.html` | the landing page |
| `dist/app/` | the hosted app (installable, works offline) |
| `dist/realistic-tracker.html` | the app as one downloadable file |
| `dist/_headers` | security headers for Cloudflare Pages |

To try the hosted build locally, run `npm run preview` and open http://localhost:4173/app/. To try the single file, open `dist/realistic-tracker.html` in a browser.

## Deploy once

These are the owner's steps. The site is static, so there is nothing to run or maintain afterwards.

1. Create a free Cloudflare account.
2. Create the Pages project:
   ```sh
   npx wrangler pages project create realistic-tracker
   ```
3. Build and publish:
   ```sh
   npm run build && npx wrangler pages deploy dist --project-name realistic-tracker
   ```
4. **Never rename the project.** The project name is the address (`realistic-tracker.pages.dev`), and the download link, the installed apps and everyone's bookmarks depend on it.

To release an update, run step 3 again.

## Where to list it

List it for $0 on Gumroad and/or itch.io, with the landing page (https://realistic-tracker.pages.dev) as the link people follow. Everyone then gets the same up-to-date app, and nothing needs to be uploaded to those sites except the link.

## Backup format

The backup is an `.xlsx` workbook that people can open and edit in Excel. Its layout is described in [`docs/backup-format.md`](docs/backup-format.md).
