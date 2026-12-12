// The draft text is locked once the first approval is recorded (0023). Before it, the author may edit the body. After
// it, no edit to the body is accepted, so the second officer approves the text the first one approved.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { inTransaction } from '../lib/db';
import { buildWorld, forceStatus, USERS, type World } from './fixture';
import { errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);

/** A new case for this scenario, made as the owner (the way the app's create_case does it). */
async function freshCase(): Promise<string> {
  const [row] = await db.query<{ case_id: string }>(
    `select case_id from app.insert_case($1, 'en', 'web', 'advocate', 'Wakili Sampuli', now())`, [world.complainants.a]);
  const caseId = row!.case_id;
  await db.query(`update public.cases set advocate_id = $2 where id = $1`, [caseId, world.advocates.x]);
  await inTransaction(db, () => forceStatus(db, caseId, 'awaiting_advocate'));
  return caseId;
}

/** A compensation draft written by the officer (the body is the text the officer wrote). */
async function draftBy(caseId: string, body: string): Promise<string> {
  const rows = await db.as<{ id: string }>(OFFICER,
    `insert into public.drafts (case_id, kind, body, version, rules_version, amount_cents)
     values ($1, 'compensation_rec', $2, (select coalesce(max(version), 0) + 1 from public.drafts where case_id = $1), $3, 100000)
     returning id`,
    [caseId, body, RULES_VERSION]);
  return rows[0]!.id;
}

const editBody = (caller: typeof OFFICER, id: string, body: string) =>
  db.as(caller, `update public.drafts set body = $2 where id = $1 returning body`, [id, body]);
const tryEditBody = (caller: typeof OFFICER, id: string, body: string) =>
  db.tryAs(caller, `update public.drafts set body = $2 where id = $1 returning body`, [id, body]);
const approve = (caller: typeof OFFICER, id: string) => db.as(caller, `select public.approve_draft($1) as step`, [id]);
const statusOf = async (id: string) =>
  (await db.as<{ status: string }>(SERVER, `select status::text as status from public.drafts where id = $1`, [id]))[0]!.status;
const bodyOf = async (id: string) =>
  (await db.as<{ body: string }>(SERVER, `select body from public.drafts where id = $1`, [id]))[0]!.body;

describe('the draft text is locked after the first approval (0023)', () => {
  it('before any approval, the author can still edit the body', async () => {
    const c = await freshCase();
    const id = await draftBy(c, 'First wording');
    expect(await editBody(OFFICER, id, 'Corrected wording')).toEqual([{ body: 'Corrected wording' }]);
    expect(await bodyOf(id)).toBe('Corrected wording');
  });

  it('after the first approval, an edit to the body is refused, and the body does not change', async () => {
    const c = await freshCase();
    const id = await draftBy(c, 'Approved wording');
    expect(await approve(SENIOR, id)).toEqual([{ step: 'first' }]);
    expect(await errorOf(tryEditBody(OFFICER, id, 'Changed after approval'))).toMatch(/^42501 draft_locked_after_approval/);
    expect(await bodyOf(id)).toBe('Approved wording');
  });

  it('the refused edit is the same for the first approver as for the author', async () => {
    const c = await freshCase();
    const id = await draftBy(c, 'Wording one');
    await approve(SENIOR, id);
    expect(await errorOf(tryEditBody(SENIOR, id, 'Wording two'))).toMatch(/^42501 draft_locked_after_approval/);
  });

  it('a body the same as before is not a change, so the row can still be written after the first approval', async () => {
    const c = await freshCase();
    const id = await draftBy(c, 'Same wording');
    await approve(SENIOR, id);
    expect(await editBody(OFFICER, id, 'Same wording')).toEqual([{ body: 'Same wording' }]);
  });

  it('the full two-officer flow still works: edit before approval, first approval, second approval', async () => {
    const c = await freshCase();
    const id = await draftBy(c, 'Draft text');
    await editBody(OFFICER, id, 'Final text');
    expect(await approve(SENIOR, id)).toEqual([{ step: 'first' }]);
    expect(await approve(OFFICER, id)).toEqual([{ step: 'second' }]);
    expect(await statusOf(id)).toBe('approved');
    expect(await bodyOf(id)).toBe('Final text');
  });
});
