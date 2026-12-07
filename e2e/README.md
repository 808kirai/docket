# End-to-end tests

The browser tests for the three personas (complainant, officer, advocate) and the Kiswahili home page. They run
against the web app, and the persona flows run against the hosted Supabase demo database.

## What you supply

Only one value: `DEMO_USER_PASSWORD`, the same password `make seed` already uses, in `web/.env.local`.
The rest is read from that file, and nothing is printed. The logins default to the seeded officer
`achieng@docket.example` and senior officer `kamau@docket.example`.

## Commands

Run these from the repository root (`C:\dev\docket`) in Windows PowerShell. Each line is one command.

1. Install the test runner once:

   ```
   Set-Location e2e
   npm ci
   npx playwright install chromium
   Set-Location ..
   ```

   If Chromium cannot be downloaded, set `$env:E2E_CHROME_PATH` to the path of a local Chrome instead of running the install.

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

4. Reset the demo when you are done (the reply link and drafted order are single-use and expire, so this also clears them):

   ```
   make seed
   ```

`make` must be on your PATH. The repo's `make seed` and `make e2e` targets are the same commands CLAUDE.md lists.

## What runs

- **Setup** (`specs/prepare.setup.ts`) finds a case awaiting an advocate's reply and a case with a drafted order in the
  demo database, issues the reply link the same way the app does, and writes the two paths to `e2e/.state/fixtures.json`.
  That folder is gitignored. Nothing is deleted.
- **Home and complainant intake** need no database and run anywhere.
- **Officer and advocate** sign in or open the link. The two-officer approval uses the drafted order from setup.
- **Skipped, not failed** when `DEMO_USER_PASSWORD` or the fixtures are missing: the test says what is missing.
- **Marked `fixme`** while the work they depend on is not merged: the complainant save step (WP13), the advocate reply
  submit (WP10), and Brian's settlement flows (WP10 and WP12).

## Troubleshooting

- `Not run: ... not set`: add `DEMO_USER_PASSWORD` to `web/.env.local`.
- `No case is awaiting an advocate's reply ...` or `No case has a drafted order ...`: run `DASHBOARD_DATA=1 make seed`, then `make e2e` again.
- Reports are in `e2e/playwright-report/` (open with `npx playwright show-report` from `e2e`).
