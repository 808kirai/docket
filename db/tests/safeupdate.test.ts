// Hosted Supabase loads safeupdate on API connections: an UPDATE or DELETE with no WHERE is refused there, even inside
// a function. Neither PGlite nor the CI Postgres has the extension, so this reads every function body that the
// migrations leave in the database and looks for such a statement.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db.close());

/** The UPDATE and DELETE statements in a function body that have no WHERE of their own. */
function withoutWhere(body: string): string[] {
  const code = body.replace(/--.*$/gm, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''");
  const statements = code.match(/\b(?:update\s+(?:only\s+)?[\w."]+(?:\s+(?:as\s+)?(?!set\b)\w+)?\s+set\b|delete\s+from\s+(?:only\s+)?[\w."]+)[^;]*/gi) ?? [];
  return statements.filter((statement) => {
    // A WHERE inside brackets belongs to a sub-query, not to this statement.
    let own = statement;
    for (let before = ''; before !== own;) { before = own; own = own.replace(/\([^()]*\)/g, ' '); }
    return !/\bwhere\b/i.test(own);
  });
}

describe('the check itself', () => {
  it('finds an update or delete with no WHERE', () => {
    expect(withoutWhere('begin update public.timer_state set a = 1 returning a into x; end')).toHaveLength(1);
    expect(withoutWhere('begin delete from public.things; end')).toHaveLength(1);
    expect(withoutWhere('begin update public.t set a = (select b from c where c.id = 1); end')).toHaveLength(1);
  });

  it('accepts one with a WHERE, an upsert, and a row lock', () => {
    expect(withoutWhere('begin update public.t as x set a = 1 where x.id = 2; delete from public.t where id = 3; end')).toEqual([]);
    expect(withoutWhere('begin insert into public.t values (1) on conflict (id) do update set a = 1; end')).toEqual([]);
    expect(withoutWhere('begin select a into x from public.t for update; end')).toEqual([]);
  });
});

describe('every database function works with safeupdate loaded', () => {
  it('no function updates or deletes without a WHERE', async () => {
    const functions = await db.query<{ name: string; body: string }>(
      `select p.oid::regprocedure::text as name, p.prosrc as body from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app')`);
    expect(functions.map((f) => f.name)).toContain('skip_demo_clock(integer)');
    const found = functions.flatMap((f) => withoutWhere(f.body).map((statement) => `${f.name}: ${statement.replace(/\s+/g, ' ')}`));
    expect(found).toEqual([]);
  });

  it('skip_demo_clock keeps its security settings and who may run it', async () => {
    const [row] = await db.query<{ definer: boolean; config: string; officer: boolean; anon: boolean }>(
      `select prosecdef as definer, array_to_string(proconfig, ',') as config,
              has_function_privilege('authenticated', oid, 'execute') as officer,
              has_function_privilege('anon', oid, 'execute') as anon
         from pg_proc where oid = 'public.skip_demo_clock(integer)'::regprocedure`);
    expect(row).toEqual({ definer: true, config: 'search_path=""', officer: true, anon: false });
  });
});
