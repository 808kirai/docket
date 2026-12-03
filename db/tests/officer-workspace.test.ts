// The officer workspace against the real database rules: four eyes on a draft (approved_by_1, approved_by_2,
// named_officer_only), the route move through transition_case, the AI panel's review row, and the lock on status.
// The officer's pages call the same statements as these tests, through the officer's own token.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { planRouteDecision } from '../../web/lib/officer/route';
import { planApproval } from '../../web/lib/officer/approval';
import { prepareReview } from '../../web/lib/officer/review';
import { buildWorld, forceStatus, USERS, type World } from './fixture';
import { errorOf, SERVER, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);
const ADVOCATE = signedIn(USERS.advocateX);
const COMPLAINANT = signedIn(USERS.complainantA);

/** A fresh draft on case a1, made as the server (a draft is created by the draft generator, WP13). */
async function newDraft(): Promise<string> {
  const [counted] = await db.as<{ n: number }>(SERVER, `select coalesce(max(version), 0)::int + 1 as n from public.drafts where case_id = $1`, [world.cases.a1]);
  const [row] = await db.as<{ id: string }>(SERVER,
    `insert into public.drafts (case_id, kind, body, version, rules_version) values ($1, 'referral', 'Synthetic body', $2, $3) returning id`,
    [world.cases.a1, counted!.n, RULES_VERSION]);
  return row!.id;
}

async function draftState(id: string) {
  const [row] = await db.as(SERVER, `select status::text, approved_by_1, approved_by_2 from public.drafts where id = $1`, [id]);
  return row!;
}

/** The statement the officer page sends: one approver column, to the id of the signed-in officer. */
const approve = (caller: Caller, draftId: string, column: 'approved_by_1' | 'approved_by_2', who: string) =>
  db.as(caller, `update public.drafts set ${column} = $2 where id = $1 returning id`, [draftId, who]);
const tryApprove = (caller: Caller, draftId: string, column: 'approved_by_1' | 'approved_by_2', who: string) =>
  db.tryAs(caller, `update public.drafts set ${column} = $2 where id = $1 returning id`, [draftId, who]);

describe('four eyes on a draft, through approve_draft (0013)', () => {
  const approve = (caller: Caller, draftId: string) => db.as(caller, `select public.approve_draft($1) as step`, [draftId]);
  const tryApprove = (caller: Caller, draftId: string) => db.tryAs(caller, `select public.approve_draft($1) as step`, [draftId]);

  it('the first officer approves as approver 1 (still a draft); a different officer approves and the draft becomes approved', async () => {
    const id = await newDraft();
    expect(await approve(OFFICER, id)).toEqual([{ step: 'first' }]);
    expect(await draftState(id)).toEqual({ status: 'draft', approved_by_1: USERS.officer, approved_by_2: null });
    expect(await approve(SENIOR, id)).toEqual([{ step: 'second' }]);
    expect(await draftState(id)).toEqual({ status: 'approved', approved_by_1: USERS.officer, approved_by_2: USERS.senior });
  });

  it('the same officer cannot approve twice, and an approved draft cannot be approved again', async () => {
    const id = await newDraft();
    await approve(OFFICER, id);
    expect(await errorOf(tryApprove(OFFICER, id))).toContain('already_approved_by_you');
    await approve(SENIOR, id);
    expect(await errorOf(tryApprove(SENIOR, id))).toContain('not_a_draft');
    expect(await errorOf(tryApprove(OFFICER, id))).toContain('not_a_draft');
  });

  it('an advocate and a complainant cannot approve, whatever id they pass', async () => {
    const id = await newDraft();
    expect(await errorOf(tryApprove(ADVOCATE, id))).toContain('named_officer_only');
    expect(await errorOf(tryApprove(COMPLAINANT, id))).toContain('named_officer_only');
    expect((await draftState(id)).approved_by_1).toBeNull();
  });

  it('an unknown draft is refused', async () => {
    expect(await errorOf(tryApprove(OFFICER, '00000000-0000-0000-0000-000000000000'))).toContain('draft_not_found');
  });

  it('each approval is in the audit log under the officer who made it', async () => {
    const id = await newDraft();
    await approve(OFFICER, id);
    const rows = await db.as(SERVER, `select actor_id::text as actor from public.audit_log where entity = 'drafts' and entity_id = $1 and action = 'update'`, [id]);
    expect(rows).toEqual([{ actor: USERS.officer }]);
  });
});

describe('direct writes to the approver columns are still refused', () => {
  it('an officer writing approved_by_1 directly is refused (permission denied)', async () => {
    const id = await newDraft();
    expect(await errorOf(db.tryAs(OFFICER, `update public.drafts set approved_by_1 = $2 where id = $1 returning id`, [id, USERS.officer]))).toContain('permission denied');
  });
});

describe('a route decision reaches the database only through the plan', () => {
  it('the planned move is the one transition_case accepts', async () => {
    await db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'preliminary_enquiry');
      const plan = planRouteDecision({ caseId: world.cases.a1, route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: USERS.officer });
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      const [row] = await db.as(OFFICER, `select public.transition_case($1, $2::public.case_status, $3, $4::public.case_route, $5)::text as s`,
        [plan.move.caseId, plan.move.to, plan.move.reason, plan.move.route, plan.move.rulesVersion]);
      expect(row!.s).toBe('awaiting_advocate');
    });
  });

  it('a route the plan refuses is refused by the database too', async () => {
    await db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'preliminary_enquiry');
      expect(planRouteDecision({ caseId: world.cases.a1, route: '53_4_a', from: 'preliminary_enquiry', reason: 'short', officerId: USERS.officer }))
        .toEqual({ ok: false, errors: ['R02_REASON_REQUIRED'] });
      expect(await errorOf(db.tryAs(OFFICER, `select public.transition_case($1, 'rejected_no_substance'::public.case_status, 'short', '53_4_a'::public.case_route, $2)`,
        [world.cases.a1, RULES_VERSION]))).toContain('R02_REASON_REQUIRED');
    });
  });
});

describe('the AI panel writes a review and does not move the case', () => {
  it('a review row is written by the officer', async () => {
    const plan = prepareReview({ suggestion: { id: world.suggestionId, route: '53_4_cd' }, action: 'accept', officerId: USERS.officer, reason: '' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    await db.as(OFFICER, `insert into public.review_decisions (suggestion_id, officer_id, action, reason, final_value) values ($1, $2, $3, $4, $5)`,
      [plan.row.suggestion_id, plan.row.officer_id, plan.row.action, plan.row.reason, plan.row.final_value === null ? null : JSON.stringify(plan.row.final_value)]);
  });

  it('the status cannot be changed by writing the case directly, whoever asks', async () => {
    await db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'preliminary_enquiry');
      // The API roles have no right to change status at all (the lock_status trigger is the second wall).
      expect(await errorOf(db.tryAs(OFFICER, `update public.cases set status = 'awaiting_advocate' where id = $1`, [world.cases.a1])))
        .toMatch(/status_locked|permission denied/);
    });
  });
});
