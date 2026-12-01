# Database

Postgres migrations, row-level security, the demo seed and their tests. Synthetic data only.

```
make test-db    # typecheck and tests; starts its own Postgres inside Node, no Docker, no keys
make seed       # wipes the hosted demo database and rebuilds it
make migrate    # applies new migrations to the hosted demo database and keeps its data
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
| officer, senior officer | Every case file; seniors also read the audit log | Case files, except status, admissions and approvals |
| commissioner | Every case file and the audit log | Nothing |
| admin | Accounts, holidays and the audit log; no case files | Holidays |
| server (`service_role`) | Everything | Everything except status, history, anything that carries an officer's name, and who is on the Roll (an advocate's `on_roll`, `practising_status` and `verification_source`: an officer confirms those) |

Nobody can delete.

## Adding a table or column

New tables and functions start with no access. A migration that adds one must:

1. turn row-level security on, and add grants and policies;
2. add the `record_audit` trigger, and list any personal columns in `app.masked_columns()`;
3. give a table that points at another table's rows its own `case_id`, and point at it with a composite foreign key `(x_id, case_id)`, so a row can't point into another case (see `ledger_lines`);
4. grant each new column on `cases` and `complainants` by name, because two of their columns are hidden. For the same reason, `select('*')` fails on those two tables: name the columns.

`tests/schema.test.ts` fails on a table without row-level security or an audit trigger. It can't tell which columns are personal.

## On Windows

If Vitest says it "failed to find the current suite", the terminal is in a path that starts with a lowercase `c:`. Run `cd C:\dev\docket` and try again.
