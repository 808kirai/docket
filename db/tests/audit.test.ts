// The audit log: complete, append-only, and free of personal details.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { become, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const lastEntry = async (entity: string) => (await db.query(
  `select actor_id, actor_db_role, action, entity_id, case_id, before, after from public.audit_log
   where entity = $1 order by created_at desc, at desc limit 1`, [entity]))[0]!;

describe('audit log', () => {
  it('records who changed what, with the values before and after', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      await db.query(`update public.cases set category = 'withheld_funds' where id = $1`, [world.cases.a1]);
      await db.run('reset role');
      const entries = await db.query(
        `select actor_id, actor_db_role, action, entity_id, case_id, before ->> 'category' as before, after ->> 'category' as after
         from public.audit_log where entity = 'cases' and actor_id is not null`);
      expect(entries).toEqual([{
        actor_id: USERS.officer, actor_db_role: 'authenticated', action: 'update',
        entity_id: world.cases.a1, case_id: world.cases.a1, before: null, after: 'withheld_funds',
      }]);
    });
  });

  it('names the officer behind a status move, not the function that made it', async () => {
    await db.undo(async () => {
      await db.query(`select app.apply_transition($1, 'overdue', 'system', null, null, null, null, now())`, [world.cases.a1]);
      await become(db, signedIn(USERS.officer));
      await db.query(`select public.transition_case($1, 'escalated')`, [world.cases.a1]);
      await db.run('reset role');
      expect(await db.query(
        `select actor_id, actor_db_role, before ->> 'status' as before, after ->> 'status' as after
         from public.audit_log where entity = 'cases' and after ->> 'status' = 'escalated'`))
        .toEqual([{ actor_id: USERS.officer, actor_db_role: 'authenticated', before: 'overdue', after: 'escalated' }]);
    });
  });

  it('records the server without a person', async () => {
    await db.undo(async () => {
      await become(db, SERVER);
      await db.query(`update public.ledger_lines set status = 'unanswered' where id = $1`, [world.ledgerLineA1]);
      await db.run('reset role');
      expect(await lastEntry('ledger_lines')).toMatchObject({
        actor_id: null, actor_db_role: 'service_role', action: 'update', case_id: world.cases.a1,
        before: { status: 'claimed' }, after: { status: 'unanswered' },
      });
    });
  });

  it('keeps the override reason and the officer, which M8 needs', async () => {
    await db.undo(async () => {
      await become(db, signedIn(USERS.officer));
      await db.query(
        `insert into public.review_decisions (suggestion_id, officer_id, action, reason) values ($1, $2, 'override', 'A written reason.')`,
        [world.suggestionId, USERS.officer]);
      await db.run('reset role');
      expect(await lastEntry('review_decisions')).toMatchObject({
        actor_id: USERS.officer, after: { action: 'override', reason: 'A written reason.', officer_id: USERS.officer },
      });
    });
  });

  it('never holds a personal detail, a document body or a PIN hash', async () => {
    await db.undo(async () => {
      await db.run(`
        update public.users set full_name = 'PII-changed', phone = null;
        update public.complainants set name = 'PII-changed', county = null;
        update public.cases set respondent_name = 'PII-changed';
        update public.drafts set body = 'PII-changed';
        update public.help_forms set form = '{"name": "PII-changed"}';
        update public.settlements set terms = 'PII-changed';
      `);
      expect(await db.query(
        `select entity, action from public.audit_log
         where concat(before::text, after::text) like '%PII-%' or concat(before::text, after::text) like '%$2a$%'`)).toEqual([]);
      const [pins] = await db.query<{ n: number }>(
        `select count(*)::int as n from public.audit_log where after ->> 'tracking_pin_hash' = '[masked]'`);
      expect(pins!.n).toBeGreaterThan(0);
    });
  });

  it("keeps an officer's written reason out of the log: an admin reads it, and the reason can name people", async () => {
    await db.undo(async () => {
      await db.query(
        `select app.apply_transition($1, 'preliminary_enquiry', 'officer', $2, 'PII-reason naming a person', null, null, now())`,
        [world.cases.b1, USERS.officer]);
      const entry = await lastEntry('case_events');
      expect(entry).toMatchObject({ action: 'insert', case_id: world.cases.b1, after: { reason: '[masked]', to_status: 'preliminary_enquiry' } });
      expect(JSON.stringify(entry)).not.toContain('PII-');
      // The reason itself is still on the timeline, which only staff can read.
      expect(await db.query(`select reason from public.case_events where case_id = $1 and to_status = 'preliminary_enquiry'`, [world.cases.b1]))
        .toEqual([{ reason: 'PII-reason naming a person' }]);
    });
  });

  it('still shows that a masked value changed, or was cleared', async () => {
    await db.undo(async () => {
      await db.query(`update public.complainants set name = 'PII-new', phone = null where id = $1`, [world.complainants.a]);
      const entry = await lastEntry('complainants');
      expect(entry).toMatchObject({
        before: { name: '[masked]', phone: '[masked]', county: '[masked]' },
        after: { name: '[masked, changed]', phone: '[masked, changed]', county: '[masked]' },
      });
    });
  });

  it('cannot be edited, emptied or written by hand', async () => {
    for (const sql of [`update public.audit_log set action = 'insert'`, 'delete from public.audit_log', 'truncate public.audit_log']) {
      expect(await errorOf(db.undo(() => db.query(sql))), sql).toBe('42501 append_only');
      expect(await errorOf(db.tryAs(SERVER, sql)), sql).toContain('permission denied');
      expect(await errorOf(db.tryAs(signedIn(USERS.admin), sql)), sql).toContain('permission denied');
    }
    expect(await errorOf(db.tryAs(SERVER,
      `insert into public.audit_log (actor_db_role, action, entity, entity_id) values ('x', 'insert', 'cases', gen_random_uuid())`)))
      .toContain('permission denied');
  });
});
