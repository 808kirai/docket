// A statement row counts once: the database refuses a second money movement for the same row of the same case.
// Manual entries are not statement rows, so they may repeat.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type World } from './fixture';
import { errorOf, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const DOC = '3c8e1f2a-6b5d-4e7a-9f10-2d4c8b7a1e55';
const INSERT = `insert into public.money_movements (case_id, direction, amount_cents, occurred_on, source_ref)
  values ($1, 'client_to_advocate', 450000, '2026-11-02', $2)`;

// Each test runs inside a transaction that is always undone, so tests do not see each other's rows.
describe('a statement row counts once', () => {
  it('a second movement for the same statement row of the same case is refused as a duplicate', async () => {
    const ref = `doc:${DOC}#row:1`;
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, ref]);
      expect(await errorOf(db.query(INSERT, [world.cases.a1, ref]))).toMatch(/^23505 /);
    });
  });

  it('the same statement row may count once in each of two cases', async () => {
    const ref = `doc:${DOC}#row:2`;
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, ref]);
      await expect(db.query(INSERT, [world.cases.b1, ref])).resolves.toBeDefined();
    });
  });

  it('two different statement rows of the same case are both allowed', async () => {
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, `doc:${DOC}#row:3`]);
      await expect(db.query(INSERT, [world.cases.a1, `doc:${DOC}#row:4`])).resolves.toBeDefined();
    });
  });

  it('two manual entries with the same source are both allowed: they are not statement rows', async () => {
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'manual:officer']);
      await expect(db.query(INSERT, [world.cases.a1, 'manual:officer'])).resolves.toBeDefined();
    });
  });
});
