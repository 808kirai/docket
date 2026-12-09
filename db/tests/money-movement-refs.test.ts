// A statement row counts once per direction: the database refuses the same row, in the same case, in the same
// direction, twice. It does not refuse the same row in two directions: the save's pre-check does that, and the
// concurrent case is a residual risk (see db/migrations/0021_money_movement_refs.sql).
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
  values ($1, $2, 450000, '2026-11-02', $3)`;

// Each test runs inside a transaction that is always undone, so tests do not see each other's rows.
describe('a statement row counts once per direction', () => {
  it('the same statement row, in the same case and the same direction, is refused as a duplicate', async () => {
    const ref = `doc:${DOC}#row:1`;
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'client_to_advocate', ref]);
      expect(await errorOf(db.query(INSERT, [world.cases.a1, 'client_to_advocate', ref]))).toMatch(/^23505 /);
    });
  });

  it('the same statement row in a different direction is accepted by the database; the save pre-check refuses it', async () => {
    const ref = `doc:${DOC}#row:2`;
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'client_to_advocate', ref]);
      await expect(db.query(INSERT, [world.cases.a1, 'advocate_to_client', ref])).resolves.toBeDefined();
    });
  });

  it('the same statement row may count once in each of two cases', async () => {
    const ref = `doc:${DOC}#row:3`;
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'client_to_advocate', ref]);
      await expect(db.query(INSERT, [world.cases.b1, 'client_to_advocate', ref])).resolves.toBeDefined();
    });
  });

  it('two different statement rows of the same case are both allowed', async () => {
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'client_to_advocate', `doc:${DOC}#row:4`]);
      await expect(db.query(INSERT, [world.cases.a1, 'client_to_advocate', `doc:${DOC}#row:5`])).resolves.toBeDefined();
    });
  });

  it('two manual entries with the same source, in the same direction, are both allowed: they are not statement rows', async () => {
    await db.undo(async () => {
      await db.query(INSERT, [world.cases.a1, 'client_to_advocate', 'manual:officer']);
      await expect(db.query(INSERT, [world.cases.a1, 'client_to_advocate', 'manual:officer'])).resolves.toBeDefined();
    });
  });
});
