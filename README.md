# ACC Withheld-Funds CMS

Hackathon prototype of a case management system for Kenya's Advocates Complaints Commission (ACC), built for withheld-funds complaints. **Synthetic data only.** Not an official ACC service and not legal advice.

- Build plan: [docs/plan.md](docs/plan.md)
- Legal rules the code follows (draft, pending sign-off): [docs/legal-rules.md](docs/legal-rules.md)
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
make setup    # git hook, web packages, docsvc virtual env
make test     # lint, typecheck and tests for web and docsvc, plus the secret-scan check
```

Run the apps, each in its own terminal (Ctrl+C to stop):

```
make dev-web       # http://localhost:3000
make dev-docsvc    # http://localhost:8000/health
```

The `make` commands work in any shell. Windows PowerShell 5.1 doesn't support `&&`, so when typing commands yourself there, put them on separate lines.

Copy `.env.example` to `web/.env.local` and fill in your own keys. Never commit real values.

## Layout

| Folder | What it holds |
| --- | --- |
| `web/` | Next.js + TypeScript app; `lib/rules/` holds the legal rules engine |
| `docsvc/` | FastAPI document service (statement parsing, document detection, OCR) |
| `eval/` | Evaluation data and scripts |
| `docs/` | Plan, legal rules, compliance |
| `scripts/` | Repo checks, such as the secret-scan test |

## Licence

MIT. See [LICENSE](LICENSE).
