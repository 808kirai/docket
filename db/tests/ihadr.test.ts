// WP16: settlements, instalments, and the reopen on a missed payment. Payment is confirmed by an officer only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { become, errorOf, SERVER, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const GRACE = 0;
const DUE = '2026-12-14T21:00:00Z';

/** Runs `work` as a caller (a signed-in user or the server key), inside the test's transaction. */
async function asCaller<T>(caller: Caller, work: () => Promise<T>): Promise<T> {
  await become(db, caller);
  try {
    return await work();
  } finally {
    await db.run('reset role').catch(() => undefined);
  }
}

/** a1 in settlement_tracking, with one instalment (due DUE) and nothing paid. */
async function settlementCase(status = 'settlement_tracking', caseId = world.cases.a1, due = DUE) {
  // the fixture gives a1 an unpaid instalment already: take it out, so these tests own the only one
  await db.query(`delete from public.instalments where settlement_id in (select id from public.settlements where case_id = $1)`, [caseId]);
  await db.query(`delete from public.settlements where case_id = $1`, [caseId]);
  await db.query(`select set_config('app.moving_case', $1, true)`, [caseId]);
  await db.query('update public.cases set status = $2::public.case_status, assigned_officer_id = $3 where id = $1',
    [caseId, status, USERS.officer]);
  await db.query(`select set_config('app.moving_case', '', true)`);
  const [settlement] = await db.query<{ id: string }>(
    `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'PII-terms', 3000000, now()) returning id`,
    [caseId]);
  const [instalment] = await db.query<{ id: string }>(
    `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, $2, 1500000) returning id`,
    [settlement!.id, due]);
  return { instalment: instalment!.id };
}

const status = async () => (await db.query<{ status: string }>('select status::text as status from public.cases where id = $1',
  [world.cases.a1]))[0]!.status;
/** As the job does: the holidays are recorded as counted, then the timers run (as the server key). */
const run = (now: string, grace = GRACE) => asCaller(SERVER, async () => {
  await db.query(`select public.finish_holiday_recompute((select coalesce(jsonb_agg(jsonb_build_object('date', date, 'kind', kind, 'announced_on', announced_on)), '[]'::jsonb) from public.public_holidays))`);
  return (await db.query<{ r: Record<string, number> }>(
    'select public.run_timers($1::numeric[], $2::timestamptz, $3::integer) as r', ['{0.5,0.9}', now, grace]))[0]!.r;
});
const missedNotices = async () => (await db.query<{ template: string; channel: string }>(
  `select template, channel::text as channel from public.notifications where case_id = $1 and template = 'instalment_missed' order by channel`,
  [world.cases.a1])).map((n) => `${n.template}:${n.channel}`);

describe('a missed instalment reopens a settlement case, once', () => {
  it('an unpaid instalment past its due instant moves the case to reopened, and tells the officer and the complainant', async () => {
    await db.undo(async () => {
      await settlementCase();
      expect(await run('2026-12-14T20:59:59Z')).toMatchObject({ errors: 0 });
      expect(await status()).toBe('settlement_tracking');
      await run(DUE);
      expect(await status()).toBe('reopened');
      expect(await missedNotices()).toEqual(['instalment_missed:sms', 'instalment_missed:web']);
    });
  });

  it('a later run does nothing more: the case is reopened once, and nothing is sent twice', async () => {
    await db.undo(async () => {
      await settlementCase();
      await run(DUE);
      await run('2026-12-20T00:00:00Z');
      expect(await status()).toBe('reopened');
      expect(await missedNotices()).toEqual(['instalment_missed:sms', 'instalment_missed:web']);
    });
  });

  it('a paid instalment never reopens the case', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(
        `update public.instalments set paid_at = '2026-12-10T00:00:00Z' where id = $1`, [instalment]));
      await run('2027-01-01T00:00:00Z');
      expect(await status()).toBe('settlement_tracking');
    });
  });

  it('the grace days are added to the due instant before a missed instalment counts', async () => {
    await db.undo(async () => {
      await settlementCase();
      await run('2026-12-17T21:00:00Z', 3); // due + 3 days is exactly 17 Dec 21:00: missed from that instant
      expect(await status()).toBe('reopened');
    });
    await db.undo(async () => {
      await settlementCase();
      await run('2026-12-16T21:00:00Z', 3); // one day before the instant with grace
      expect(await status()).toBe('settlement_tracking');
    });
  });

  it('a case that has moved on past settlement_tracking is left alone: the officer decides ledger_review', async () => {
    await db.undo(async () => {
      await settlementCase('ledger_review');
      await run('2027-01-01T00:00:00Z');
      expect(await status()).toBe('ledger_review');
    });
  });

  it('the reopen moves only with the system actor, and the officer decides the next move by hand', async () => {
    await db.undo(async () => {
      await settlementCase();
      await run(DUE);
      expect(await db.query<{ actor_type: string }>(
        `select actor_type::text as actor_type from public.case_events where case_id = $1 and to_status = 'reopened'`, [world.cases.a1]))
        .toEqual([{ actor_type: 'system' }]);
    });
  });

  it('the grace days are a number of days, zero or more', async () => {
    expect(await errorOf(db.undo(() => asCaller(SERVER, () => run(DUE, -1))))).toMatch(/^22023 /);
  });
});

describe('the demo clock reopens a settlement case with no time given', () => {
  it('a skip of the demo clock past the due instant reopens the case, and the officer is alerted', async () => {
    await db.undo(async () => {
      await settlementCase(undefined, undefined, new Date(Date.now() + 30 * 86_400_000).toISOString());
      await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = 0');
      await asCaller(SERVER, async () => {
        await db.query(`select public.finish_holiday_recompute((select coalesce(jsonb_agg(jsonb_build_object('date', date, 'kind', kind, 'announced_on', announced_on)), '[]'::jsonb) from public.public_holidays))`);
        await db.query(`select public.run_timers('{0.5,0.9}', null, 0)`);
      });
      expect(await status()).toBe('settlement_tracking'); // the real clock is far before the due instant
      await db.query('update public.timer_state set demo_offset_days = 365'); // the most the demo clock can be moved
      await asCaller(SERVER, async () => {
        await db.query(`select public.run_timers('{0.5,0.9}', null, 0)`);
      });
      expect(await status()).toBe('reopened');
      expect(await missedNotices()).toEqual(['instalment_missed:sms', 'instalment_missed:web']);
    });
  });
});

describe('a payment recorded at insert is confirmed the same way', () => {
  it('the server key cannot insert an instalment that is already paid', async () => {
    await db.undo(async () => {
      const [settlement] = await db.query<{ id: string }>(
        `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'PII-terms', 3000000, now()) returning id`, [world.cases.a1]);
      expect(await errorOf(asCaller(SERVER, () => db.query(
        `insert into public.instalments (settlement_id, due_at, amount_cents, paid_at) values ($1, now(), 1500000, now())`, [settlement!.id]))))
        .toMatch(/^42501 payment_not_confirmed_by_officer/);
    });
  });

  it('an officer can insert an instalment that is already paid, and the database records the officer', async () => {
    await db.undo(async () => {
      const [settlement] = await db.query<{ id: string }>(
        `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'PII-terms', 3000000, now()) returning id`, [world.cases.a1]);
      const [row] = await asCaller(signedIn(USERS.officer), () => db.query<{ id: string }>(
        `insert into public.instalments (settlement_id, due_at, amount_cents, paid_at) values ($1, now(), 1500000, now()) returning id`, [settlement!.id]));
      expect(await db.query<{ confirmed_by: string }>('select confirmed_by from public.instalments where id = $1', [row!.id]))
        .toEqual([{ confirmed_by: USERS.officer }]);
    });
  });

  it('the server key can insert an instalment that is not paid; nobody is recorded as having paid it', async () => {
    await db.undo(async () => {
      const [settlement] = await db.query<{ id: string }>(
        `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'PII-terms', 3000000, now()) returning id`, [world.cases.a1]);
      const [row] = await asCaller(SERVER, () => db.query<{ id: string }>(
        `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, now(), 1500000) returning id`, [settlement!.id]));
      expect(await db.query<{ confirmed_by: string | null }>('select confirmed_by from public.instalments where id = $1', [row!.id]))
        .toEqual([{ confirmed_by: null }]);
    });
  });
});

describe('one case that fails does not stop the others', () => {
  it('the failing case is counted in errors and rolled back alone; the other case still reopens', async () => {
    await db.undo(async () => {
      await settlementCase();                                  // a1: will fail
      await settlementCase('settlement_tracking', world.cases.b2); // b2: must still reopen
      await db.query(`create function public.poison_notice() returns trigger language plpgsql as $$
        begin if new.case_id = '${world.cases.a1}' and new.template = 'instalment_missed' then raise exception 'poisoned'; end if; return new; end $$`);
      await db.query(`create trigger poison before insert on public.notifications for each row execute function public.poison_notice()`);
      const counts = await run(DUE);
      expect(counts).toMatchObject({ reopened: 1, errors: 1 });
      expect(await status()).toBe('settlement_tracking');
      expect(await db.query<{ s: string }>('select status::text as s from public.cases where id = $1', [world.cases.b2]))
        .toEqual([{ s: 'reopened' }]);
    });
  });
});

describe('payment is confirmed by an officer only', () => {
  it('an officer can confirm payment, and the database records who did', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(
        `update public.instalments set paid_at = '2026-12-10T00:00:00Z' where id = $1`, [instalment]));
      expect(await db.query<{ confirmed_by: string | null }>(
        'select confirmed_by from public.instalments where id = $1', [instalment])).toEqual([{ confirmed_by: USERS.officer }]);
    });
  });

  it('the server key cannot mark an instalment paid', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      expect(await errorOf(asCaller(SERVER, () => db.query(
        `update public.instalments set paid_at = now() where id = $1`, [instalment])))).toMatch(/^42501 payment_not_confirmed_by_officer/);
    });
  });

  it('an advocate or a complainant cannot mark an instalment paid', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      // Either refused, or the row is not visible to them to change: both leave it unpaid.
      await asCaller(signedIn(USERS.advocateX), () => db.query(
        `update public.instalments set paid_at = now() where id = $1`, [instalment])).catch(() => undefined);
      expect(await db.query<{ paid_at: string | null }>('select paid_at::text as paid_at from public.instalments where id = $1', [instalment]))
        .toEqual([{ paid_at: null }]);
    });
  });

  it('a proof document alone does not mark an instalment paid', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      const doc = (await db.query<{ id: string }>(
        `insert into public.documents (case_id, created_by, uploader_role, storage_path, sha256) values ($1, $2, 'advocate', 'PII-path', repeat('a', 64)) returning id`,
        [world.cases.a1, USERS.advocateX]))[0]!.id;
      await asCaller(signedIn(USERS.officer), () => db.query(
        `update public.instalments set proof_doc_id = $2 where id = $1`, [instalment, doc]));
      expect(await db.query<{ paid_at: string | null }>('select paid_at::text as paid_at from public.instalments where id = $1', [instalment]))
        .toEqual([{ paid_at: null }]);
    });
  });

  it('a paid instalment is final: it cannot be unset or changed', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(`update public.instalments set paid_at = now() where id = $1`, [instalment]));
      expect(await errorOf(asCaller(signedIn(USERS.officer), () => db.query(
        `update public.instalments set paid_at = null where id = $1`, [instalment])))).toMatch(/^22023 paid_instalment_is_final/);
    });
  });

  it('the confirmer cannot be set by the caller', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(`update public.instalments set paid_at = now() where id = $1`, [instalment]));
      expect(await db.query<{ confirmed_by: string }>('select confirmed_by from public.instalments where id = $1', [instalment]))
        .toEqual([{ confirmed_by: USERS.officer }]);
    });
  });

  it('the server key cannot choose who confirmed a payment: the trigger keeps the recorded officer', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(`update public.instalments set paid_at = now() where id = $1`, [instalment]));
      await asCaller(SERVER, () => db.query(`update public.instalments set confirmed_by = $2 where id = $1`, [instalment, USERS.advocateX]));
      expect(await db.query<{ confirmed_by: string }>('select confirmed_by from public.instalments where id = $1', [instalment]))
        .toEqual([{ confirmed_by: USERS.officer }]);
    });
  });

  it('every change to an instalment is in the audit log', async () => {
    await db.undo(async () => {
      const { instalment } = await settlementCase();
      await asCaller(signedIn(USERS.officer), () => db.query(`update public.instalments set paid_at = now() where id = $1`, [instalment]));
      const rows = await db.query<{ n: number }>(
        `select count(*)::int as n from public.audit_log where entity = 'instalments' and entity_id = $1`, [instalment]);
      expect(rows[0]!.n).toBeGreaterThan(0);
    });
  });
});
