# Database

Postgres migrations, row-level security, the demo seed and their tests. Synthetic data only.

```
make test-db    # typecheck and tests; starts its own Postgres inside Node, no Docker, no keys
make seed       # wipes the hosted demo database and rebuilds it
make migrate    # applies new migrations to the hosted demo database and keeps its data
make timers     # runs the timer job once against the hosted project (counts only)
```

| Folder | What it holds |
| --- | --- |
| `migrations/` | SQL files, applied once each in name order. Never edit one that has been applied anywhere: add a new file |
| `lib/` | Connection, migration runner, wipe guard, demo logins |
| `seed/` | Demo people, demo dates, the rebuild |
| `scripts/` | What `make seed` and `make migrate` run |
| `tests/` | The same tests run on PGlite locally and on Postgres 17 in CI |
| `certs/` | Supabase's public root certificate, so the connection is verified |

## Changing a case's status

Only `transition_case()` does it. A direct update fails for every role, including the database owner.

```ts
await supabase.rpc('transition_case', {
  p_case_id: caseId,
  p_to: statusForRoute(route, from), // web/lib/rules
  p_route: route, // route decisions only
  p_reason: reason,
  p_rules_version: RULES_VERSION,
});
```

- The actor comes from the session. An officer's move must use the officer's own session, not the server key: the server counts as `system`, which can't set a route.
- The moves and routes are a copy of `web/lib/rules/constants.ts`. `tests/parity.test.ts` fails when they differ, so a rule change needs a new migration.
- Errors are codes to translate: `case_not_found`, `move_not_allowed`, `actor_not_allowed`, `route_required`, `route_mismatch`, `route_not_allowed`, `rules_version_required`, `R02_OFFICER_REQUIRED`, `R02_REASON_REQUIRED`.

## Who sees what

| Role | Reads | Writes |
| --- | --- | --- |
| anon | Nothing | Nothing |
| complainant | Own cases and what belongs to them, own uploads | Nothing yet (WP7) |
| advocate | Cases they have been called to answer, and the claim lines, deadlines and answers on them; never the complainant's details | Nothing yet (WP10) |
| officer, senior officer | Every case file; seniors also read the audit log | Case files, except status, admissions and approvals; the demo clock (forward only, and only when the demo seed switched it on) |
| commissioner | Every case file and the audit log | Nothing |
| admin | Accounts, holidays and the audit log; no case files | Holidays |
| server (`service_role`) | Everything | Everything except status, history, anything that carries an officer's name, and who is on the Roll (an advocate's `on_roll`, `practising_status` and `verification_source`: an officer confirms those) |

Nobody can delete.

## Timers

What runs, once an hour (`APP_SETTINGS.deadlineJobEveryMinutes`): `POST /api/cron/timers` with `Authorization: Bearer <CRON_SECRET>`. It does this, in `web/lib/timers`:

1. Works out every open or overdue advocate answer deadline, and every fee-note deadline, again with the holidays that count (`answerDeadline()` for R03, `feeNoteDeadline()` for R09; a gazetted holiday counts from its announcement date, #47). A deadline only ever moves later, and the advocate is told the new date. An overdue deadline gets a corrected last day and stays overdue; the officer is told. A fee note moves only when a counting holiday falls on its last day. Once the case has moved past overdue, nothing moves and only the officer is told.
2. Calls `run_timers()`: the reminders at the fractions in `APP_SETTINGS.reminderAtFractions` of the answer window, the overdue mark (the case becomes `overdue` through `transition_case()`), and the officer's suggestions: "investigate under s.53(4)(d)" (R03) and "the Commission may assess the fee" (R09). The officer makes every move after `overdue`. The reminders and notices are queued as rows in `notifications`; sending them is WP15.

Each event is a row in `timer_events`, unique by deadline, kind and key, and its effect happens only if that row was new, in the same transaction. So running the job twice, or two jobs at once, does everything once. `run_timers()` refuses to run unless the holidays that exist are the ones the last finished recompute used (`recompute_needed`), and nobody can add a holiday while it runs.

**The demo clock.** `timer_state` holds an offset in days. `make seed` switches it on (the seed only runs with `DEMO_MODE=true`); an officer's `skip_demo_clock(days)` moves it forward, and every skip is in the audit log. In the web server, `skipDemoClock()` also refuses unless `DEMO_MODE=true`. `DEMO_CLOCK_OFFSET_DAYS` in `.env.example` is not used. To show the timers in a demo, skip and then run the job (`runTimerJob()`, or `make timers`): a skip of about 3 days passes the second reminder, and 15 days makes Brian's case overdue.

**Setting up the hourly scheduler** (the project owner runs this once, in the Supabase SQL editor; the Supabase Cron, `pg_net` and Vault extensions must be on). Vercel's free plan runs a cron job once a day at most (its docs say an hourly schedule fails the deployment), so the schedule lives in Supabase.

```sql
-- 1. Keep the same secret as CRON_SECRET in Vercel. Type it here; do not save this line as a snippet.
select vault.create_secret('<the secret>', 'cron_secret', 'Bearer token for the timer job');

-- 2. Every hour. The job text names the secret, it does not contain it.
select cron.schedule('timers-hourly', '0 * * * *', $$
  select net.http_post(
    url := 'https://<your app>.vercel.app/api/cron/timers',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 20000
  ) as request_id;
$$);

-- To check it: the last answers (status_code 200 is a good run)
select status_code, error_msg, created from net._http_response order by created desc limit 5;
-- To stop it:
select cron.unschedule('timers-hourly');
```

`net.http_post` is asynchronous and keeps the answer for six hours (pg_net docs). The Supabase docs do not show a Vault secret inside a cron job's text, so check it once with the last query. `make timers` runs the same job from your own machine and prints counts.

## Adding a table or column

New tables and functions start with no access. A migration that adds one must:

1. turn row-level security on, and add grants and policies;
2. add the `record_audit` trigger, and list any personal columns in `app.masked_columns()`;
3. give a table that points at another table's rows its own `case_id`, and point at it with a composite foreign key `(x_id, case_id)`, so a row can't point into another case (see `ledger_lines`);
4. grant each new column on `cases` and `complainants` by name, because two of their columns are hidden. For the same reason, `select('*')` fails on those two tables: name the columns.

`tests/schema.test.ts` fails on a table without row-level security or an audit trigger. It can't tell which columns are personal.

## On Windows

If Vitest says it "failed to find the current suite", the terminal is in a path that starts with a lowercase `c:`. Run `cd C:\dev\docket` and try again.
