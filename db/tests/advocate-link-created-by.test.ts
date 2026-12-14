// 0024: the officer who made an advocate's reply link is recorded on it, and the audit row names them. The server
// writes with the service key, so auth.uid() is null and the database cannot work the officer out: the server passes
// the id, and the service role may set that one column.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { errorOf, SERVER, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const HASH = (n: number) => `c${n}`.padEnd(64, '0');
const FUTURE = '2099-01-01T00:00:00Z';

async function makeLink(createdBy: string | null, n: number): Promise<string> {
  const columns = createdBy === null ? '' : ', created_by';
  const values = createdBy === null ? '' : ', $5';
  const params: unknown[] = [world.cases.a1, world.advocates.x, HASH(n), FUTURE];
  if (createdBy !== null) params.push(createdBy);
  const [row] = await db.as<{ id: string }>(SERVER,
    `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at${columns}) values ($1, $2, $3, $4${values}) returning id`, params);
  return row!.id;
}

describe('the officer who made an advocate link (0024)', () => {
  it('the service role may set created_by, and the link row names the officer', async () => {
    await db.undo(async () => {
      const id = await makeLink(USERS.officer, 1);
      const [row] = await db.as<{ created_by: string | null }>(SERVER, 'select created_by from public.advocate_links where id = $1', [id]);
      expect(row!.created_by).toBe(USERS.officer);
    });
  });

  it('the audit row of the insert names the officer in the row it records', async () => {
    await db.undo(async () => {
      const id = await makeLink(USERS.officer, 2);
      const rows = await db.as<{ action: string; created_by: string | null }>(SERVER,
        `select action, after ->> 'created_by' as created_by from public.audit_log where entity = 'advocate_links' and entity_id = $1`, [id]);
      expect(rows).toEqual([{ action: 'insert', created_by: USERS.officer }]);
    });
  });

  it('a link made without an officer keeps created_by empty, as before', async () => {
    await db.undo(async () => {
      const id = await makeLink(null, 3);
      const [row] = await db.as<{ created_by: string | null }>(SERVER, 'select created_by from public.advocate_links where id = $1', [id]);
      expect(row!.created_by).toBeNull();
    });
  });

  it('created_by must be a real user', async () => {
    await db.undo(async () => {
      expect(await errorOf(db.as(SERVER, `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at, created_by)
        values ($1, $2, $3, $4, '99999999-9999-4999-8999-999999999999')`, [world.cases.a1, world.advocates.x, HASH(4), FUTURE])))
        .toMatch(/foreign key|violates/);
    });
  });

  it('the grant is only the one column: the service role gets no other new insert right', async () => {
    const [row] = await db.as<{ id: boolean; created_at: boolean; created_by: boolean; used_at: boolean }>(SERVER, `select
      has_column_privilege('service_role', 'public.advocate_links', 'id', 'INSERT') as id,
      has_column_privilege('service_role', 'public.advocate_links', 'created_at', 'INSERT') as created_at,
      has_column_privilege('service_role', 'public.advocate_links', 'created_by', 'INSERT') as created_by,
      has_column_privilege('service_role', 'public.advocate_links', 'used_at', 'INSERT') as used_at`, []);
    expect(row).toEqual({ id: false, created_at: false, created_by: true, used_at: false });
  });
});
