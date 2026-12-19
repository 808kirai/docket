# Compliance and safeguards: facts

Written for: the team's legal reviewer and the people who will sign off the prototype.

This sheet lists what the system does, with a pointer to the code or test that proves each point. It states facts only. It names no law, section, duty or conclusion. Those belong in [docs/legal-rules.md](legal-rules.md) and in the section at the end, which is left for the legal reviewer.

The system is a prototype. It runs on synthetic data only.

## 1. Data

| Fact | Proof |
| --- | --- |
| All test and demo data is invented. The name generator says so in its header and never writes a real person, phone or ID number. | [eval/generators/names.py](../eval/generators/names.py) (header); [eval/generators/README.md](../eval/generators/README.md) |
| Hand-written test cases use invented names only. | [CLAUDE.md](../CLAUDE.md), "Data and secrets" (the rule; no test enforces it) |
| The "Synthetic data only" banner is on every page, in both languages: home, intake, tracker, the advocate's answer page, and all staff pages (sign-in, staff home, queue, case and dashboard). The built-in "page not found" screen for an unknown address does not carry it. | [web/components/site-header.tsx](../web/components/site-header.tsx) (the `banner.syntheticData` note); [web/components/home-page.tsx](../web/components/home-page.tsx); [web/components/intake-form.tsx](../web/components/intake-form.tsx); [web/components/respond-page.tsx](../web/components/respond-page.tsx); [web/app/(en)/track/page.tsx](../web/app/(en)/track/page.tsx); the staff layouts [web/app/(en)/staff/layout.tsx](../web/app/(en)/staff/layout.tsx) and [web/app/(sw)/sw/staff/layout.tsx](../web/app/(sw)/sw/staff/layout.tsx); [web/app/(en)/staff/staff-strip.test.ts](../web/app/(en)/staff/staff-strip.test.ts) |

## 2. Redaction before any model call

| Fact | Proof |
| --- | --- |
| Names, ID numbers, phone numbers, PINs and account numbers are replaced with tokens such as `[PERSON_1]` before text goes to a model. The model's answer is restored afterwards. | [web/lib/redact.ts](../web/lib/redact.ts) (header comment and `redact`); [web/lib/llm.ts](../web/lib/llm.ts) runs redaction before the call |
| A test checks that no name, ID, phone, PIN, account or e-mail from the documents reaches the prompt. | [web/lib/llm.test.ts](../web/lib/llm.test.ts) (test "never contains a name, ID, phone, PIN, account or e-mail from the documents") |
| Every model call goes through the redaction and `llm.ts` layer. No other code imports a model SDK. | [web/lib/llm-guard.test.ts](../web/lib/llm-guard.test.ts) |
| The same person keeps the same token across documents. | [web/lib/llm.test.ts](../web/lib/llm.test.ts) (test "gives several documents one numbering, so [PERSON_1] is the same person in all of them") |

### Measured redaction performance

From [eval/REPORT.md](../eval/REPORT.md). Rules and code only, no model. The independent set was made by a separate generator and never used for tuning, so it is the result to rely on. Each rate has a 95% Wilson interval.

| Set | Recall | n | 95% interval | Precision | Target | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Independent (run `redaction-20261215T162013Z`) | 91.3% | 286 | 87.4% to 94.0% | 88.1% (n = 302) | recall 99%, precision 90% | **Both missed** |
| Final (run `redaction-20261215T152158Z`) | 94.7% | 151 | 89.9% to 97.3% | 100% | recall 99% | **Missed** |
| Dev, tuned on (run `redaction-20261215T152053Z`) | 100% | 198 | 98.1% to 100% | 100% | recall 99% | Met, but tuned on |

Recall is below the 99% target on every set that was not used for tuning. On the independent set it found every phone number, ID, KRA PIN and email, and missed 24 of 135 names and 1 of 15 account numbers. Redaction is not yet good enough to rely on alone, and the gap is recorded here rather than hidden.

## 3. AI only suggests

| Fact | Proof |
| --- | --- |
| The AI never sets a case status, computes an amount, sets a deadline, rejects a complaint or decides advocate verification. Officers and code do those. | [CLAUDE.md](../CLAUDE.md), "Architecture rules"; [db/migrations/0004_transition_case.sql](../db/migrations/0004_transition_case.sql) (the only way to change status) |
| The complaint route suggestion is stored as a suggestion and never applied. A judge or magistrate case gets the rule route without asking the model. | [web/lib/mandate/case-suggest.test.ts](../web/lib/mandate/case-suggest.test.ts) (test "stored as a rule suggestion") |
| Model output must match a schema before it is used. Anything else is refused. | [web/lib/mandate/schema.ts](../web/lib/mandate/schema.ts) (`RouteSuggestionSchema`); [web/lib/mandate/suggest.ts](../web/lib/mandate/suggest.ts) (uses the schema); [web/lib/llm.ts](../web/lib/llm.ts) (the validate step); [web/lib/llm.test.ts](../web/lib/llm.test.ts) (test "puts the real values back, and checks the schema on them") |
| Text from uploaded documents is wrapped in random delimiters and treated as data. A document cannot close its own block. | [web/lib/llm.test.ts](../web/lib/llm.test.ts) (tests "puts each document between delimiters carrying a random id, and says it is data" and "a document cannot close its own block or open a new one") |

## 4. Four eyes on orders

| Fact | Proof |
| --- | --- |
| A draft order needs two different officers to approve it. The first sets `approved_by_1`, a second, different officer sets `approved_by_2` and the draft becomes approved. | [db/migrations/0014_drafts_orders.sql](../db/migrations/0014_drafts_orders.sql) (`approve_draft`; raises `already_approved_by_you` on a repeat). This is the current function. The version in 0013 is superseded. |
| The approver is always the signed-in officer. No approver id is passed in. | [db/migrations/0014_drafts_orders.sql](../db/migrations/0014_drafts_orders.sql); [db/tests/access.test.ts](../db/tests/access.test.ts) (test "an officer signs as themselves, never as someone else") |
| A test checks that two different officers are needed before a draft is approved. | [db/tests/access.test.ts](../db/tests/access.test.ts) (test "needs two different officers before a draft is approved") |

## 5. Payment confirmation is for officers only

| Fact | Proof |
| --- | --- |
| A payment on an instalment is confirmed by an officer. The database trigger refuses any other confirmation. | [db/migrations/0012_ihadr.sql](../db/migrations/0012_ihadr.sql) (trigger `confirm_payment`) |
| Tests run the confirmation as officer, senior officer, complainant, stranger and server key. A paid instalment is final. | [db/tests/settlement-confirm.test.ts](../db/tests/settlement-confirm.test.ts) |

## 6. Access by role (row-level security)

| Fact | Proof |
| --- | --- |
| Row-level security is switched on for every table in the public schema. A grant says which columns a role may touch. Both must allow an action. | [db/tests/schema.test.ts](../db/tests/schema.test.ts) (test "turns row-level security on for every table"); [db/migrations/0006_access.sql](../db/migrations/0006_access.sql) (lines 1 to 20) |
| A complainant cannot read another complainant's case, by id or by reference. | [db/tests/access.test.ts](../db/tests/access.test.ts) (test "a complainant cannot read another complainant's case") |
| An advocate never sees the complainant's name, phone or ID number. | [db/tests/access.test.ts](../db/tests/access.test.ts) (test "an advocate never sees the complainant's name, phone or ID number") |
| Officers cannot see the audit log. Admins see accounts, holidays and the audit log, and no case files. | [db/tests/access.test.ts](../db/tests/access.test.ts) (tests "officers see every case file but not the audit log" and "an admin sees accounts, holidays and the audit log") |
| Nobody can change their own role. | [db/tests/access.test.ts](../db/tests/access.test.ts) (test "nobody can change their own role") |
| The PIN hash and the encrypted ID number are closed to everyone who is signed in. | [db/tests/access.test.ts](../db/tests/access.test.ts) (test "the PIN hash and the encrypted ID number are closed to everyone signed in") |

## 7. Secrets

| Fact | Proof |
| --- | --- |
| Secrets are read from environment variables only. A CI job scans the whole git history for secrets (gitleaks, over `git` with full history). | [.github/workflows/ci.yml](../.github/workflows/ci.yml) (the gitleaks step and `fetch-depth: 0`); [CLAUDE.md](../CLAUDE.md), "Data and secrets". [web/lib/config/env-example.test.ts](../web/lib/config/env-example.test.ts) checks that the example env file lists the variables and holds no secret values. |
| The variables the app needs are listed with what each one is for. | [docs/deploy.md](deploy.md) (table of environment variables) |

## 8. Audit log

| Fact | Proof |
| --- | --- |
| Changes to a case are logged with who changed what, with the values before and after. The log names the officer behind a status move. | [db/migrations/0003_audit.sql](../db/migrations/0003_audit.sql); [db/tests/audit.test.ts](../db/tests/audit.test.ts) (tests "records who changed what" and "names the officer behind a status move") |
| The audit log keeps the override reason and the officer, which the four-eyes rule needs. | [db/tests/audit.test.ts](../db/tests/audit.test.ts) (test "keeps the override reason and the officer") |
| The audit log and case events are append-only: update, delete and truncate are refused by triggers. | [db/migrations/0003_audit.sql](../db/migrations/0003_audit.sql) (triggers `append_only` and `append_only_truncate`) |

## 9. ID numbers are encrypted

| Fact | Proof |
| --- | --- |
| The ID number is encrypted with AES-256-GCM, with a random IV for each write. The key comes from the `INTAKE_ID_KEY` environment variable and must be 32 bytes, base64. | [web/lib/intake/id-cipher.ts](../web/lib/intake/id-cipher.ts) |
| A test checks that the plain number never appears in the stored output, and that text reads back exactly. | [web/lib/intake/id-cipher.test.ts](../web/lib/intake/id-cipher.test.ts) |
| Saving an ID number with no key set is refused with a 503. | [web/app/api/intake/save/route.test.ts](../web/app/api/intake/save/route.test.ts) (test "answers not_configured (503) when the ID key is empty and an ID was given") |

## 10. Pages that carry a token: no caching, no indexing, same-origin referrer

| Fact | Proof |
| --- | --- |
| The advocate's answer page and the tracker pages send `Cache-Control: no-store`, `Referrer-Policy: same-origin` and `X-Robots-Tag: noindex, nofollow`. The answer and tracker pages also set `referrer: "same-origin"` in their page metadata. | [web/next.config.ts](../web/next.config.ts) (`ANSWER_PAGE_HEADERS`); [web/lib/referrer-policy.test.ts](../web/lib/referrer-policy.test.ts) (test "the answer and tracker headers do not send no-referrer, and keep the token off other sites"); [web/lib/track/headers.test.ts](../web/lib/track/headers.test.ts); [web/lib/advocate-link/headers.test.ts](../web/lib/advocate-link/headers.test.ts); [web/app/(en)/respond/[token]/page.tsx](../web/app/(en)/respond/[token]/page.tsx); [web/app/(en)/track/page.tsx](../web/app/(en)/track/page.tsx) |
| The whole demo asks every crawler to stay out. | [web/app/robots.ts](../web/app/robots.ts) |
| Every page sends a Content-Security-Policy: scripts, styles, images, fonts and requests from this site only, no plugins, no framing by any site, forms post only to this site. Inline scripts are allowed, because prerendered pages cannot carry a per-request nonce. | [web/lib/config/csp.ts](../web/lib/config/csp.ts); [web/lib/config/csp.test.ts](../web/lib/config/csp.test.ts); [web/lib/config/security-headers.test.ts](../web/lib/config/security-headers.test.ts) |

The referrer policy is `same-origin`. It was `no-referrer` before [#140](https://github.com/808kirai/docket/pull/140) (merged as fef862e). With `no-referrer`, Chrome sent `Origin: null` on the form POST, and Next rejected it ("Invalid Server Actions request"). The test named above records this reason. This sheet describes what `main` does.

## 11. Known gaps

- Redaction recall is 91.3% on the independent set, below the 99% target, and precision 88.1% is below 90% (section 2).
- The route suggestion is right for 30 of 40 dev cases (75%, 95% interval 59.8% to 85.8%), below the 80% target ([eval/REPORT.md](../eval/REPORT.md), run `mandate-dev-20261215T153903Z`). Seven of the ten misses were model calls that failed after one retry.
- The persona flows are run by hand against the hosted demo database, not in CI. The last full run against the live site, on 16 December 2026, passed 24 and skipped 2 (the two demo-clock checks) ([e2e/README.md](../e2e/README.md), Status).
- The SMS and USSD providers (Africa's Talking sandbox) have not been run against the system.
- The prototype uses synthetic data only. Nothing here has been tested on real case data.

## Legal mapping

Legal mapping: to be completed by the team's legal reviewer.
