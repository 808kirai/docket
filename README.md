# ACC Withheld-Funds CMS

Hackathon prototype of a case management system for Kenya's Advocates Complaints Commission (ACC), built for withheld-funds complaints. **Synthetic data only.** Not an official ACC service and not legal advice.

- Build plan: [docs/plan.md](docs/plan.md)
- Legal rules the code follows: [docs/legal-rules.md](docs/legal-rules.md)
- Rules for coding agents: [CLAUDE.md](CLAUDE.md)

## Setup

Needs Node.js 26, Python 3.12, GNU make and gitleaks. On Windows:

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id ezwinports.make --exact
winget install --id Gitleaks.Gitleaks --exact
```

Then, from the repo root:

```
make setup    # git hook, web and db packages, docsvc virtual env
make test     # lint, typecheck and tests for web, docsvc and db, plus the secret-scan check
```

Run the apps, each in its own terminal (Ctrl+C to stop):

```
make dev-web       # http://localhost:3000
make dev-docsvc    # http://localhost:8000/health
```

The `make` commands work in any shell. Windows PowerShell 5.1 doesn't support `&&`, so when typing commands yourself there, put them on separate lines.

Copy `.env.example` to `web/.env.local` and fill in your own keys. Never commit real values.

Build the demo database on a Supabase project made for it:

```
make seed                         # demo day 2026-12-10
make seed DEMO_DATE=2026-12-14    # another demo day
```

`make seed` wipes the project's tables and rebuilds them, so it only runs with `DEMO_MODE=true`, on an empty project or one it built before. It refuses a demo day that breaks the demo script and names the next one that works. See [db/README.md](db/README.md).

## Layout

| Folder | What it holds |
| --- | --- |
| `web/` | Next.js + TypeScript app; `lib/rules/` holds the legal rules engine |
| `docsvc/` | FastAPI document service (statement parsing, document detection, OCR) |
| `db/` | Postgres migrations, row-level security, seed and their tests |
| `eval/` | Evaluation data and scripts |
| `docs/` | Plan, legal rules, compliance |
| `scripts/` | Repo checks, such as the secret-scan test |

## Licence

MIT. See [LICENSE](LICENSE).
