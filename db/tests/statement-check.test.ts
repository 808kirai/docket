// documents.statement_check (migration 0019): the parser's check, set once at insert by the officer. Only the three
// values are accepted, and nobody can change the column afterwards.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { errorOf, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await startDb();
  world = await buildWorld(db);
});
afterAll(() => db.close());

const INSERT = `insert into public.documents (case_id, uploader_role, storage_path, sha256, statement_check)
  values ($1, (select role from public.users where id = auth.uid()), 'statements/x.pdf', repeat('b', 64), $2)
  returning id`;

describe('statement_check: set once, at insert, by the officer', () => {
  it.each(['ok', 'inconsistent', 'unchecked'])('an officer saves a document with %s', async (value) => {
    for (const id of [USERS.officer, USERS.senior]) {
      expect(await db.tryAs(signedIn(id), INSERT, [world.cases.a1, value])).toHaveLength(1);
    }
  });

  it('a value that is not one of the three is refused', async () => {
    expect(await errorOf(db.tryAs(signedIn(USERS.officer), INSERT, [world.cases.a1, 'fake']))).toMatch(/^23514 /);
    expect(await errorOf(db.tryAs(signedIn(USERS.officer), INSERT, [world.cases.a1, 'verified']))).toMatch(/^23514 /);
  });

  it('the column may be left empty (documents that are not statements)', async () => {
    const rows = await db.tryAs(signedIn(USERS.officer), INSERT, [world.cases.a1, null]);
    expect(rows).toHaveLength(1);
  });

  it('nobody can change it afterwards: an officer\'s update of the column is refused', async () => {
    const [row] = await db.tryAs<{ id: string }>(signedIn(USERS.officer), INSERT, [world.cases.a1, 'ok']);
    expect(await errorOf(db.tryAs(signedIn(USERS.officer),
      `update public.documents set statement_check = 'inconsistent' where id = $1 returning id`, [row!.id]))).toMatch(/^42501 /);
  });

  it('a complainant or an advocate cannot save a document with a check', async () => {
    for (const id of [USERS.complainantA, USERS.advocateX]) {
      expect(await errorOf(db.tryAs(signedIn(id), INSERT, [world.cases.a1, 'ok']))).toMatch(/^42501 /);
    }
  });
});
