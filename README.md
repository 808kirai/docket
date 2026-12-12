# ACC Withheld-Funds Case Management

A prototype case management system for Kenya's Advocates Complaints Commission (ACC), for complaints about money an advocate is holding for a client.

**Synthetic data only.** Every name, number, statement and file in this repository, and in the demo, is made up. This is a hackathon prototype. It is not an official ACC service and it is not legal advice.

- Live demo (made-up data): https://docket-puce-three.vercel.app. Open it a few minutes before a demo: the document service runs on Render's free plan, which sleeps when it is quiet, and the first request after that is slow. Demo logins are given privately. They are not in this repository.
- Demo script, step by step: [docs/demo-script.md](docs/demo-script.md)
- Build plan: [docs/plan.md](docs/plan.md)
- The legal rules the code follows: [docs/legal-rules.md](docs/legal-rules.md)
- Rules for the code (for anyone, or any tool, changing it): [CLAUDE.md](CLAUDE.md)

## What the system does

A complainant describes what happened, in English or Kiswahili, and the system helps them list the facts and the documents. When they save, they get a file reference and a tracking PIN. They can check their case by USSD or by SMS.

The Commission then works the complaint:

1. **Intake.** The complaint is received and given a file reference (see R01 in [docs/legal-rules.md](docs/legal-rules.md)). The system refuses nothing itself.
2. **Evidence.** Statements (M-Pesa or bank PDFs, with a password if they have one) are checked and stored. The rows are listed for an officer to review.
3. **The money trail.** An officer ticks the rows that belong to the case and picks the direction of each payment. Claimed amounts and money that moved are shown side by side, and every figure links back to the statement row it came from.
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

Run `make seed` first, then `DASHBOARD_DATA=1 make seed` if you want the made-up dashboard cases as well. The demo uses the seeded data: Brian's case, `ACC/2026/000001`, has its notice seeded, and the staff logins use `DEMO_USER_PASSWORD`.

The step-by-step demo, with the persona, the click path, what to say and the fallback for each step, is in [docs/demo-script.md](docs/demo-script.md). It covers the intake, the statement upload and money trail, the drafts with four-eyes, the settlement and the demo clock, the magistrate complaint, the staff links and the dashboard, the suggestion button, and the web tracker and USSD.

The dates for the demo clock are in [docs/plan.md](docs/plan.md). The advocate's reply link is prepared for the demo: the officer screen does not send reply links yet.

## Architecture

The web app (`web/`) is Next.js with TypeScript. It holds the screens and the legal rules engine in `web/lib/rules/`. The document service (`docsvc/`) is FastAPI in Python: it reads statement PDFs, detects document types and checks balances. The database (`db/`) is Supabase Postgres, with row-level security on every table. The officer's writes run as the officer, so the database checks their role, and the status of a case changes only through one database function. The browser tests (`e2e/`) run against the web app.

## Known gaps

Each open pull request has a description of what it adds, how to test it by hand, and what it does not yet do. Start there. In short: the persona flows in the browser tests (`make e2e`) are run by hand against the hosted demo database, not in CI. Hand runs have found bugs, and the fixes are in their pull requests. No full pass is recorded (see [e2e/README.md](e2e/README.md)). The advocate's reply link is not yet sent from the officer screen; and the USSD and SMS channels are not run against Africa's Talking here.

## Licence

MIT. See [LICENSE](LICENSE).
