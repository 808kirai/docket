// R01: every complaint becomes a case with a file reference and a tracking PIN.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

type Created = { case_id: string; file_ref: string; tracking_pin: string };
const create = async (respondentType: string | null = null): Promise<Created> => (await db.as<Created>(SERVER,
  `select * from public.create_case($1, p_respondent_type => $2::public.respondent_type)`, [world.complainants.a, respondentType]))[0]!;
const check = async (fileRef: string | null, pin: string | null) =>
  (await db.as<{ id: string | null }>(SERVER, 'select public.check_tracking_pin($1, $2) as id', [fileRef, pin]))[0]!.id;

describe('create_case (R01)', () => {
  it('T-R01: receives every complaint, including out-of-scope and unknown respondents', async () => {
    const types = ['advocate', 'firm', 'firm_employee', 'judge', 'magistrate', 'court_staff', 'state_counsel', null];
    for (const type of types) {
      const created = await create(type);
      expect(created.file_ref).toMatch(/^ACC\/\d{4}\/\d{6}$/);
      expect(created.tracking_pin).toMatch(/^\d{6}$/);
      expect(await db.query(
        `select c.status::text, e.from_status, e.to_status::text, e.actor_type::text, e.actor_id
         from public.cases c join public.case_events e on e.case_id = c.id where c.id = $1`, [created.case_id]))
        .toEqual([{ status: 'received', from_status: null, to_status: 'received', actor_type: 'complainant', actor_id: USERS.complainantA }]);
    }
  });

  it('works for a complainant with no login', async () => {
    await db.undo(async () => {
      const [person] = await db.query<{ id: string }>(`insert into public.complainants (name) values ('PII-no-login') returning id`);
      const [created] = await db.query<Created>('select * from public.create_case($1)', [person!.id]);
      expect(created!.file_ref).toMatch(/^ACC\//);
    });
  });

  it('numbers cases one after another', async () => {
    const numberOf = (created: Created) => Number(created.file_ref.slice(-6));
    const [first, second] = [await create(), await create()];
    expect(numberOf(second)).toBe(numberOf(first) + 1);
  });

  it('starts a new year at midnight in Nairobi, which is 21:00 UTC', async () => {
    await db.undo(async () => {
      const ref = async (at: string) => (await db.query<{ ref: string }>('select app.next_file_ref($1::timestamptz) as ref', [at]))[0]!.ref;
      expect(await ref('2030-12-31T20:59:59.999Z')).toBe('ACC/2030/000001');
      expect(await ref('2030-12-31T21:00:00Z')).toBe('ACC/2031/000001');
      expect(await ref('2030-12-31T20:00:00Z')).toBe('ACC/2030/000002');
    });
  });

  it('refuses an unknown complainant', async () => {
    expect(await errorOf(db.as(SERVER, 'select public.create_case($1)', ['00000000-0000-4000-8000-00000000dead'])))
      .toBe('P0001 complainant_not_found');
  });

  it('can only be called by the server', async () => {
    for (const caller of [ANON, signedIn(USERS.complainantA), signedIn(USERS.officer), signedIn(USERS.admin)]) {
      expect(await errorOf(db.as(caller, 'select public.create_case($1)', [world.complainants.a]))).toContain('permission denied');
      expect(await errorOf(db.as(caller, `select public.check_tracking_pin('ACC/2026/000001', '000000')`))).toContain('permission denied');
    }
    expect(await errorOf(db.as(SERVER,
      `insert into public.cases (file_ref, tracking_pin_hash, complainant_id) values ('ACC/2026/999999', 'x', $1)`,
      [world.complainants.a]))).toContain('permission denied');
  });
});

describe('tracking PIN', () => {
  it('opens only its own case, and is stored only as a hash', async () => {
    const [mine, other] = [await create(), await create()];
    expect(await check(mine.file_ref, mine.tracking_pin)).toBe(mine.case_id);
    if (mine.tracking_pin !== other.tracking_pin) expect(await check(other.file_ref, mine.tracking_pin)).toBeNull();
    const [row] = await db.query<{ hash: string }>('select tracking_pin_hash as hash from public.cases where id = $1', [mine.case_id]);
    expect(row!.hash).toMatch(/^\$2[abxy]\$/);
    expect(row!.hash).not.toContain(mine.tracking_pin);
  });

  it('answers nothing for an unknown reference or a missing value', async () => {
    const { file_ref, tracking_pin } = await create();
    expect(await check('ACC/2026/999999', tracking_pin)).toBeNull();
    expect(await check('ACC/2026/999999', '')).toBeNull();
    expect(await check(null, tracking_pin)).toBeNull();
    expect(await check(file_ref, null)).toBeNull();
    expect(await check(file_ref, '')).toBeNull();
  });

  it('P: any other PIN is refused', async () => {
    const { case_id, file_ref, tracking_pin } = await create();
    const pin = fc.oneof(fc.integer({ min: 0, max: 999_999 }).map((n) => String(n).padStart(6, '0')), fc.constantFrom(` ${tracking_pin}`, `${tracking_pin}0`));
    await fc.assert(fc.asyncProperty(pin, async (guess) => {
      expect(await check(file_ref, guess)).toBe(guess === tracking_pin ? case_id : null);
    }), { numRuns: 25 });
  });

  it('is always six digits, spread across the range', async () => {
    const rows = await db.query<{ pin: string }>('select app.new_tracking_pin() as pin from generate_series(1, 500)');
    expect(rows.every((row) => /^\d{6}$/.test(row.pin))).toBe(true);
    expect(new Set(rows.map((row) => row.pin)).size).toBeGreaterThan(480);
    expect(new Set(rows.map((row) => row.pin[0])).size).toBe(10);
  });
});
