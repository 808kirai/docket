// WP14: advocate verification meets the database. Migration 0007 (one row per advocate), the rows an
// officer's confirmation produces, who may write and read them, and what the audit log keeps.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admissionKey, confirmVerification, createMockAdapter, MOCK_REGISTER, type Choice, type Confirmation, type Respondent,
} from '../../web/lib/verification';
import { ADVOCATES } from '../seed/data';
import { buildWorld, STRANGER, USERS, type World } from './fixture';
import { ANON, become, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const ADVOCATE: Respondent = { type: 'advocate', linkedToFirm: false };
const officer = { type: 'officer' as const, id: USERS.officer };
const adapter = createMockAdapter({ now: () => new Date('2026-12-01T09:00:00Z') });

/** What an officer's confirmation of `choice` on a search for `name` produces. */
async function confirmed(name: string, choice: Choice, who = officer): Promise<Confirmation> {
  const lookup = await adapter.lookup({ name });
  return confirmVerification({ lookup, choice, officer: who, respondent: ADVOCATE, now: () => new Date('2026-12-01T09:05:00Z') });
}

const UPSERT_ADVOCATE = `
  insert into public.advocates (full_name, admission_no, firm, on_roll, practising_status, verification_source, verified_by_officer_id, verified_at)
  values ($1, $2, $3, $4, $5::public.practising_status, $6::public.verification_adapter, $7, $8)
  on conflict (admission_no) do update set full_name = excluded.full_name, firm = excluded.firm, on_roll = excluded.on_roll,
    practising_status = excluded.practising_status, verification_source = excluded.verification_source,
    verified_by_officer_id = excluded.verified_by_officer_id, verified_at = excluded.verified_at
  returning id`;
const INSERT_RECORD = `
  insert into public.verification_records (case_id, advocate_id, query, adapter, result, raw_snapshot, officer_confirmed, confirmed_by, confirmed_at)
  values ($1, $2, $3::jsonb, $4::public.verification_adapter, $5::jsonb, $6::jsonb, $7, $8, $9) returning id`;
const recordParams = (done: Confirmation, caseId: string | null, advocateId: string | null) => [
  caseId, advocateId, JSON.stringify(done.record.query), done.record.adapter, JSON.stringify(done.record.result),
  JSON.stringify(done.record.rawSnapshot), done.record.officerConfirmed, done.record.confirmedBy, done.record.confirmedAt,
];

/** What the future server code does, in the officer's own session: store the advocate once, then the record. */
async function persist(done: Confirmation, caseId: string | null): Promise<string | null> {
  let advocateId: string | null = null;
  if (done.advocate) {
    const a = done.advocate;
    advocateId = (await db.query<{ id: string }>(UPSERT_ADVOCATE,
      [a.fullName, a.admissionNo, a.firm, a.onRoll, a.practisingStatus, a.verificationSource, a.verifiedByOfficerId, a.verifiedAt]))[0]!.id;
  }
  await db.query(INSERT_RECORD, recordParams(done, caseId, advocateId));
  return advocateId;
}

describe('0007: an advocate is one row', () => {
  const insert = (admissionNo: string | null) => db.query(
    `insert into public.advocates (full_name, admission_no) values ('PII-name', $1)`, [admissionNo]);

  it('allows no number at all, any number of times', async () => {
    await db.undo(async () => { await insert(null); await insert(null); });
  });

  it('refuses a second advocate with the same number', async () => {
    await db.undo(async () => {
      await insert('NEW/0001');
      expect(await errorOf(insert('NEW/0001'))).toMatch(/^23505 .*advocates_admission_no_key/);
    });
  });

  it('refuses to change a number to one that is taken', async () => {
    expect(await errorOf(db.undo(() => db.query(
      `update public.advocates set admission_no = 'PII-ADMISSION-X' where id = $1`, [world.advocates.y])))).toMatch(/^23505 /);
  });

  it('refuses a number that is not written in capitals without spaces, or is blank', async () => {
    for (const bad of ['demo/0001', 'DEMO /0001', ' DEMO/0001', 'DEMO/0001\u00a0', 'Demo/0001', '', ' ', '\ufeff']) {
      expect(await errorOf(db.undo(() => insert(bad))), JSON.stringify(bad)).toMatch(/^23514 .*advocates_admission_no_canonical/);
    }
  });

  it('stops the same number written another way from making a second row', async () => {
    for (const spelling of ['demo/0500', 'DEMO / 0500', 'Demo/0500 ']) {
      expect(admissionKey(spelling)).toBe('DEMO/0500'); // the form the app writes: it finds the row that is there
      expect(await errorOf(db.undo(async () => { await insert('DEMO/0500'); await insert(spelling); })), spelling).toMatch(/^23514 /);
    }
  });

  it('P: accepts exactly the numbers that admissionKey() writes, so the code and the database never disagree', async () => {
    const piece = fc.constantFrom('a', 'Z', 'b', '/', '0', '1', ' ', '\t', '\n', '\u00a0', '\u2003', '\ufeff', '\u2028', '\u3000', '\u00e9', '\u00df', '-', '\u200b');
    await fc.assert(fc.asyncProperty(fc.array(piece, { maxLength: 8 }).map((p) => p.join('')), async (raw) => {
      const stored = await db.undo(() => insert(raw)).then(() => true, () => false);
      expect(stored, JSON.stringify(raw)).toBe(raw !== '' && admissionKey(raw) === raw);
    }), { numRuns: 200 });
  });

  it("an officer's upsert on the number finds the row that is there", async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const done = await confirmed('Fatuma Hassan Omar', { kind: 'match', admissionNo: 'DEMO/0014' });
      const first = await persist(done, null);
      const second = await persist(done, null);
      await db.run('reset role');
      expect(second).toBe(first);
      expect(await db.query(`select count(*)::int as n from public.advocates where admission_no = 'DEMO/0014'`)).toEqual([{ n: 1 }]);
    });
  });
});

describe('the mock register and the demo database agree', () => {
  it("the seed's advocates are in the register, with the same name and firm, on the Roll and active", () => {
    for (const seeded of Object.values(ADVOCATES)) {
      const entry = MOCK_REGISTER.find((e) => e.admissionNo === seeded.admissionNo);
      expect(entry, seeded.admissionNo).toMatchObject({ fullName: seeded.fullName, firm: seeded.firm, onRoll: true, practisingStatus: 'active' });
    }
  });

  it('every register number can be stored as it is', async () => {
    await db.undo(async () => {
      for (const entry of MOCK_REGISTER) {
        await db.query(`insert into public.advocates (full_name, admission_no, firm, on_roll, practising_status) values ($1, $2, $3, $4, $5::public.practising_status)`,
          [entry.fullName, entry.admissionNo, entry.firm, entry.onRoll, entry.practisingStatus]);
      }
      expect(await db.query(`select count(*)::int as n from public.advocates where admission_no like 'DEMO/%'`)).toEqual([{ n: 40 }]);
    });
  });
});

describe("an officer's confirmation is stored, under their own name", () => {
  it('stores a confirmed match: the advocate with its status, and the record that says who confirmed', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const advocateId = await persist(await confirmed('Fatuma Hassan Omar', { kind: 'match', admissionNo: 'DEMO/0014' }), world.cases.a1);
      await db.run('reset role');
      expect(await db.query('select full_name, practising_status::text as status, on_roll, verified_by_officer_id from public.advocates where id = $1', [advocateId]))
        .toEqual([{ full_name: 'Fatuma Hassan Omar', status: 'inactive', on_roll: true, verified_by_officer_id: USERS.officer }]);
      expect(await db.query(`select officer_confirmed, confirmed_by, adapter::text, result ->> 'outcome' as outcome from public.verification_records where advocate_id = $1`, [advocateId]))
        .toEqual([{ officer_confirmed: true, confirmed_by: USERS.officer, adapter: 'mock', outcome: 'match' }]);
    });
  });

  it('a clash is stored as the officer picked it', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const advocateId = await persist(await confirmed('J. Otieno', { kind: 'match', admissionNo: 'DEMO/0004' }), world.cases.a1);
      await db.run('reset role');
      expect(await db.query('select full_name, admission_no from public.advocates where id = $1', [advocateId]))
        .toEqual([{ full_name: 'Jane Otieno', admission_no: 'DEMO/0004' }]);
    });
  });

  it('"not on the Roll" is a confirmed record with no advocate row', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const advocateId = await persist(await confirmed('Peter Njuguna Gachanja', { kind: 'not_on_roll' }), world.cases.b1);
      await db.run('reset role');
      expect(advocateId).toBeNull();
      expect(await db.query(`select advocate_id, officer_confirmed, result ->> 'onRoll' as on_roll from public.verification_records where case_id = $1 and result ->> 'outcome' = 'not_on_roll'`, [world.cases.b1]))
        .toEqual([{ advocate_id: null, officer_confirmed: true, on_roll: 'false' }]);
    });
  });

  it('"none of these" is a confirmed record that leaves the person unverified: no advocate row, onRoll null', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const advocateId = await persist(await confirmed('J. Otieno', { kind: 'none_of_these' }), world.cases.b1);
      await db.run('reset role');
      expect(advocateId).toBeNull();
      expect(await db.query(`select advocate_id, officer_confirmed, result -> 'onRoll' as on_roll, result ->> 'outcome' as outcome from public.verification_records where case_id = $1 and result ->> 'outcome' = 'none_of_these'`, [world.cases.b1]))
        .toEqual([{ advocate_id: null, officer_confirmed: true, on_roll: null, outcome: 'none_of_these' }]);
    });
  });

  it("an officer's answer on the certificate is kept in the record, and only there", async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      const advocateId = await persist(await confirmed('Fatuma Hassan Omar', { kind: 'match', admissionNo: 'DEMO/0014', certificateCurrent: false }), world.cases.a1);
      await db.run('reset role');
      expect(await db.query(`select result -> 'certificateCurrent' as answer, result ->> 'registerStatus' as status from public.verification_records where advocate_id = $1`, [advocateId]))
        .toEqual([{ answer: false, status: 'inactive' }]);
    });
  });

  it('a complaint against someone not on the Roll still has its file reference, and stays received', async () => {
    await db.undo(async () => {
      await become(db, SERVER);
      const [created] = await db.query<{ case_id: string; file_ref: string }>(
        `select * from public.create_case($1, p_respondent_type => 'advocate'::public.respondent_type)`, [world.complainants.a]);
      await db.run('reset role');
      await become(db, signedIn(USERS.officer));
      await persist(await confirmed('Peter Njuguna Gachanja', { kind: 'not_on_roll' }), created!.case_id);
      await db.run('reset role');
      expect(created!.file_ref).toMatch(/^ACC\/\d{4}\/\d{6}$/);
      expect(await db.query('select status::text as status, file_ref from public.cases where id = $1', [created!.case_id]))
        .toEqual([{ status: 'received', file_ref: created!.file_ref }]);
    });
  });

  it("only the officer's own session can put their name on it", async () => {
    const asSenior = await confirmed('Peter Njuguna Gachanja', { kind: 'not_on_roll' }, { type: 'officer', id: USERS.senior });
    // signed in as the officer, naming the senior officer
    expect(await errorOf(db.tryAs(signedIn(USERS.officer), INSERT_RECORD, recordParams(asSenior, world.cases.a1, null)))).toBe('42501 named_officer_only');
    // the server key can't name an officer at all
    const named = await confirmed('Peter Njuguna Gachanja', { kind: 'not_on_roll' });
    expect(await errorOf(db.tryAs(SERVER, INSERT_RECORD, recordParams(named, world.cases.a1, null)))).toMatch(/^42501 /);
    // but it can keep an unconfirmed record: an adapter ran, no officer has confirmed it
    expect(await db.tryAs(SERVER,
      `insert into public.verification_records (case_id, query, adapter, result) values ($1, '{}', 'mock', '{}') returning officer_confirmed`, [world.cases.a1]))
      .toEqual([{ officer_confirmed: false }]);
  });
});

describe('who can see and write verification records', () => {
  it('only staff read them; a complainant, an advocate, a signed-in stranger, an admin and anon see none', async () => {
    const count = async (caller: Parameters<typeof db.tryAs>[0]) =>
      (await db.tryAs<{ n: number }>(caller, 'select count(*)::int as n from public.verification_records'))[0]!.n;
    for (const staff of [USERS.officer, USERS.senior, USERS.commissioner]) expect(await count(signedIn(staff))).toBeGreaterThan(0);
    for (const other of [USERS.complainantA, USERS.advocateX, USERS.admin, STRANGER]) expect(await count(signedIn(other)), other).toBe(0);
    expect(await errorOf(db.tryAs(ANON, 'select count(*) from public.verification_records'))).toMatch(/^42501 /);
  });

  it('only an officer writes one; nobody else, and not a commissioner', async () => {
    const done = await confirmed('Peter Njuguna Gachanja', { kind: 'not_on_roll' });
    for (const other of [USERS.complainantA, USERS.advocateX, USERS.commissioner, USERS.admin, STRANGER]) {
      const asThem = { ...done, record: { ...done.record, confirmedBy: other } };
      expect(await errorOf(db.tryAs(signedIn(other), INSERT_RECORD, recordParams(asThem, world.cases.a1, null))), other).toMatch(/^(42501|23514) |row-level security/);
    }
    expect(await db.tryAs(signedIn(USERS.officer), INSERT_RECORD, recordParams(done, world.cases.a1, null))).toHaveLength(1);
  });
});

describe('0008: only an officer says who is on the Roll', () => {
  const VALUES = { on_roll: 'true', practising_status: `'active'`, verification_source: `'mock'` } as const;
  const columns = Object.keys(VALUES) as (keyof typeof VALUES)[];

  it('the server can still add and edit an unverified advocate', async () => {
    expect(await db.tryAs(SERVER,
      `insert into public.advocates (full_name, admission_no, firm) values ('PII-n', 'SRV/0001', 'PII-firm')
       returning on_roll, practising_status::text as practising_status, verification_source, verified_by_officer_id`))
      .toEqual([{ on_roll: null, practising_status: 'unknown', verification_source: null, verified_by_officer_id: null }]);
    expect(await db.tryAs(SERVER,
      `update public.advocates set full_name = 'PII-renamed', firm = 'PII-firm', admission_no = 'SRV/0002' where id = $1 returning id`, [world.advocates.x]))
      .toHaveLength(1);
  });

  it('but cannot set on_roll, practising_status or verification_source, on insert, on update or in an upsert', async () => {
    for (const column of columns) {
      expect(await errorOf(db.tryAs(SERVER, `insert into public.advocates (full_name, ${column}) values ('PII-n', ${VALUES[column]})`)), `insert ${column}`).toMatch(/^42501 /);
      expect(await errorOf(db.tryAs(SERVER, `update public.advocates set ${column} = ${VALUES[column]} where id = $1`, [world.advocates.x])), `update ${column}`).toMatch(/^42501 /);
      expect(await errorOf(db.tryAs(SERVER,
        `insert into public.advocates (full_name, admission_no) values ('PII-n', 'PII-ADMISSION-X') on conflict (admission_no) do update set ${column} = ${VALUES[column]}`)), `upsert ${column}`).toMatch(/^42501 /);
    }
  });

  it('leaves the server exactly these columns to write: login, name, number and firm', async () => {
    const rows = await db.query<{ name: string; ins: boolean; upd: boolean }>(
      `select a.attname as name,
              has_column_privilege('service_role', 'public.advocates', a.attname, 'INSERT') as ins,
              has_column_privilege('service_role', 'public.advocates', a.attname, 'UPDATE') as upd
       from pg_attribute a where a.attrelid = 'public.advocates'::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`);
    expect(rows.filter((r) => r.ins).map((r) => r.name)).toEqual(['user_id', 'full_name', 'admission_no', 'firm']);
    expect(rows.filter((r) => r.upd).map((r) => r.name)).toEqual(['user_id', 'full_name', 'admission_no', 'firm']);
  });

  it("an officer's own session can set all three, and the write is in the audit log under the officer", async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      await db.query(
        `update public.advocates set on_roll = true, practising_status = 'inactive', verification_source = 'lsk_manual',
           verified_by_officer_id = $2, verified_at = now() where id = $1`, [world.advocates.y, USERS.officer]);
      await db.run('reset role');
      expect(await db.query(
        `select actor_id, actor_db_role, before ->> 'on_roll' as was, after ->> 'on_roll' as on_roll, after ->> 'practising_status' as status,
                after ->> 'verification_source' as source, after ->> 'verified_by_officer_id' as by
         from public.audit_log where entity = 'advocates' and entity_id = $1 and action = 'update'`, [world.advocates.y]))
        .toEqual([{ actor_id: USERS.officer, actor_db_role: 'authenticated', was: null, on_roll: 'true', status: 'inactive', source: 'lsk_manual', by: USERS.officer }]);
    });
  });

  it('the seed still writes them: as the database owner, which this does not touch', async () => {
    await db.undo(async () => {
      await db.query(
        `insert into public.advocates (full_name, admission_no, on_roll, practising_status, verification_source) values ('PII-n', 'OWN/0001', true, 'active', 'mock')`);
    });
  });
});

describe('the audit log', () => {
  it('records the confirmation under the officer and keeps the names and numbers out', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      await persist(await confirmed('J. Otieno', { kind: 'match', admissionNo: 'DEMO/0004' }), world.cases.a1);
      await db.run('reset role');
      const entries = await db.query<{ entity: string; actor_id: string; after: Record<string, unknown> }>(
        `select entity, actor_id, after from public.audit_log where actor_id is not null and entity in ('advocates', 'verification_records') order by created_at, at`);
      expect(entries.map((e) => [e.entity, e.actor_id])).toEqual([['advocates', USERS.officer], ['verification_records', USERS.officer]]);
      expect(entries[0]!.after).toMatchObject({ full_name: '[masked]', admission_no: '[masked]', firm: '[masked]', on_roll: true, practising_status: 'active' });
      expect(entries[1]!.after).toMatchObject({ query: '[masked]', result: '[masked]', raw_snapshot: '[masked]', officer_confirmed: true, confirmed_by: USERS.officer });
      expect(await db.query(
        `select id from public.audit_log where concat(before::text, after::text) ~* '(otieno|demo/0004)'`)).toEqual([]);
    });
  });
});
