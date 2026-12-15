# Docket: withheld-funds complaints for the Advocates Complaints Commission

Docket is a prototype case management system for Kenya's Advocates Complaints Commission (ACC). It handles one kind of complaint: an advocate is holding money that belongs to a client.

**Synthetic data only.** Every name, number, statement and file here and in the demo is made up. This is a hackathon prototype. It is not an ACC service and it is not legal advice.

- **Live demo:** https://docket-puce-three.vercel.app. Staff logins are given privately, not in this repository. Open the site a few minutes early: the document service sleeps on Render's free plan.
- **Demo script:** [docs/demo-script.md](docs/demo-script.md)
- **Legal rules the code follows:** [docs/legal-rules.md](docs/legal-rules.md)
- **Privacy and safeguards:** [docs/compliance.md](docs/compliance.md)

## The problem

A client pays an advocate, for example for a land deal, and the advocate keeps the money. The client complains to the ACC. The Commission then needs to see where the money went, hear the advocate's side, and follow any agreement to pay it back. Done by hand, that means paper files, bank statements read line by line, and deadlines kept in diaries.

## What Docket does

1. **The complaint.** The complainant writes what happened in English or Kiswahili. They get a file reference and a tracking PIN. Every complaint is received; the system rejects nothing.
2. **The evidence.** M-Pesa and bank statement PDFs are read, and the officer ticks the rows that belong to the case. Each figure links back to its statement row.
3. **The advocate's answer.** The officer makes a private link. The advocate answers each payment line: admit it, admit part, or dispute it, with a reason.
4. **The officer decides.** The officer sets the route. Orders need two officers to approve them. Choosing "Call for an answer" starts the advocate's deadline, and issuing a fee-note order starts its 14-day deadline.
5. **Afterwards.** Reminders go out, overdue cases are flagged, and settlement instalments are tracked. A missed instalment reopens the case for an officer.
6. **Checking a case.** The complainant checks progress on the web, by USSD or by SMS.

## How the AI is used

The AI reads text and suggests. It never works out an amount, sets a deadline, changes a status, rejects a complaint or verifies an advocate. Code and officers do those things.

- Before any text reaches the model, a filter removes names, phone numbers, ID numbers and account numbers. It finds about 95% of them on our test set.
- Each suggestion shows its reasons, the law text it quotes and the facts it says are missing. A suggestion that quotes text not found in the law is not shown.
- The officer accepts or overrides each suggestion.

## Results

We report the numbers as they are. All test data is synthetic.

| Check | Result | Target | Notes |
| --- | --- | --- | --- |
| Removing personal details, dev set | 100% found (198 of 198) | 99% | Met. Precision 100%. We tuned the remover on this set, so this number is too kind. |
| Removing personal details, holdout set | 94.8% found (147 of 155) | 99% | Missed. Precision 100%. Its findings were shared while we tuned the remover earlier, so it is not a blind result. A model drafted its labels and no person reviewed them. |
| Removing personal details, final set (blind) | 94.7% found (143 of 151) | 99% | Missed. Precision 100%. 95% range: 89.9% to 97.3%. Our one blind result: we made it before this round of tuning, did not open it, and ran it once at the end. It uses the holdout's templates and name lists with a new seed. One rule from this round (an ID number after "yake", "wake", "his" or "her") matches a shape in the holdout's templates, not in the dev set, so the final set is not fully independent of the holdout. The templates set its labels and no person reviewed them. |
| Removing personal details, independent set (blind) | Current remover: 91.3% found (261 of 286), range 87.4% to 94.0%. Remover before #172: 91.3% found (261 of 286), range 87.4% to 94.0% | 99% | Missed by both. Precision 88.1% (266 of 302, range 83.9% to 91.3%) for both, below its 90% target. #172 changed nothing here: the same items were missed. Made by a separate generator, never used for tuning. 120 texts, 24 with no personal details. The templates set its labels and no person reviewed them. |
| Route suggestions, dev set | 60% right (24 of 40) | 80% | Below target. One run, so the 95% range is wide: 45% to 74%. Model: gemini-3.5-flash-lite. A model drafted the labels and we reviewed them on 8 December. It misses "refer to the Tribunal" and "advise the complainant to go to court". |
| Evidence checklist, dev set | 100% found (96 of 96) | 90% | 20 cases. |

Details, with the 95% ranges, are in [eval/REPORT.md](eval/REPORT.md). The route-suggestion runs are in pull request #163.

### What holds each result back

- **Removing personal details.** The remover is rules and code, with no trained model. On the blind final set it found every phone number, ID, KRA PIN, account and e-mail, but missed 8 of 63 names: names with no clue around them that are not on our name list. Tuning on the dev set took it to 100% but did not move the holdout (147 of 155 before and after), so the dev number says little. The final set had no run before tuning, so we cannot say how much tuning moved it. Catching more names or spaced numbers by rule starts to blank out ordinary words, prices and receipt numbers. On the independent set, made by a separate generator, it found every phone number, ID, KRA PIN and e-mail and 14 of 15 account numbers, but only 111 of 135 names (82%). It misses names in lower case or capitals, a first name on its own ("the clerk Wycliffe") and Maasai names with "ole". It also blanks out some words that are not names, so precision there is 88%. The changes in #172 did not move this set at all. No person reviewed the holdout, final or independent labels.
- **Route suggestions.** We use a small, fast model on a free plan. The free plan allowed 20 requests a day on our first model, so we could run the test only a few times. The test set is small (40 cases), and a model drafted its labels before we reviewed them. The model only sees the parts of the law it is given. It picks reconciliation too often and has never got "refer to the Tribunal" or "advise the complainant to go to court" right.
- **Evidence checklist.** The score is high, but it comes from 20 made-up cases. Real statements and documents will be messier.

## How it is built

- **Web app** (`web/`): Next.js and TypeScript. The screens, and the legal rules in `web/lib/rules/`.
- **Document service** (`docsvc/`): FastAPI in Python. It reads statement PDFs and checks balances.
- **Database** (`db/`): Supabase Postgres, with row-level security on every table. A case's status changes only through one database function, and the officer's actions run as the officer.
- **Browser tests** (`e2e/`): Playwright.

Money is kept in whole cents, never as floating-point numbers. Times are stored in UTC and shown in Nairobi time.

## Run it yourself

You need Node.js, Python 3.12, GNU make and gitleaks. On Windows PowerShell:

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id ezwinports.make --exact
winget install --id Gitleaks.Gitleaks --exact
winget install --id Python.Python.3.12 --exact
make setup
make test
```

Copy `.env.example` to `web/.env.local` and fill in your own values. Never commit a value. Then run each app in its own window:

```powershell
make dev-web       # http://localhost:3000
make dev-docsvc    # http://localhost:8000/health
```

| Command | What it does |
| --- | --- |
| `make migrate` | Applies new database migrations. |
| `make seed DEMO_DATE=2026-12-17` | Wipes the demo database and rebuilds it for that day. Add `DASHBOARD_DATA=1` for 42 more made-up cases. Demo projects only. |
| `make timers` | Runs the deadline job once. |
| `make e2e` | Runs the browser tests. See [e2e/README.md](e2e/README.md). |
| `make eval SUITE=redaction SPLIT=dev` | Runs an evaluation. The suites are `redaction`, `mandate-dev` and `checklist-dev`. |

## Known gaps

Each gap, and what holds it back:

- **Route suggestions are below target** (see Results). The officer decides every route.
- **Personal-details removal misses its 99% target** (about 95% found), and no blind final set was run (see Results).
- **No proper rate limit on the public forms, and the PIN limit counts per server.** A shared limit needs a shared store, such as Redis, which our free hosting does not include.
- **"Ask for a suggestion" on a case the rules have already answered says "stored below" but shows nothing.** It is a small bug we found late. It is not on the demo path.
- **USSD and SMS were not tested against Africa's Talking.** That needs a registered USSD code and a sandbox account set up for it, which we did not have time for. The code is unit-tested.
- **The browser tests run by hand against the live site, not in CI.** CI would need its own seeded database and staff logins. Our laptops are also slow for long browser runs. There is no recorded full run of all the browser tests.
- **Some database tests used fixed dates that have now passed.** We fix them as we find them.
- **Free hosting.** The document service sleeps when quiet, so the first upload after a pause is slow. The database and AI run on free plans with daily limits.

## Licence

MIT. See [LICENSE](LICENSE).
