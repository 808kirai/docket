// Draft orders (WP13) against the database: the R05 cap per complaint in both approval orders, the
// issue guard (order_drafted -> order_issued needs an order approved by two different officers), the
// amount a compensation or surrender draft must carry, and who may write or read a draft.
// Each scenario gets its own case, so no approval from one test can reach another.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPENSATION_CAP_CENTS, RULES_VERSION } from '../../web/lib/rules/constants';
import { inTransaction } from '../lib/db';
import { buildWorld, forceStatus, STRANGER, USERS, type World } from './fixture';
import { errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);
const ADVOCATE = signedIn(USERS.advocateX);
const COMPLAINANT = signedIn(USERS.complainantA);

/** A new case for this scenario, made as the owner (the way the app's create_case does it), at a status. */
async function freshCase(status: string): Promise<string> {
  const [row] = await db.query<{ case_id: string }>(
    `select case_id from app.insert_case($1, 'en', 'web', 'advocate', 'Wakili Sampuli', now())`, [world.complainants.a]);
  const caseId = row!.case_id;
  await db.query(`update public.cases set advocate_id = $2 where id = $1`, [caseId, world.advocates.x]);
  await inTransaction(db, () => forceStatus(db, caseId, status));
  return caseId;
}

/** A compensation draft by an officer, with the amount the officer's page sends. */
async function compensationDraft(caseId: string, amountCents: number): Promise<string> {
  const rows = await db.as<{ id: string }>(OFFICER,
    `insert into public.drafts (case_id, kind, body, version, rules_version, amount_cents)
     values ($1, 'compensation_rec', 'Loss this award covers: Fees paid', (select coalesce(max(version), 0) + 1 from public.drafts where case_id = $1), $2, $3)
     returning id`,
    [caseId, RULES_VERSION, amountCents]);
  return rows[0]!.id;
}

const approve = (caller: typeof OFFICER, id: string) => db.as(caller, `select public.approve_draft($1) as step`, [id]);
const tryApprove = (caller: typeof OFFICER, id: string) => db.tryAs(caller, `select public.approve_draft($1) as step`, [id]);
const statusOf = async (id: string) => (await db.as<{ status: string }>(SERVER, `select status::text as status from public.drafts where id = $1`, [id]))[0]!.status;
const tryIssue = (caseId: string) => db.tryAs(OFFICER, `select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)::text as s`, [caseId]);

describe('R05: the cap is per complaint, whichever order the drafts are approved in', () => {
  it('the first approved draft is paid; the second, approved after it, is refused over the cap', async () => {
    const c = await freshCase('awaiting_advocate');
    const first = await compensationDraft(c, 6_000_000);
    const second = await compensationDraft(c, 6_000_000);
    await approve(OFFICER, first);
    expect(await approve(SENIOR, first)).toEqual([{ step: 'second' }]);
    expect(await statusOf(first)).toBe('approved');
    await approve(OFFICER, second);
    expect(await errorOf(tryApprove(SENIOR, second))).toContain('R05_CAPPED');
    expect(await statusOf(second)).toBe('draft');
  });

  it('the same two drafts with the order reversed: the one approved first is paid, the other is refused the same way', async () => {
    const c = await freshCase('awaiting_advocate');
    const first = await compensationDraft(c, 6_000_000);
    const second = await compensationDraft(c, 6_000_000);
    await approve(OFFICER, second);
    expect(await approve(SENIOR, second)).toEqual([{ step: 'second' }]);
    await approve(OFFICER, first);
    expect(await errorOf(tryApprove(SENIOR, first))).toContain('R05_CAPPED');
    expect(await statusOf(first)).toBe('draft');
    expect(await statusOf(second)).toBe('approved');
  });

  it('an award that brings the total exactly to the cap is allowed', async () => {
    const c = await freshCase('awaiting_advocate');
    const a = await compensationDraft(c, COMPENSATION_CAP_CENTS - 1_000_000);
    const b = await compensationDraft(c, 1_000_000);
    await approve(OFFICER, a);
    await approve(SENIOR, a);
    await approve(OFFICER, b);
    expect(await approve(SENIOR, b)).toEqual([{ step: 'second' }]);
  });

  it('the database cap is the same number as the rules engine\'s (COMPENSATION_CAP_CENTS)', async () => {
    const [row] = await db.query<{ cap: number }>(`select app.compensation_cap_cents() as cap`);
    expect(Number(row!.cap)).toBe(COMPENSATION_CAP_CENTS);
  });
});

describe('issuing an order needs an order approved by two different officers', () => {
  it('no approved order: the move to order_issued is refused, and the case does not move', async () => {
    const c = await freshCase('order_drafted');
    await compensationDraft(c, 1_000_000);
    expect(await errorOf(tryIssue(c))).toContain('order_not_approved');
  });

  it('approved by one officer only is still refused', async () => {
    const c = await freshCase('order_drafted');
    const id = await compensationDraft(c, 1_000_000);
    await approve(OFFICER, id);
    expect(await errorOf(tryIssue(c))).toContain('order_not_approved');
  });

  it('approved by two different officers: the officer issues it, and the case is order_issued', async () => {
    const c = await freshCase('order_drafted');
    const id = await compensationDraft(c, 1_000_000);
    await approve(OFFICER, id);
    await approve(SENIOR, id);
    const [row] = await db.as<{ s: string }>(OFFICER, `select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)::text as s`, [c]);
    expect(row!.s).toBe('order_issued');
  });

  it('a referral is not an order, so approving it does not unlock the move', async () => {
    const c = await freshCase('order_drafted');
    const [ref] = await db.as<{ id: string }>(OFFICER, `insert into public.drafts (case_id, kind, body, version) values ($1, 'referral', 'Cover note', 1) returning id`, [c]);
    await approve(OFFICER, ref!.id);
    await approve(SENIOR, ref!.id);
    expect(await errorOf(tryIssue(c))).toContain('order_not_approved');
  });
});

describe('a compensation or surrender draft must carry its amount before it can be approved', () => {
  it('a compensation draft without an amount is saved, but cannot be approved', async () => {
    const c = await freshCase('awaiting_advocate');
    const [row] = await db.as<{ id: string }>(OFFICER, `insert into public.drafts (case_id, kind, body, version, rules_version) values ($1, 'compensation_rec', 'x', 1, $2) returning id`, [c, RULES_VERSION]);
    expect(await errorOf(tryApprove(OFFICER, row!.id))).toContain('amount_required');
    expect(await statusOf(row!.id)).toBe('draft');
  });
});

describe('who may write and read drafts', () => {
  it('an officer may create a draft; an advocate and a complainant may not', async () => {
    const c = await freshCase('awaiting_advocate');
    expect(await db.tryAs(OFFICER, `insert into public.drafts (case_id, kind, body, version) values ($1, 'summary', 'Facts only', 2) returning id`, [c])).toHaveLength(1);
    expect(await errorOf(db.tryAs(ADVOCATE, `insert into public.drafts (case_id, kind, body, version) values ($1, 'summary', 'x', 3)`, [c])))
      .toMatch(/permission denied|row-level security/);
    expect(await errorOf(db.tryAs(COMPLAINANT, `insert into public.drafts (case_id, kind, body, version) values ($1, 'summary', 'x', 4)`, [c])))
      .toMatch(/permission denied|row-level security/);
  });

  it('only staff read a draft: an advocate or complainant sees no drafts at all', async () => {
    const c = await freshCase('awaiting_advocate');
    await db.as(OFFICER, `insert into public.drafts (case_id, kind, body, version) values ($1, 'summary', 'Facts only', 2)`, [c]);
    expect(await db.tryAs(ADVOCATE, `select id from public.drafts where case_id = $1`, [c])).toEqual([]);
    expect(await db.tryAs(COMPLAINANT, `select id from public.drafts where case_id = $1`, [c])).toEqual([]);
    expect((await db.tryAs(OFFICER, `select id from public.drafts where case_id = $1`, [c])).length).toBeGreaterThan(0);
  });

  it('a stranger who is not a party sees nothing, even through the API', async () => {
    expect(await db.tryAs(signedIn(STRANGER), `select id from public.drafts`, [])).toEqual([]);
  });
});

describe('the issue guard covers the latest version of each order kind', () => {
  it('an approved compensation order does not unlock issue while a newer fee note order is still pending', async () => {
    const c = await freshCase('order_drafted');
    const comp = await compensationDraft(c, 1_000_000);
    await approve(OFFICER, comp);
    await approve(SENIOR, comp);
    const [fee] = await db.as<{ id: string }>(OFFICER,
      `insert into public.drafts (case_id, kind, body, version, rules_version)
       values ($1, 'fee_note_order', 'Fee note text', (select coalesce(max(version), 0) + 1 from public.drafts where case_id = $1), $2)
       returning id`,
      [c, RULES_VERSION]);
    expect(await errorOf(tryIssue(c))).toContain('order_not_approved');
    await approve(OFFICER, fee!.id);
    await approve(SENIOR, fee!.id);
    const [row] = await db.as<{ s: string }>(OFFICER, `select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)::text as s`, [c]);
    expect(row!.s).toBe('order_issued');
  });
});
