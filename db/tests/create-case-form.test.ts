// create_case with a Help Form record and with a new complainant (0015): one call, one transaction.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const FORM = { s1_1a_surname: 'Invented', s22_complaint: 'Invented complaint text', app_consent_given: true };
const NEW_PERSON = { name: 'Invented Person', phone: '0700000000', county: 'Nakuru', acting_for_other: false, id_number_encrypted: '0102' };

describe('create_case with a Help Form record and a new complainant (0015)', () => {
  it('stores the record with the case, in the same call', async () => {
    const [created] = await db.as<{ case_id: string }>(SERVER,
      `select * from public.create_case($1, p_respondent_type => 'advocate', p_help_form => $2::jsonb)`,
      [world.complainants.a, JSON.stringify(FORM)]);
    const rows = await db.as<{ form: unknown; completed_at: string | null }>(SERVER,
      'select form, completed_at from public.help_forms where case_id = $1', [created!.case_id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.form).toEqual(FORM);
    expect(rows[0]!.completed_at).not.toBeNull();
  });

  it('creates the complainant, the case and the record in one call, the ID number stored as given', async () => {
    await db.undo(async () => {
      const [created] = await db.as<{ case_id: string; file_ref: string }>(SERVER,
        `select * from public.create_case(p_complainant => $1::jsonb, p_respondent_type => 'advocate',
           p_respondent_name => 'Invented Advocate', p_help_form => $2::jsonb)`,
        [JSON.stringify(NEW_PERSON), JSON.stringify(FORM)]);
      expect(created!.file_ref).toMatch(/^ACC\/\d{4}\/\d{6}$/);
      const [row] = await db.query<{ name: string; phone: string; county: string; id: string; case_complainant: string }>(
        `select p.name, p.phone, p.county, encode(p.id_number_encrypted, 'hex') as id, c.complainant_id::text as case_complainant
           from public.cases c join public.complainants p on p.id = c.complainant_id where c.id = $1`, [created!.case_id]);
      expect(row).toMatchObject({ name: 'Invented Person', phone: '0700000000', county: 'Nakuru', id: '0102' });
    });
  });

  it('stores acting_for_other as given: true when the complaint is for someone else (R18), false otherwise', async () => {
    await db.undo(async () => {
      const flag = async (person: Record<string, unknown>) => {
        const [created] = await db.query<{ case_id: string }>('select case_id from public.create_case(p_complainant => $1::jsonb)', [JSON.stringify(person)]);
        const [row] = await db.query<{ acting_for_other: boolean }>(
          'select p.acting_for_other from public.cases c join public.complainants p on p.id = c.complainant_id where c.id = $1', [created!.case_id]);
        return row!.acting_for_other;
      };
      expect(await flag({ ...NEW_PERSON, acting_for_other: true })).toBe(true);
      expect(await flag({ ...NEW_PERSON, acting_for_other: false })).toBe(false);
      expect(await flag({ name: 'Invented Person' })).toBe(false);
    });
  });

  it('refuses a new complainant that is not a JSON object, and makes neither a complainant nor a case', async () => {
    await db.undo(async () => {
      const before = (await db.query<{ n: number }>('select (select count(*) from public.cases)::int as n'))[0]!.n;
      const people = (await db.query<{ n: number }>('select count(*)::int as n from public.complainants'))[0]!.n;
      expect(await errorOf(db.as(SERVER, 'select * from public.create_case(p_complainant => $1::jsonb)', ['[1]'])))
        .toBe('P0001 complainant_not_object');
      expect((await db.query<{ n: number }>('select (select count(*) from public.cases)::int as n'))[0]!.n).toBe(before);
      expect((await db.query<{ n: number }>('select count(*)::int as n from public.complainants'))[0]!.n).toBe(people);
    });
  });

  it('refuses a call with neither a complainant id nor a new complainant', async () => {
    expect(await errorOf(db.as(SERVER, 'select * from public.create_case()'))).toBe('P0001 complainant_missing');
  });

  it('still makes a case with no record when no form is given', async () => {
    const [created] = await db.as<{ case_id: string }>(SERVER, 'select * from public.create_case($1)', [world.complainants.a]);
    expect(await db.as(SERVER, 'select 1 from public.help_forms where case_id = $1', [created!.case_id])).toEqual([]);
  });

  it('refuses a record that is not a JSON object, and makes no case', async () => {
    await db.undo(async () => {
      const before = (await db.query<{ n: number }>('select count(*)::int as n from public.cases'))[0]!.n;
      expect(await errorOf(db.as(SERVER, 'select * from public.create_case($1, p_help_form => $2::jsonb)', [world.complainants.a, '[1,2]'])))
        .toBe('P0001 help_form_not_object');
      const after = (await db.query<{ n: number }>('select count(*)::int as n from public.cases'))[0]!.n;
      expect(after).toBe(before);
    });
  });

  it('is one function, callable by the server only, with the grants it had before', async () => {
    const overloads = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'create_case'`);
    expect(overloads[0]!.n).toBe(1);
    const privilege = async (role: string) => (await db.query<{ can: boolean }>(
      `select has_function_privilege('${role}', 'public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text, jsonb, jsonb)', 'execute') as can`))[0]!.can;
    expect(await privilege('service_role')).toBe(true);
    expect(await privilege('anon')).toBe(false);
    expect(await privilege('authenticated')).toBe(false);
    expect(await privilege('public')).toBe(false);
    expect(await errorOf(db.as(ANON, 'select * from public.create_case($1, p_help_form => $2::jsonb)', [world.complainants.a, '{}'])))
      .toMatch(/permission denied/);
    expect(await errorOf(db.as(signedIn(world.complainants.a), 'select * from public.create_case($1)', [world.complainants.a])))
      .toMatch(/permission denied/);
  });
});
