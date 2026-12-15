# Deploying the online demo

Three places run the system. The database stays on the hosted Supabase project.

| Part | Where | Notes |
| --- | --- | --- |
| Web app (`web/`, Next.js) | Vercel, Hobby (free) plan | Hobby is for non-commercial use. |
| Document service (`docsvc/`, FastAPI) | Render, free plan | Sleeps when idle; the first request after a sleep is slow. |
| Hourly timers | GitHub Actions (`.github/workflows/timers.yml`) | Vercel's free plan runs cron once a day only. |
| Database | Supabase (hosted, already seeded) | Migrations and the demo seed were run from `make migrate` and `make seed`. |

**Values never go in chat, in code or in tests.** You paste them into the Vercel dashboard, the Render dashboard, and
GitHub's settings. The table below gives names only.

## Where each value goes

Secret means the value is confidential: it goes only in a secret field, never in a variable that is shown.

| Name | Where | Secret? | What it is |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel | no | Supabase project URL. Built into the page, so set it before the build. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel | no (public key) | Supabase anon key. Built into the page. |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel | **yes** | Server-only key for the database. Never prefixed with `NEXT_PUBLIC_`. |
| `SUPABASE_DB_HOST`, `SUPABASE_DB_USER` | Local only (`db/`, `make migrate`) | no | Not needed on Vercel. |
| `SUPABASE_DB_PASSWORD` | Local only | **yes** | Not needed on Vercel. |
| `DOCSVC_URL` | Vercel | no | The Render service's URL, for example `https://acc-docsvc.onrender.com`. |
| `DOCSVC_SHARED_SECRET` | Vercel **and** Render | **yes** | Same value in both. Web sends it as the `X-Docsvc-Secret` header; the service refuses calls without it. |
| `INTAKE_ID_KEY` | Vercel | **yes** | 32-byte base64 key for the encrypted ID number. Read at runtime. Generate it once with `openssl rand -base64 32` and keep it. |
| `MAGIC_LINK_SECRET` | Vercel | **yes** | Signs the advocate reply links. |
| `AT_CALLBACK_SECRET` | Vercel | **yes** | At least 32 characters. It is the secret path segment of the Africa's Talking callback URLs. |
| `AT_USERNAME`, `AT_USSD_CODE` | Vercel | no | Africa's Talking account name and the USSD code. |
| `AT_API_KEY` | Vercel | **yes** | Africa's Talking API key (sandbox for the demo). |
| `CRON_SECRET` | Vercel **and** GitHub | **yes** | Bearer secret for `/api/cron/timers`. Same value in both. In GitHub it is a repository secret. |
| `TIMERS_URL` | GitHub (repository **variable**) | no | The Vercel site's address, for example `https://your-project.vercel.app`. |
| `DOCSVC_HEALTH_URL` | GitHub (repository **variable**) | no | The Render service's health address, for example `https://acc-docsvc.onrender.com/health`. Used only by the warm-up job. |
| `LLM_PROVIDER` | Vercel | no | `gemini` for the online demo. |
| `GEMINI_API_KEY` | Vercel | **yes** | Created in Google AI Studio. Paste it only into Vercel. |
| `GEMINI_MODEL` | Vercel | no | The Gemini model name, pinned by you. No model name is written in code. |
| `MANDATE_CORPUS_DIR` | Vercel | no | Leave unset. The legal-text corpus is bundled in `web/lib/mandate/corpus` and found by default. Set it only to point at another folder. |
| `DEMO_MODE` | Vercel | no | `true` on the demo deployment: the demo clock is on. |
| `DEMO_USER_PASSWORD` | Local only (`make seed`) | **yes** | The seeded logins' password. Not set on Vercel, and not shown on any page. |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | none | no | Local only. Ollama cannot be reached from Vercel, so the online demo does not use it. |
| `BACKUP_LLM_API_KEY`, `BACKUP_LLM_BASE_URL`, `BACKUP_LLM_MODEL` | Vercel, only if you use the backup provider | **yes** (key) | Not needed for the Gemini demo. |
| `PYTHON_VERSION` | Render (set in `render.yaml`) | no | `3.12.8`. |

## Where the Supabase and Vercel regions are set

- Supabase region: Supabase dashboard, your project, **Project Settings → General**.
- Vercel function region: Vercel dashboard, your project, **Settings → Functions → Function Region**. Choose the region
  nearest the Supabase project, so each request makes one short trip to the database.

## First deploy checklist (in this order)

1. **Render first, to get `DOCSVC_URL`.** New → Blueprint, pick this repository. Render reads `render.yaml`. Enter
   `DOCSVC_SHARED_SECRET` in the dashboard. Wait for `/health` to answer `{"status":"ok"}`.
2. **Vercel env.** Import this repository, set the root directory to `web`. Add every Vercel name above. Set
   `DOCSVC_URL` to the Render URL and `DOCSVC_SHARED_SECRET` to the same value as on Render.
3. **Deploy on Vercel.** Let the build finish, then open the site.
4. **Database.** Run `make migrate` first; it applies every migration up to the latest. Run `make seed` if the demo was
   reset. Seeding writes the demo logins; keep `DEMO_USER_PASSWORD` out of any page.
5. **Africa's Talking.** In the sandbox, set the USSD and SMS callback URLs to
   `https://<your-site>/api/ussd/<AT_CALLBACK_SECRET>` and `https://<your-site>/api/sms/<AT_CALLBACK_SECRET>`.
6. **GitHub.** In the repository: Settings → Secrets and variables → Actions. Add the secret `CRON_SECRET` (same value as
   Vercel) and the variable `TIMERS_URL`. Then Actions → Timers → Run workflow, to test it once.
7. **Smoke test.** Open the public home page. Save a test complaint (it gets a file reference). Sign in as staff and open a
   case; the suggestion panel should say that suggestions are unavailable if the provider is not set, not show an error.
   With the provider set, ask for a suggestion on Brian's case: it should show a suggestion.

## Keeping the document service awake

Render's free plan puts `docsvc` to sleep after about 15 quiet minutes, and the first upload after that is slow. Two
things wake it:

- **The warm-up job** (`.github/workflows/docsvc-warm.yml`) sends one GET to `/health` every 10 minutes. Set the
  repository **variable** `DOCSVC_HEALTH_URL` in GitHub: Settings → Secrets and variables → Actions → Variables. Its
  value is the Render URL followed by `/health`, for example `https://acc-docsvc.onrender.com/health`. It is not a
  secret: `/health` is public. Until it is set, the job skips quietly. One always-awake free service fits inside
  Render's 750 free hours a month. Test it once from Actions → Docsvc warm → Run workflow.
- **The case page.** When an officer opens a case, the web app sends one GET to `DOCSVC_URL/health` and does not wait
  for it, so the service starts waking before the upload. It does nothing when `DOCSVC_URL` is not set.

GitHub may delay or skip scheduled runs when it is busy, so warming is best effort: an upload after a long pause can
still be slow.

## Public-demo risks

- **The AI suggestion button** is on the staff case page only, so it needs a signed-in officer.
- **LLM spend.** Gemini bills by use. Set a budget alert in Google Cloud on the key's project; the app does not cap spend.
- **Demo logins.** They are shown to judges privately, from the submission, never on a page or in this repository.
- **`DEMO_MODE=true`** lets a signed-in officer move the demo clock. That is the intended demo behaviour, and it is off
  for any real use.
- **Indexing.** `noindex` is set on the tracker and answer pages, the staff pages carry it in their metadata, and
  `robots.txt` disallows all crawlers.
- **Free-plan limits.** Render's free service sleeps; Vercel's Hobby plan is non-commercial. Both are fine for a demo.
