// transition_case(): which moves are allowed, who may make them, and that nothing gets round it.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CASE_STATUSES, RULES_VERSION, ROUTE_ALLOWED_FROM, ROUTE_TARGET_STATUS, ROUTES, TERMINAL_STATUSES,
} from '../../web/lib/rules/constants';
import { isAllowedTransition, validateRouteDecision } from '../../web/lib/rules/index';
import type { CaseStatus, Route } from '../../web/lib/rules/types';
import { inTransaction } from '../lib/db';
import { buildWorld, forceStatus, STRANGER, USERS, type World } from './fixture';
import { ANON, become, errorOf, SERVER, SERVER_URL, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const ADVOCATE = signedIn(USERS.advocateX); // case a1 is against them
const REASON = 'A written reason, long enough.';

interface Move { to: CaseStatus; reason?: string | null; route?: Route | null; rulesVersion?: string | null }

const callSql = `select public.transition_case($1, $2::public.case_status, $3, $4::public.case_route, $5)::text as status`;
const callParams = (caseId: string, m: Move) => [caseId, m.to, m.reason ?? null, m.route ?? null, m.rulesVersion ?? null];

/** Tries a move on case a1 from any status, then undoes it. Returns the new status. */
// Setup only (approved by the user, via docket-af): issuing an order needs an order draft approved by two
// different officers (0014). The helper gives the case that draft before the move; the expected result is unchanged.
const seedApprovedOrder = (caseId: string) => db.query(
  `insert into public.drafts (case_id, kind, body, version, rules_version, amount_cents, status, approved_by_1, approved_by_2)
   values ($1, 'surrender_order', 'Setup: approved order', (select coalesce(max(version), 0) + 1 from public.drafts where case_id = $1), $2, 100, 'approved', $3, $4)`,
  [caseId, RULES_VERSION, USERS.officer, USERS.senior]);

const tryMove = (caller: Caller, from: CaseStatus, move: Move) => db.undo(async () => {
  await forceStatus(db, world.cases.a1, from);
  if (from === 'order_drafted' && move.to === 'order_issued') await seedApprovedOrder(world.cases.a1);
  await become(db, caller);
  return (await db.query<{ status: string }>(callSql, callParams(world.cases.a1, move)))[0]!.status;
});

const routeFor = (from: CaseStatus, to: CaseStatus): Route | undefined =>
  ROUTES.find((route) => ROUTE_TARGET_STATUS[route] === to && ROUTE_ALLOWED_FROM[route].includes(from));
/** The move with everything a route decision needs, if it is one. */
const complete = (from: CaseStatus, to: CaseStatus): Move => {
  const route = routeFor(from, to);
  return route ? { to, route, reason: REASON, rulesVersion: RULES_VERSION } : { to };
};

const ALL_PAIRS = CASE_STATUSES.flatMap((from) => CASE_STATUSES.map((to) => [from, to] as const));
/** Moves that aren't an officer's alone, as agreed for WP2. Every other move is officer only. */
const NOT_OFFICER_ONLY: Record<string, string[]> = {
  'awaiting_advocate -> advocate_responded': ['advocate', 'system'],
  'awaiting_advocate -> overdue': ['system'],
  'overdue -> advocate_responded': ['advocate', 'system'],
  'settlement_tracking -> reopened': ['officer', 'system'],
};
const CALLERS: Record<string, Caller> = { officer: OFFICER, advocate: ADVOCATE, system: SERVER };

describe('which moves are allowed (R21)', () => {
  it('T-R21: an illegal status move fails, for all 18 x 18 pairs and every caller', async () => {
    let refused = 0;
    for (const [from, to] of ALL_PAIRS) {
      if (isAllowedTransition(from, to)) continue;
      for (const [who, caller] of Object.entries(CALLERS)) {
        expect(await errorOf(tryMove(caller, from, { to })), `${who}: ${from} -> ${to}`).toBe('P0001 move_not_allowed');
        refused += 1;
      }
    }
    expect(refused).toBe((18 * 18 - 33) * 3);
  });

  it('T-R21: a legal move works for exactly the people who may make it', async () => {
    let allowed = 0;
    for (const [from, to] of ALL_PAIRS) {
      if (!isAllowedTransition(from, to)) continue;
      const may = NOT_OFFICER_ONLY[`${from} -> ${to}`] ?? ['officer'];
      for (const [who, caller] of Object.entries(CALLERS)) {
        const attempt = tryMove(caller, from, complete(from, to));
        if (may.includes(who)) {
          expect(await attempt, `${who}: ${from} -> ${to}`).toBe(to);
          allowed += 1;
        } else {
          expect(await errorOf(attempt), `${who}: ${from} -> ${to}`).toMatch(/^42501 (actor_not_allowed|R02_OFFICER_REQUIRED)$/);
        }
      }
    }
    expect(allowed).toBe(30 + 2 + 1 + 2 + 1); // 29 officer only + settlement_tracking, then the others
  });

  it('T-R21: nothing leaves a terminal status', async () => {
    for (const from of TERMINAL_STATUSES) {
      for (const to of CASE_STATUSES) expect(await errorOf(tryMove(OFFICER, from, complete(from, to)))).toContain('move_not_allowed');
    }
  });

  it('P: random walks stay on the status machine and leave a complete timeline', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom(...CASE_STATUSES), { maxLength: 25 }), async (targets) => {
      const [created] = await db.as<{ case_id: string }>(SERVER, 'select case_id from public.create_case($1)', [world.complainants.a]);
      const caseId = created!.case_id;
      const path: CaseStatus[] = ['received'];
      for (const to of targets) {
        const from = path.at(-1)!;
        const who = NOT_OFFICER_ONLY[`${from} -> ${to}`] ?? ['officer'];
        const attempt = db.as(who.includes('officer') ? OFFICER : SERVER, callSql, callParams(caseId, complete(from, to)));
        if (isAllowedTransition(from, to)) {
          await attempt;
          path.push(to);
        } else {
          expect(await errorOf(attempt)).toContain('move_not_allowed');
        }
      }
      const events = await db.query<{ from_status: string | null; to_status: string }>(
        `select from_status::text, to_status::text from public.case_events where case_id = $1 order by created_at`, [caseId]);
      expect(events).toEqual(path.map((to, i) => ({ from_status: path[i - 1] ?? null, to_status: to })));
      expect(await db.query('select status::text from public.cases where id = $1', [caseId])).toEqual([{ status: path.at(-1) }]);
    }), { numRuns: 60 });
  });
});

describe('route decisions (R02, G1, R22)', () => {
  it('T-R02: AI, system, complainants, advocates and other staff can never set a route', async () => {
    // The server and an advocate get as far as the route check; the others are stopped at the door.
    const others: [string, Caller, string][] = [
      ['system', SERVER, 'R02_OFFICER_REQUIRED'], ['advocate', ADVOCATE, 'R02_OFFICER_REQUIRED'],
      ['complainant', signedIn(USERS.complainantA), 'actor_not_allowed'],
      ['commissioner', signedIn(USERS.commissioner), 'actor_not_allowed'],
      ['admin', signedIn(USERS.admin), 'actor_not_allowed'], ['stranger', signedIn(STRANGER), 'actor_not_allowed'],
    ];
    for (const route of ROUTES) {
      for (const from of ROUTE_ALLOWED_FROM[route]) {
        for (const [who, caller, code] of others) {
          const move = { to: ROUTE_TARGET_STATUS[route], route, reason: REASON, rulesVersion: RULES_VERSION };
          expect(await errorOf(tryMove(caller, from, move)), `${who} ${route}`).toBe(`42501 ${code}`);
        }
      }
    }
    // AI isn't a kind of actor the database knows.
    expect(await db.query(`select 1 from unnest(enum_range(null::public.actor_type)) a where a::text = 'ai'`)).toEqual([]);
  });

  it('T-R02: both officer ranks can set a route', async () => {
    for (const id of [USERS.officer, USERS.senior]) {
      expect(await tryMove(signedIn(id), 'preliminary_enquiry', { to: 'ihadr', route: '53_5_ihadr', rulesVersion: RULES_VERSION })).toBe('ihadr');
    }
  });

  it('P: T-R02 accepts a reason exactly when validateRouteDecision() does', async () => {
    const reason = fc.oneof(
      fc.string({ unit: fc.constantFrom('a', ' ', '\n', ' ', 'é', '😀'), maxLength: 16 }),
      fc.constantFrom('', '123456789', '1234567890', '  123456789  ', '\t1234567890\n', '😀😀😀😀😀', '😀😀😀😀', '  😀😀😀😀  '),
    );
    const choice = fc.constantFrom(...ROUTES.flatMap((route) => ROUTE_ALLOWED_FROM[route].map((from) => ({ route, from }))));
    await fc.assert(fc.asyncProperty(choice, reason, async ({ route, from }, text) => {
      const { valid, errors } = validateRouteDecision({ route, actor: { type: 'officer', id: USERS.officer }, reason: text });
      const attempt = tryMove(OFFICER, from, { to: ROUTE_TARGET_STATUS[route], route, reason: text, rulesVersion: RULES_VERSION });
      if (valid) expect(await attempt).toBe(ROUTE_TARGET_STATUS[route]);
      else expect(await errorOf(attempt)).toBe(`P0001 ${errors[0]}`);
    }), { numRuns: 200 });
  });

  it('T-R02: a missing reason is refused where the route needs one', async () => {
    expect(await errorOf(tryMove(OFFICER, 'preliminary_enquiry',
      { to: 'rejected_no_substance', route: '53_4_a', reason: null, rulesVersion: RULES_VERSION }))).toBe('P0001 R02_REASON_REQUIRED');
  });

  it('refuses a route move without its route, with the wrong route, or a route on an ordinary move', async () => {
    const full = { reason: REASON, rulesVersion: RULES_VERSION };
    expect(await errorOf(tryMove(OFFICER, 'preliminary_enquiry', { to: 'ihadr', ...full }))).toBe('P0001 route_required');
    expect(await errorOf(tryMove(OFFICER, 'preliminary_enquiry', { to: 'ihadr', route: '53_4_b', ...full }))).toBe('P0001 route_mismatch');
    expect(await errorOf(tryMove(OFFICER, 'received', { to: 'preliminary_enquiry', route: '53_4_cd', ...full }))).toBe('P0001 route_not_allowed');
  });

  it('R22: records the rules version, and refuses a route decision without one', async () => {
    for (const rulesVersion of [null, '', '  ']) {
      expect(await errorOf(tryMove(OFFICER, 'preliminary_enquiry', { to: 'ihadr', route: '53_5_ihadr', rulesVersion })))
        .toBe('P0001 rules_version_required');
    }
    const [event] = await db.query(
      `select actor_type::text, actor_id, route::text, rules_version from public.case_events
       where case_id = $1 and to_status = 'awaiting_advocate'`, [world.cases.a1]);
    expect(event).toEqual({ actor_type: 'officer', actor_id: USERS.officer, route: '53_4_cd', rules_version: RULES_VERSION });
  });
});

describe('who is calling', () => {
  it('refuses anyone who is not signed in', async () => {
    expect(await errorOf(tryMove(ANON, 'received', { to: 'preliminary_enquiry' }))).toContain('permission denied for function');
    // Not even a move the server may make: a signed-out "authenticated" caller is not the server.
    for (const [from, to] of [['received', 'preliminary_enquiry'], ['awaiting_advocate', 'overdue']] as const) {
      expect(await errorOf(tryMove({ role: 'authenticated' }, from, { to })), `${from} -> ${to}`).toBe('42501 actor_not_allowed');
    }
  });

  it('R02: an officer move that names no officer is refused, even from inside', async () => {
    expect(await errorOf(db.undo(async () => {
      await forceStatus(db, world.cases.a1, 'preliminary_enquiry');
      await db.query(`select app.apply_transition($1, 'ihadr', 'officer', null, null, '53_5_ihadr', $2, now())`,
        [world.cases.a1, RULES_VERSION]);
    }))).toBe('42501 R02_OFFICER_REQUIRED');
  });

  it('refuses complainants, commissioners, admins and accounts with no role', async () => {
    for (const id of [USERS.complainantA, USERS.commissioner, USERS.admin, STRANGER]) {
      expect(await errorOf(tryMove(signedIn(id), 'received', { to: 'preliminary_enquiry' }))).toBe('42501 actor_not_allowed');
    }
  });

  it("tells an advocate nothing about a case that isn't theirs, or isn't theirs to see yet", async () => {
    const nowhere = '00000000-0000-4000-8000-00000000dead';
    for (const caseId of [world.cases.b1, world.cases.b2, nowhere]) {
      expect(await errorOf(db.tryAs(ADVOCATE, callSql, callParams(caseId, { to: 'advocate_responded' })))).toBe('P0001 case_not_found');
    }
    expect(await errorOf(db.tryAs(signedIn(USERS.advocateY), callSql, callParams(world.cases.b1, { to: 'advocate_responded' }))))
      .toBe('P0001 case_not_found');
  });

  it('says so when the case does not exist', async () => {
    expect(await errorOf(db.tryAs(OFFICER, callSql, callParams('00000000-0000-4000-8000-00000000dead', { to: 'ihadr' }))))
      .toBe('P0001 case_not_found');
  });

  it('records the server as system with no person', async () => {
    await db.undo(async () => {
      await become(db, SERVER);
      await db.query(callSql, callParams(world.cases.a1, { to: 'overdue' }));
      expect(await db.query(
        `select actor_type::text, actor_id from public.case_events where case_id = $1 and to_status = 'overdue'`, [world.cases.a1]))
        .toEqual([{ actor_type: 'system', actor_id: null }]);
    });
  });

  it('keeps the inner function out of reach of the API', async () => {
    const sql = `select app.apply_transition($1, 'overdue', 'system', null, null, null, null, now())`;
    for (const caller of [OFFICER, SERVER]) expect(await errorOf(db.tryAs(caller, sql, [world.cases.a1]))).toContain('permission denied');
  });
});

describe('nothing gets round it (risk 18)', () => {
  const direct = `update public.cases set status = 'closed_recovered'`;

  it('a direct status update fails for every API role', async () => {
    for (const caller of [ANON, OFFICER, signedIn(USERS.senior), signedIn(USERS.complainantA), SERVER]) {
      expect(await errorOf(db.tryAs(caller, direct))).toContain('permission denied');
    }
  });

  it('a direct status update fails even for the database owner', async () => {
    expect(await errorOf(db.undo(() => db.query(direct)))).toBe('42501 status_locked');
  });

  it('still fails if an API role is granted the column and fakes the marker', async () => {
    for (const caller of [OFFICER, SERVER]) {
      expect(await errorOf(db.undo(async () => {
        await db.run('grant update on public.cases to authenticated, service_role');
        await become(db, caller);
        await db.query(`select set_config('app.moving_case', $1, true)`, [world.cases.a1]);
        await db.query(`update public.cases set status = 'closed_recovered' where id = $1`, [world.cases.a1]);
      }))).toBe('42501 status_locked');
    }
  });

  it('a move unlocks only its own case, and only while it runs', async () => {
    expect(await errorOf(db.undo(async () => {
      await db.query(`select app.apply_transition($1, 'overdue', 'system', null, null, null, null, now())`, [world.cases.a1]);
      await db.query(`update public.cases set status = 'escalated' where id = $1`, [world.cases.a1]);
    }))).toBe('42501 status_locked');
  });

  it('a case can only start as received', async () => {
    expect(await errorOf(db.undo(() => db.query(
      `insert into public.cases (file_ref, tracking_pin_hash, complainant_id, status) values ('ACC/2026/999999', 'x', $1, 'ihadr')`,
      [world.complainants.a])))).toBe('42501 status_locked');
  });

  it('the timeline can only be added to, and only by the move itself', async () => {
    const insert = `insert into public.case_events (case_id, to_status, actor_type) values ($1, 'ihadr', 'system')`;
    for (const caller of [OFFICER, SERVER]) {
      expect(await errorOf(db.tryAs(caller, insert, [world.cases.a1]))).toContain('permission denied');
      expect(await errorOf(db.tryAs(caller, 'delete from public.case_events'))).toContain('permission denied');
    }
    for (const sql of [`update public.case_events set reason = 'x'`, 'delete from public.case_events', 'truncate public.case_events']) {
      expect(await errorOf(db.undo(() => db.query(sql))), sql).toBe('42501 append_only');
    }
  });
});

describe.runIf(SERVER_URL)('two officers at the same moment (real server only)', () => {
  it('one move wins and the other sees the new status', async () => {
    const [created] = await db.as<{ case_id: string }>(SERVER, 'select case_id from public.create_case($1)', [world.complainants.a]);
    const caseId = created!.case_id;
    const second = await db.connect();
    await inTransaction(db, async () => { await forceStatus(db, caseId, 'ledger_review'); });

    const results = await Promise.allSettled([
      db.as(OFFICER, callSql, callParams(caseId, { to: 'investigation' })),
      second.as(signedIn(USERS.senior), callSql, callParams(caseId, complete('ledger_review', 'ihadr'))),
    ]);
    await second.close();
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').map((r) => (r.reason as Error).message)).toEqual(['move_not_allowed']);
  });
});
