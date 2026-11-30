// Rows that point at each other must belong to the same case, and a statement row keeps its date.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type World } from './fixture';
import { errorOf, SERVER, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const one = async (sql: string, params: unknown[]): Promise<string> => (await db.query<{ id: string }>(sql, params))[0]!.id;
const undo = (sql: string, params: unknown[]) => db.undo(() => db.query(sql, params));

describe('statement dates', () => {
  const insert = (completedAt: string | null, occurredOn: string | null) => undo(
    `insert into public.extracted_transactions (case_id, document_id, row_no, occurred_on, completed_at)
     values ($1, (select id from public.documents where case_id = $1 limit 1), 99, $2::date, $3::timestamptz)`,
    [world.cases.a1, occurredOn, completedAt]);

  it('a bank row may have a date and no time', async () => {
    await insert(null, '2026-11-02');
  });

  it('a row always has its date', async () => {
    expect(await errorOf(insert(null, null))).toMatch(/^23502 /);
    expect(await errorOf(insert('2026-11-02T09:00:00+03:00', null))).toMatch(/^23502 /);
  });

  it('a time must fall on the date, in Nairobi', async () => {
    await insert('2026-11-02T09:00:00+03:00', '2026-11-02');
    expect(await errorOf(insert('2026-11-02T09:00:00+03:00', '2026-11-03'))).toMatch(/^23514 /);
    expect(await errorOf(insert('2026-11-02T09:00:00+03:00', '2026-11-01'))).toMatch(/^23514 /);
  });

  it('the day turns at 21:00 UTC, which is midnight in Nairobi', async () => {
    await insert('2026-11-02T20:59:59.999Z', '2026-11-02');
    await insert('2026-11-02T21:00:00Z', '2026-11-03');
    expect(await errorOf(insert('2026-11-02T20:59:59.999Z', '2026-11-03'))).toMatch(/^23514 /);
    expect(await errorOf(insert('2026-11-02T21:00:00Z', '2026-11-02'))).toMatch(/^23514 /);
  });

  it('P: a time and a date are stored together exactly when the date is the Nairobi date of the time', async () => {
    const instant = fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) });
    const nairobiDate = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
    await fc.assert(fc.asyncProperty(instant, fc.integer({ min: -1, max: 1 }), async (ms, offsetDays) => {
      const claimed = new Date(Date.parse(nairobiDate(ms)) + offsetDays * 86_400_000).toISOString().slice(0, 10);
      const stored = await insert(new Date(ms).toISOString(), claimed).then(() => true, () => false);
      expect(stored).toBe(offsetDays === 0);
    }), { numRuns: 150 });
  });
});

describe('a row can only point at a row of its own case', () => {
  let a1: { transaction: string; line: string; document: string; response: string };
  let b: { transaction: string; line: string; document: string };
  beforeAll(async () => {
    const find = async (caseId: string) => ({
      transaction: await one('select t.id from public.extracted_transactions t where t.case_id = $1', [caseId]),
      line: await one('select id from public.ledger_lines where case_id = $1', [caseId]),
      document: await one(`select id from public.documents where case_id = $1 and uploader_role = 'complainant'`, [caseId]),
    });
    a1 = { ...(await find(world.cases.a1)), response: await one('select id from public.advocate_responses where case_id = $1', [world.cases.a1]) };
    b = await find(world.cases.b1);
  });

  const movement = (caseId: string, transaction: string | null) => undo(
    `insert into public.money_movements (case_id, transaction_id, direction, amount_cents, occurred_on, source_ref)
     values ($1, $2, 'client_to_advocate', 1, '2026-11-02', 'x')`, [caseId, transaction]);
  const line = (caseId: string, transaction: string | null) => undo(
    `insert into public.ledger_lines (case_id, transaction_id, description, amount_cents, source_ref) values ($1, $2, 'x', 1, 'x')`,
    [caseId, transaction]);

  it('a money movement and a claim line may point at a statement row of their own case, or none', async () => {
    for (const add of [movement, line]) {
      await add(world.cases.a1, a1.transaction);
      await add(world.cases.a1, null);
    }
  });

  it("neither may point at another case's statement row", async () => {
    for (const add of [movement, line]) expect(await errorOf(add(world.cases.a1, b.transaction))).toMatch(/^23503 /);
  });

  it("a statement row must be in the same case as its document", async () => {
    const row = (caseId: string, document: string) => undo(
      `insert into public.extracted_transactions (case_id, document_id, row_no, occurred_on) values ($1, $2, 99, '2026-11-02')`, [caseId, document]);
    await row(world.cases.a1, a1.document);
    expect(await errorOf(row(world.cases.a1, b.document))).toMatch(/^23503 /);
    expect(await errorOf(row(world.cases.b1, a1.document))).toMatch(/^23503 /);
  });

  it("an answer line must have its response, its claim line and its evidence in one case", async () => {
    // a1's response has already answered a1's only claim line, so use a new claim line.
    const answer = (caseId: string, ledgerLineCase: string, evidence: string | null) => db.undo(async () => {
      const claim = await one(
        `insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, 'x', 1, 'x') returning id`, [ledgerLineCase]);
      await db.query(
        `insert into public.response_lines (case_id, response_id, ledger_line_id, position, evidence_doc_id) values ($1, $2, $3, 'dispute', $4)`,
        [caseId, a1.response, claim, evidence]);
    });
    await answer(world.cases.a1, world.cases.a1, null);
    await answer(world.cases.a1, world.cases.a1, a1.document);
    expect(await errorOf(answer(world.cases.a1, world.cases.b1, null))).toMatch(/^23503 /); // another case's claim line
    expect(await errorOf(answer(world.cases.b1, world.cases.b1, null))).toMatch(/^23503 /); // another case's response
    expect(await errorOf(answer(world.cases.a1, world.cases.a1, b.document))).toMatch(/^23503 /); // another case's evidence
  });

  it('the server still saves statement rows and answer lines, and the same-case rule binds it too', async () => {
    const statementRow = (caseId: string) => db.tryAs(SERVER,
      `insert into public.extracted_transactions (case_id, document_id, row_no, occurred_on) values ($1, $2, 99, '2026-11-02') returning id`,
      [caseId, a1.document]);
    expect(await statementRow(world.cases.a1)).toHaveLength(1);
    expect(await errorOf(statementRow(world.cases.b1))).toMatch(/^23503 /);

    const answerLine = (claimCase: string) => db.tryAs(SERVER,
      `with claim as (insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, 'x', 1, 'x') returning id)
       insert into public.response_lines (case_id, response_id, ledger_line_id, position)
       select $2, $3, claim.id, 'dispute' from claim returning id`,
      [claimCase, world.cases.a1, a1.response]);
    expect(await answerLine(world.cases.a1)).toHaveLength(1);
    expect(await errorOf(answerLine(world.cases.b1))).toMatch(/^23503 /);
  });

  it("a Help Form's PDF is a document of its own case", async () => {
    const pdf = (document: string) => undo('update public.help_forms set pdf_doc_id = $2 where case_id = $1', [world.cases.a1, document]);
    await pdf(a1.document);
    expect(await errorOf(pdf(b.document))).toMatch(/^23503 /);
  });
});
