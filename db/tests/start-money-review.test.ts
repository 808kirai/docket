// The officer's "Start the money review" button, as the database sees it: an officer reads the case's status, moves it
// advocate_responded -> ledger_review through transition_case with no route, and can then route it to IHADR (53_5_ihadr).
// Nothing in the database changes for this: these are moves the state machine already has (0004).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { buildWorld, forceStatus, USERS, type World } from './fixture';
import { become, errorOf, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);
const REASON = 'A written reason, long enough.';

const move = (caseId: string, to: string, route: string | null = null, reason: string | null = null, rulesVersion: string | null = null) =>
  db.query<{ status: string }>(
    `select public.transition_case($1, $2::public.case_status, $3, $4::public.case_route, $5)::text as status`,
    [caseId, to, reason, route, rulesVersion],
  ).then((rows) => rows[0]!.status);

const statusAsCaller = (caseId: string) =>
  db.query<{ status: string }>('select status::text as status from public.cases where id = $1', [caseId]).then((rows) => rows[0]?.status ?? null);

describe('start the money review, then IHADR', () => {
  it.each([['officer', OFFICER], ['senior officer', SENIOR]] as const)(
    'a %s moves advocate_responded -> ledger_review -> ihadr through transition_case',
    async (_who, caller) => {
      const steps = await db.undo(async () => {
        await forceStatus(db, world.cases.a1, 'advocate_responded');
        await become(db, caller);
        const before = await statusAsCaller(world.cases.a1);
        const review = await move(world.cases.a1, 'ledger_review');
        const ihadr = await move(world.cases.a1, 'ihadr', '53_5_ihadr', REASON, RULES_VERSION);
        const after = await statusAsCaller(world.cases.a1);
        return { before, review, ihadr, after };
      });
      expect(steps).toEqual({ before: 'advocate_responded', review: 'ledger_review', ihadr: 'ihadr', after: 'ihadr' });
    },
  );

  it('the IHADR route is still refused straight from advocate_responded (the button is the missing step)', async () => {
    const attempt = db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'advocate_responded');
      await become(db, OFFICER);
      return move(world.cases.a1, 'ihadr', '53_5_ihadr', REASON, RULES_VERSION);
    });
    expect(await errorOf(attempt)).toBe('P0001 move_not_allowed');
  });

  it('ledger_review is refused from a status other than advocate_responded, as the action refuses it', async () => {
    const attempt = db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'awaiting_advocate');
      await become(db, OFFICER);
      return move(world.cases.a1, 'ledger_review');
    });
    expect(await errorOf(attempt)).toBe('P0001 move_not_allowed');
  });
});
