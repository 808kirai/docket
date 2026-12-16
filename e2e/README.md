# End-to-end tests

The browser tests for the three personas (complainant, officer, advocate) and the Kiswahili home page. They run
against the web app, and the persona flows run against the hosted Supabase demo database.

## What you supply

Only one value: `DEMO_USER_PASSWORD`, the same password `make seed` already uses, in `web/.env.local`.
The rest is read from that file, and nothing is printed. The logins default to the seeded officer
`achieng@docket.example` and senior officer `kamau@docket.example`.

## Commands

Run these from the repository root (`C:\dev\docket`) in Windows PowerShell. Each line is one command.

1. Install the test runner once. The setup step imports the web app's code (the advocate reply link), and that
   code needs the web app's packages, so install those too:

   If Chrome is already installed on this machine, set `$env:E2E_CHROME_PATH` to its path first. The tests then use
   it, and the Chromium download (about 150 MB) is skipped:

   ```
   $env:E2E_CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
   ```

   Then install the packages. `npm ci` can take a long time on a slow network; `--prefer-offline --no-audit --no-fund`
   reuses what is already in the npm cache and skips the audit and funding steps:

   ```
   Set-Location web
   npm ci --prefer-offline --no-audit --no-fund
   Set-Location ../e2e
   npm ci --prefer-offline --no-audit --no-fund
   ```

   Only if `E2E_CHROME_PATH` is not set, install Chromium for Playwright:

   ```
   npx playwright install chromium
   ```

   Then, in both cases, go back to the repository root:

   ```
   Set-Location ..
   ```

2. Seed the demo with the drafted order and the reply link's case. This wipes the hosted demo database and rebuilds it:

   ```
   $env:DASHBOARD_DATA = "1"
   make seed
   Remove-Item Env:DASHBOARD_DATA
   ```

3. Run the tests:

   ```
   make e2e
   ```

   On a slow machine, run the web app as a production build instead of the dev server (the first page of a dev server
   compiles while the test waits): set `E2E_PROD=1` before `make e2e`. The build takes a few minutes once. The test wait is 15 s
   per expectation in both modes.

4. Reset the demo when you are done (the reply link and drafted order are single-use and expire, so this also clears them):

   ```
   make seed
   ```

`make` must be on your PATH. The repo's `make seed` and `make e2e` targets are the same commands CLAUDE.md lists.

## What a run does to the demo database

`make e2e` writes to the hosted demo database. Nothing is cleaned up afterwards:

- **Setup** issues a new advocate reply link for a case awaiting a reply. Links are single-use and expire.
- **Two-officer approval** records the first officer's approval and then the second officer's approval on the drafted
  order. That order is then approved and cannot be re-run. The demo is changed.

So after each `make e2e`, run step 2 above again before the next run (the PowerShell commands), or step 4 to reset.

## Run against the live site

Use this to run the persona flows against the deployed site instead of a local server. No web server starts: the
tests use the site at `E2E_BASE_URL`. Run these in Windows PowerShell from the repository root.

1. Point the tests at the site (use your Vercel address, with no trailing slash):

   ```
   $env:E2E_BASE_URL = "https://<your-site>.vercel.app"
   ```

2. Reseed the demo before the run, because the run writes to the hosted demo database:

   ```
   $env:DASHBOARD_DATA = "1"
   make seed
   ```

3. Run the tests:

   ```
   make e2e
   ```

4. Reseed again after the run, so the next person starts from a clean demo:

   ```
   $env:DASHBOARD_DATA = "1"
   make seed
   ```

The setup step runs in this checkout, not on the site. It reads the web app's secrets from the local `web/.env.local`,
and it issues the advocate reply link with `MAGIC_LINK_SECRET`. The value in `web/.env.local` must match the one set in
Vercel for the site, or the reply link the setup makes will not open on the site. Check `MAGIC_LINK_SECRET` first if the
advocate reply test fails against the live site. Never paste these values into a page, a log or a PR.

## Status

**The persona flows are run by hand against the hosted demo database, not in CI.** Hand runs have found bugs, and the
fixes are in the PRs that made them (for example #120 and #138). The last full run against the live site, on 16 December 2026, passed 24 and skipped 2 (the two demo-clock checks). The home and complainant
intake pages run without a database and have been run locally. Anything marked skip or fixme below has not been run at all.

## What runs

- **Setup** (`specs/prepare.setup.ts`) finds a case awaiting an advocate's reply and a case with a drafted order in the
  demo database, issues the reply link the same way the app does, and writes the two paths to `e2e/.state/fixtures.json`.
  That folder is gitignored. Nothing is deleted.
- **Home and complainant intake** need no database and run anywhere.
- **Officer** signs in, sees the queue, and runs the two-officer approval on the drafted order from setup.
- **Advocate** opens the reply link from setup and checks the page is there. The second test sends a reply on that case
  (admits every payment in full) and checks the reply is received. It writes to the demo: run `DASHBOARD_DATA=1 make seed`
  afterwards.
- **Complainant** files a complaint through the intake with every required answer and checks the file reference. It writes
  one case to the demo (needs `INTAKE_ID_KEY` in `web/.env.local`): run `DASHBOARD_DATA=1 make seed` afterwards.
- **Brian** (`specs/brian.spec.ts`) moves the demo clock 15 days past his last day (`DEMO_MODE=true`), has his advocate
  reply late admitting the full deposit, and records the IHADR route. The second test saves a two-instalment settlement
  (typed in the test), confirms the first payment, moves the clock past the second due date plus the grace days (the last skip runs
  the timer job once, as in DEMO_MODE), and checks the case is reopened with the missed notice. It
  changes the demo and moves its clock: run `DASHBOARD_DATA=1 make seed` afterwards.
- **Skipped, not failed** when `DEMO_USER_PASSWORD` or the fixtures are missing: the test says what is missing.

## Secrets in the reports

`e2e/test-results/` and `e2e/playwright-report/` hold traces and screenshots. They can contain the seeded password, the
reply link and the fixture paths. Both folders are gitignored. **Never upload them as CI artifacts or attach them to a
PR or issue.**

## Troubleshooting

- `Not run: ... not set`: add `DEMO_USER_PASSWORD` to `web/.env.local`.
- `No case is awaiting an advocate's reply ...` or `No case has a drafted order ...`: run step 2 above (the PowerShell commands), then step 3 again.
- Reports are in `e2e/playwright-report/` (open with `npx playwright show-report` from `e2e`).
