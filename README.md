# ACC Withheld-Funds Case Management

A prototype case management system for Kenya's Advocates Complaints Commission (ACC), for complaints about money an advocate is holding for a client.

**Synthetic data only.** Every name, number, statement and file in this repository, and in the demo, is made up. This is a hackathon prototype. It is not an official ACC service and it is not legal advice.

- Build plan: [docs/plan.md](docs/plan.md)
- The legal rules the code follows: [docs/legal-rules.md](docs/legal-rules.md)
- Rules for the code (for anyone, or any tool, changing it): [CLAUDE.md](CLAUDE.md)

## What the system does

A complainant describes what happened, in English or Kiswahili, and the system helps them list the facts and the documents. When they save, they get a file reference and a tracking PIN. They can check their case by USSD or by SMS.

The Commission then works the complaint:

1. **Intake.** The complaint is received and given a file reference (see R01 in [docs/legal-rules.md](docs/legal-rules.md)). The system refuses nothing itself.
2. **Evidence.** *Coming (open pull request #85).* Statements (M-Pesa or bank PDFs, with a password if they have one) are checked and stored. The rows are listed for an officer to review.
3. **The money trail.** *Coming (open pull requests #85 and #88).* An officer ticks the rows that belong to the case and picks the direction of each payment. Claimed amounts and money that moved are shown side by side, and every figure links back to the statement row it came from.
4. **The advocate answers.** The advocate gets a private link to the notice and answers each payment line: admit it, admit part of it, or dispute it, with a reason.
5. **The officer decides.** An officer sets the route for the complaint. The system only suggests; the officer decides. Drafts of orders need two officers to approve them, in turn.
6. **Afterwards.** Deadlines are tracked and reminders go out. Where the Commission agrees a settlement, instalments are tracked, and a missed instalment reopens the case for an officer.

Two rules run through all of it:

- **People decide, and the AI does not.** The AI only reads text and suggests. It never works out an amount, sets a deadline, changes a status, rejects a complaint, or decides that an advocate is verified (see G1 in [docs/legal-rules.md](docs/legal-rules.md)).
- **Money is kept in whole cents.** Amounts are integers of Kenya shillings in cents, never floating-point numbers.

## Setup on Windows PowerShell

You need Node.js, Python 3.12, GNU make and gitleaks. The commands below are for Windows PowerShell 5.1. Type each one on its own line: PowerShell 5.1 does not support `&&`.

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id ezwinports.make --exact
winget install --id Gitleaks.Gitleaks --exact
```

From the repository root:

```powershell
make setup
make test
```

Copy `.env.example` to `web/.env.local` and fill in your own values. The variable names are:

- Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_HOST`, `SUPABASE_DB_USER`, `SUPABASE_DB_PASSWORD`
- The language model: `LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `BACKUP_LLM_API_KEY`, `BACKUP_LLM_BASE_URL`, `BACKUP_LLM_MODEL`
- The document service: `DOCSVC_URL`, `DOCSVC_SHARED_SECRET`
- Africa's Talking (USSD and SMS): `AT_USERNAME`, `AT_API_KEY`, `AT_USSD_CODE`, `AT_CALLBACK_SECRET`
- Other: `MAGIC_LINK_SECRET`, `INTAKE_ID_KEY`, `CRON_SECRET`, `DEMO_MODE`, `DEMO_CLOCK_OFFSET_DAYS`, `DEMO_USER_PASSWORD`

Never put a value in a file that is committed. Keep `web/.env.local` out of Git.

Run each app in its own PowerShell window (Ctrl+C stops it):

```powershell
make dev-web       # http://localhost:3000
make dev-docsvc    # http://localhost:8000/health
```

## The make commands

| Command | What it does |
| --- | --- |
| `make setup` | Installs the git hook, the web and db packages, and the document service's Python environment. |
| `make test` | Runs the checks and tests for web, docsvc and db, and the secret scan. |
| `make migrate` | Applies the database migrations to the Supabase project in `.env.local`. |
| `make seed` | Wipes the demo database and rebuilds it. Only runs with `DEMO_MODE=true`. |
| `make seed DEMO_DATE=2026-12-14` | The same, for another demo day. The seed refuses a day that breaks the demo script. |
| `make timers` | Runs the deadline job once against the hosted project, as the hourly scheduler would. |
| `make e2e` | Runs the browser tests. See [e2e/README.md](e2e/README.md) before you run them. |
| `make dev-web` / `make dev-docsvc` | Start the web app and the document service. |
| `make eval SUITE=redaction SPLIT=dev` | Runs an evaluation suite in `eval/`. The suites are `redaction`, `mandate-dev` and `checklist-dev`. The `holdout` and `test` splits are refused by `make eval`; they run only by calling `python eval/run.py` directly with `--allow-restricted`, on the user's request. CI never allows them. |

`make seed` wipes the project's tables. It is for the demo project only, never for a real one. See [db/README.md](db/README.md).

## Demo walk-through

Run `make seed` first, then `DASHBOARD_DATA=1 make seed` if you want the made-up dashboard cases as well. The demo uses the seeded data:

1. **Brian's case, `ACC/2026/000001`.** Its notice is seeded. Sign in as a staff member (the seeded logins use `DEMO_USER_PASSWORD`) and open the case to see its deadline and its reminders.
2. **Mr Odhiambo's complaint against a magistrate.** *Coming (open pull request #82).* It is flagged out of scope under R14 in [docs/legal-rules.md](docs/legal-rules.md), and it still gets a file reference. The officer confirms the redirect.
3. **The demo clock.** On the officer's queue and case pages, with `DEMO_MODE=true`, "Demo clock" moves the clock forward by 1, 3, 15 or 30 days. Every move is written to the audit log. Use it to show deadlines passing and reminders going out.
4. **Upload.** *Coming (open pull request #85).* On a case, upload a synthetic M-Pesa or bank statement, with its password if it has one. The page shows the rows and a flag. The flag is `ok`, `inconsistent` or `unchecked`, and it comes from the parser's own balance checks.
5. **Review and the money screen.** *Coming (review: open pull request #88; the money screen is not yet a pull request).* Tick the rows that belong to the case and pick a direction for each. Then open the money trail: the claim lines, the money that moved, and the source of each figure.
6. **Drafts and four-eyes.** An officer drafts an order. A second officer approves it, and it cannot be approved twice by the same person.
7. **Status by USSD or SMS.** The complainant checks their case with their file reference and PIN.

The full demo script, with the dates for the demo clock, is in [docs/plan.md](docs/plan.md). Steps marked *Coming* are in open pull requests and are not on the main branch yet; the other steps are on main.

## Architecture

The web app (`web/`) is Next.js with TypeScript. It holds the screens and the legal rules engine in `web/lib/rules/`. The document service (`docsvc/`) is FastAPI in Python: it reads statement PDFs, detects document types and checks balances. The database (`db/`) is Supabase Postgres, with row-level security on every table. The officer's writes run as the officer, so the database checks their role, and the status of a case changes only through one database function. The browser tests (`e2e/`) run against the web app.

## Known gaps

Each open pull request has a description of what it adds, how to test it by hand, and what it does not yet do. Start there. In short: the browser tests (`make e2e`) have not been run against the hosted demo project; the upload, review and money trail (open pull requests #85 and #88) have been tested only against fake storage, parser and database responses; and the USSD and SMS channels are not run against Africa's Talking here.

## Licence

MIT. See [LICENSE](LICENSE).
