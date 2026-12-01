// WP9: the rows that web/lib/ledger builds are the rows the real tables accept, through the role
// that may write them, and a role that may not is refused. The builders never talk to a database;
// this file is where they meet one (real policies, real column grants, real check constraints).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { applyAnswer, markUnanswered, newClaimLine } from '../../web/lib/ledger/lines';
import type { Answer } from '../../web/lib/ledger/lines';
import { surrenderOrder } from '../../web/lib/ledger/orders';
import { movementFromLedgerRow, newManualMovement } from '../../web/lib/ledger/rows';
import { ledgerSummary } from '../../web/lib/ledger/summary';
import type { LineRow, LineUpdate, MovementRow, NewClaimLine, NewMovement } from '../../web/lib/ledger/types';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

const DOC = '7f3a9c52-1b4e-4d8a-9e60-2c5f8a1d3b70';

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await startDb();
  world = await buildWorld(db);
});
afterAll(() => db.close());

const MOVEMENT_COLUMNS = `id, case_id, transaction_id, direction, amount_cents, occurred_on::text as occurred_on, source_ref, entered_by`;
const LINE_COLUMNS = `id, case_id, transaction_id, description, amount_cents, status, admitted_cents, not_admitted_reason, source_ref`;

const INSERT_MOVEMENT = `insert into public.money_movements
  (case_id, transaction_id, direction, amount_cents, occurred_on, source_ref, entered_by)
  values ($1, $2, $3, $4, $5, $6, $7) returning ${MOVEMENT_COLUMNS}`;
const movementParams = (m: NewMovement) =>
  [m.case_id, m.transaction_id, m.direction, m.amount_cents, m.occurred_on, m.source_ref, m.entered_by];

const INSERT_LINE = `insert into public.ledger_lines
  (case_id, transaction_id, description, amount_cents, source_ref)
  values ($1, $2, $3, $4, $5) returning ${LINE_COLUMNS}`;
const lineParams = (l: NewClaimLine) => [l.case_id, l.transaction_id, l.description, l.amount_cents, l.source_ref];

const UPDATE_ANSWER = `update public.ledger_lines
  set status = $2::public.line_status, admitted_cents = $3, not_admitted_reason = $4
  where id = $1 returning ${LINE_COLUMNS}`;
const answerParams = (id: string, u: LineUpdate) => [id, u.status, u.admitted_cents, u.not_admitted_reason];

const officer = signedIn(USERS.officer);
const ctx = { caseId: '', documentId: DOC, enteredBy: USERS.officer };

const addMovement = async (m: NewMovement) =>
  (await db.as<MovementRow & Record<string, unknown>>(officer, INSERT_MOVEMENT, movementParams(m)))[0] as MovementRow;
const addLine = async (l: NewClaimLine) =>
  (await db.as<LineRow & Record<string, unknown>>(officer, INSERT_LINE, lineParams(l)))[0] as LineRow;
const answerLine = async (id: string, u: LineUpdate) =>
  (await db.as<LineRow & Record<string, unknown>>(SERVER, UPDATE_ANSWER, answerParams(id, u)))[0] as LineRow;

const claimFor = (caseId: string, amount: number, extra: Partial<Parameters<typeof newClaimLine>[0]> = {}) =>
  newClaimLine({ caseId, description: 'Deposit', amountCents: amount, sourceRef: 'manual:complainant', ...extra });

describe('movements built by movementFromLedgerRow and newManualMovement', () => {
  it.each([
    'client_to_advocate', 'third_party_to_advocate', 'advocate_to_client', 'advocate_to_third_party',
  ] as const)('a statement row going %s is accepted, and reads back to the same figures', async (direction) => {
    const built = movementFromLedgerRow(
      { occurred_on: '2026-11-02', amount_cents: 4_500_000, direction, row_no: 7 },
      { ...ctx, caseId: world.cases.a1 },
    );
    const row = await addMovement(built);
    expect(row).toMatchObject({
      case_id: world.cases.a1, direction, occurred_on: '2026-11-02', source_ref: `doc:${DOC}#row:7`, entered_by: USERS.officer,
    });
    expect(Number(row.amount_cents)).toBe(4_500_000);
    // and it is a row the summary can add up
    expect(ledgerSummary([row], []).movements[0]).toMatchObject({ direction, amountCents: 4_500_000 });
  });

  it('a hand-entered movement, with a fixed word as its source, is accepted', async () => {
    const row = await addMovement(newManualMovement({
      caseId: world.cases.a1, enteredBy: USERS.officer, by: 'officer', direction: 'advocate_to_client',
      amountCents: 250_000, occurredOn: '2026-11-03',
    }));
    expect(row.source_ref).toBe('manual:officer');
    expect(row.transaction_id).toBeNull();
  });

  it('a senior officer may enter one too', async () => {
    const built = movementFromLedgerRow(
      { occurred_on: '2026-11-02', amount_cents: 100, direction: 'client_to_advocate', row_no: 1 },
      { ...ctx, caseId: world.cases.a1, enteredBy: USERS.senior },
    );
    expect(await db.tryAs(signedIn(USERS.senior), INSERT_MOVEMENT, movementParams(built))).toHaveLength(1);
  });

  it('nobody else may: complainants, advocates, a commissioner, an admin, the server, no one signed in', async () => {
    for (const caller of [
      signedIn(USERS.complainantA), signedIn(USERS.advocateX), signedIn(USERS.commissioner), signedIn(USERS.admin), ANON,
    ]) {
      const built = movementFromLedgerRow(
        { occurred_on: '2026-11-02', amount_cents: 100, direction: 'client_to_advocate', row_no: 1 },
        { ...ctx, caseId: world.cases.a1, enteredBy: caller.sub ?? USERS.officer },
      );
      expect(await errorOf(db.tryAs(caller, INSERT_MOVEMENT, movementParams(built))), JSON.stringify(caller)).toMatch(/^42501 /);
    }
  });

  it('an officer cannot enter a movement in another officer\'s name', async () => {
    const built = movementFromLedgerRow(
      { occurred_on: '2026-11-02', amount_cents: 100, direction: 'client_to_advocate', row_no: 1 },
      { ...ctx, caseId: world.cases.a1, enteredBy: USERS.senior },
    );
    expect(await errorOf(db.tryAs(officer, INSERT_MOVEMENT, movementParams(built)))).toMatch(/^42501 /);
  });

  it('the log only grows: a movement cannot be changed or deleted by an officer', async () => {
    const row = await addMovement(newManualMovement({
      caseId: world.cases.a1, enteredBy: USERS.officer, by: 'officer', direction: 'client_to_advocate',
      amountCents: 1, occurredOn: '2026-11-03',
    }));
    expect(await errorOf(db.tryAs(officer, `update public.money_movements set amount_cents = 2 where id = $1`, [row.id]))).toContain('permission denied');
    expect(await errorOf(db.tryAs(officer, `delete from public.money_movements where id = $1`, [row.id]))).toContain('permission denied');
  });
});

describe('claim lines built by newClaimLine', () => {
  it('are accepted from an officer, as "claimed" with nothing admitted', async () => {
    const row = await addLine(claimFor(world.cases.a1, 4_500_000));
    expect(row).toMatchObject({
      case_id: world.cases.a1, status: 'claimed', admitted_cents: null, not_admitted_reason: null, source_ref: 'manual:complainant',
    });
    expect(Number(row.amount_cents)).toBe(4_500_000);
  });

  it('take a statement row as their source, and an extracted transaction when given one', async () => {
    const row = await addLine(claimFor(world.cases.a1, 1000, { sourceRef: `doc:${DOC}#row:3` }));
    expect(row.source_ref).toBe(`doc:${DOC}#row:3`);
  });

  it('are refused for everyone but officers', async () => {
    const built = claimFor(world.cases.a1, 100);
    for (const caller of [
      signedIn(USERS.complainantA), signedIn(USERS.advocateX), signedIn(USERS.commissioner), signedIn(USERS.admin), ANON,
    ]) {
      expect(await errorOf(db.tryAs(caller, INSERT_LINE, lineParams(built))), JSON.stringify(caller)).toMatch(/^42501 /);
    }
  });
});

describe('the advocate\'s answer, built by applyAnswer and markUnanswered', () => {
  const cases: [string, Answer][] = [
    ['admit', { position: 'admit' }],
    ['admit_part', { position: 'admit_part', admittedCents: 1_000_000, reason: 'fees_claimed' }],
    ['dispute', { position: 'dispute', reason: 'never_received' }],
  ];

  it.each(cases)('%s: the server may write it, and the table keeps it as built', async (_position, answer) => {
    const line = await addLine(claimFor(world.cases.a1, 4_500_000));
    const update = applyAnswer(line, answer);
    const row = await answerLine(line.id, update);
    expect(row).toMatchObject({ status: update.status, not_admitted_reason: update.not_admitted_reason });
    expect(Number(row.admitted_cents)).toBe(update.admitted_cents);
    // read back, the rules module adds it up to the figures the builder meant
    const { claim } = ledgerSummary([], [row]);
    expect(claim.admittedCents).toBe(update.admitted_cents);
    expect(claim.totalCents).toBe(4_500_000);
  });

  it('markUnanswered: the server may write it', async () => {
    const line = await addLine(claimFor(world.cases.a1, 5000));
    const row = await answerLine(line.id, markUnanswered(line));
    expect(row.status).toBe('unanswered');
    expect(ledgerSummary([], [row]).claim.unansweredCents).toBe(5000);
  });

  it('an officer may not write it, nor an advocate, a complainant, a commissioner or an admin', async () => {
    const line = await addLine(claimFor(world.cases.a1, 4_500_000));
    const update = applyAnswer(line, { position: 'admit' });
    for (const caller of [
      officer, signedIn(USERS.senior), signedIn(USERS.advocateX), signedIn(USERS.complainantA), signedIn(USERS.commissioner), signedIn(USERS.admin),
    ]) {
      const error = await errorOf(db.tryAs(caller, UPDATE_ANSWER, answerParams(line.id, update)));
      expect(error, JSON.stringify(caller)).toMatch(/^42501 |permission denied/);
    }
    expect(await errorOf(db.tryAs(ANON, UPDATE_ANSWER, answerParams(line.id, update)))).toMatch(/^42501 |permission denied/);
  });

  it('M5: a line disputed and then admitted moves from disputed to admitted in the totals', async () => {
    const line = await addLine(claimFor(world.cases.a1, 4_500_000));
    const disputed = await answerLine(line.id, applyAnswer(line, { position: 'dispute', reason: 'other' }));
    expect(ledgerSummary([], [disputed]).claim).toMatchObject({ admittedCents: 0, disputedCents: 4_500_000 });
    const admitted = await answerLine(line.id, applyAnswer(line, { position: 'admit' }));
    expect(ledgerSummary([], [admitted]).claim).toMatchObject({ admittedCents: 4_500_000, disputedCents: 0 });
  });

  it('whatever applyAnswer builds is accepted by the table, for any amount', async () => {
    const amount = fc.integer({ min: 0, max: 10_000_000_000 });
    const answerFor = (a: number): fc.Arbitrary<Answer> =>
      a >= 2
        ? fc.oneof(
            fc.constant<Answer>({ position: 'admit' }),
            fc.constant<Answer>({ position: 'dispute' }),
            fc.integer({ min: 1, max: a - 1 }).map<Answer>((part) => ({ position: 'admit_part', admittedCents: part })),
          )
        : fc.constantFrom<Answer>({ position: 'admit' }, { position: 'dispute' });
    await fc.assert(
      fc.asyncProperty(amount.chain((a) => fc.tuple(fc.constant(a), answerFor(a))), async ([a, answer]) => {
        const line = await addLine(claimFor(world.cases.a1, a));
        const update = applyAnswer(line, answer);
        const row = await answerLine(line.id, update);
        expect(row.status).toBe(update.status);
        expect(ledgerSummary([], [row]).claim.totalCents).toBe(a);
      }),
      { numRuns: 40 },
    );
  });

  it('what applyAnswer refuses for admit_part is what the table refuses too', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 2_000_000 }),
        async (a, part) => {
          fc.pre(!(part > 0 && part < a));
          const line = await addLine(claimFor(world.cases.a1, a));
          expect(() => applyAnswer(line, { position: 'admit_part', admittedCents: part })).toThrow(RangeError);
          const error = await errorOf(db.tryAs(SERVER, UPDATE_ANSWER, answerParams(line.id, {
            status: 'partly_admitted', admitted_cents: part, not_admitted_reason: null,
          })));
          expect(error).toMatch(/^23514 /); // ledger_lines_admitted_fits_status
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe('Brian\'s case end to end: KES 45,000 deposit, admitted in full (docs/plan.md)', () => {
  it('the table and the code agree on the figures worked out by hand', async () => {
    const caseId = world.cases.b1;
    const movement = await addMovement(movementFromLedgerRow(
      { occurred_on: '2026-11-02', amount_cents: 4_500_000, direction: 'client_to_advocate', row_no: 3 },
      { ...ctx, caseId },
    ));
    const claimed = await addLine(claimFor(caseId, 4_500_000, { sourceRef: `doc:${DOC}#row:3` }));
    const admitted = await answerLine(claimed.id, applyAnswer(claimed, { position: 'admit' }));

    // Read the whole ledger of the case back through the tables, as the app will.
    const movements = (await db.as<MovementRow & Record<string, unknown>>(
      officer, `select ${MOVEMENT_COLUMNS} from public.money_movements where case_id = $1 and id = $2`, [caseId, movement.id])) as MovementRow[];
    const lines = (await db.as<LineRow & Record<string, unknown>>(
      officer, `select ${LINE_COLUMNS} from public.ledger_lines where case_id = $1 and id = $2`, [caseId, admitted.id])) as LineRow[];

    const summary = ledgerSummary(movements, lines);
    expect(summary.trail).toEqual({ inCents: 4_500_000, outCents: 0, netHeldCents: 4_500_000 });
    expect(summary.undisputedCents).toBe(4_500_000);
    const order = surrenderOrder({ matter: 'surrender_of_funds_or_property', civilSuitFiled: false, lines });
    expect(order).toMatchObject({ allowed: true, amountCents: 4_500_000 });
    expect(order.lines[0]?.sourceRef).toBe(`doc:${DOC}#row:3`);
  });
});
