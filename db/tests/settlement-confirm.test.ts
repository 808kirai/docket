// Confirming an instalment's payment (migration 0012): only a signed-in officer can set paid_at, the database records
// who confirmed it, and a paid instalment is final. The server key and a complainant cannot confirm.
// Each caller gets its own unpaid instalment, so an earlier confirmation cannot make a later check pass by accident.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, STRANGER, USERS, type World } from './fixture';
import { become, errorOf, SERVER, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
const instalments: Record<'officer' | 'senior' | 'complainant' | 'stranger' | 'server' | 'final', string> = {
  officer: '', senior: '', complainant: '', stranger: '', server: '', final: '',
};

beforeAll(async () => {
  db = await startDb();
  world = await buildWorld(db);
  // A settlement on a1, made as the owner (the officer's agreed terms are not under test here).
  const [settlement] = await db.query<{ id: string }>(
    `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'Instalments', 6000000, now()) returning id`,
    [world.cases.a1]);
  for (const key of Object.keys(instalments) as (keyof typeof instalments)[]) {
    const [row] = await db.query<{ id: string }>(
      `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, now() + interval '1 day', 1000000) returning id`,
      [settlement!.id]);
    instalments[key] = row!.id;
  }
});
afterAll(() => db.close());

/** An attempt to confirm one instalment as `caller`, in a transaction that is always undone. */
const confirm = (caller: Caller, id: string) => db.tryAs<{ paid_at: string | null; confirmed_by: string | null }>(caller,
  'update public.instalments set paid_at = now() where id = $1 and paid_at is null returning paid_at, confirmed_by', [id]);

describe('confirming a payment', () => {
  it('a signed-in officer confirms it, and the database records that officer as the one who confirmed', async () => {
    const [row] = await confirm(signedIn(USERS.officer), instalments.officer);
    expect(row?.paid_at).not.toBeNull();
    expect(row?.confirmed_by).toBe(USERS.officer);
  });

  it('a senior officer confirms it too, and is recorded', async () => {
    const [row] = await confirm(signedIn(USERS.senior), instalments.senior);
    expect(row?.confirmed_by).toBe(USERS.senior);
  });

  it('a complainant cannot confirm it: the row is not theirs to change, so nothing changes', async () => {
    expect(await confirm(signedIn(USERS.complainantA), instalments.complainant)).toHaveLength(0);
  });

  it('a signed-in user with no role row cannot confirm it either', async () => {
    expect(await confirm(signedIn(STRANGER), instalments.stranger)).toHaveLength(0);
  });

  it('the server key cannot confirm: it has no signed-in user, so the trigger refuses', async () => {
    expect(await errorOf(confirm(SERVER, instalments.server))).toMatch(/^42501 payment_not_confirmed_by_officer/);
  });
});

describe('a paid instalment is final', () => {
  it('once paid, it cannot be unpaid by anyone', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      await db.query('update public.instalments set paid_at = now() where id = $1 and paid_at is null', [instalments.final]);
      expect(await errorOf(db.query('update public.instalments set paid_at = null where id = $1', [instalments.final]))).toMatch(/^22023 paid_instalment_is_final/);
    });
  });
});
