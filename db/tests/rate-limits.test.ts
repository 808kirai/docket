// 0028: the shared rate limit. public.hit_rate_limit counts one try per call in a fixed window and says whether it
// is allowed. Checked here: the count, the limit, a new window starting fresh, old rows cleaned away, keys that could
// hold personal data refused, and that only the server (service_role) may call it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db.close());

const DAY = 86_400;
let n = 0;
/** A fresh key in the allowed shape: a kind and 64 hex characters. */
const freshKey = (kind = 'test') => `${kind}:${(++n).toString(16).padStart(64, '0')}`;

const hit = async (key: string, limit: number, windowSeconds = DAY): Promise<boolean> => {
  const [row] = await db.as<{ ok: boolean }>(SERVER, 'select public.hit_rate_limit($1, $2, $3) as ok', [key, limit, windowSeconds]);
  return row!.ok;
};
const rows = (key: string) => db.query<{ count: number; window_start: Date | string }>(
  'select count, window_start from app.rate_limits where key = $1 order by window_start', [key]);

describe('hit_rate_limit: counting', () => {
  it('allows up to the limit in one window, then refuses', async () => {
    const key = freshKey();
    const answers: boolean[] = [];
    for (let i = 0; i < 5; i++) answers.push(await hit(key, 3));
    expect(answers).toEqual([true, true, true, false, false]);
  });

  it('keeps one row per key and window, and stops counting just past the limit', async () => {
    const key = freshKey();
    for (let i = 0; i < 6; i++) await hit(key, 2);
    const found = await rows(key);
    expect(found).toHaveLength(1);
    expect(found[0]!.count).toBe(3);
  });

  it('counts each key on its own', async () => {
    const a = freshKey();
    const b = freshKey();
    expect(await hit(a, 1)).toBe(true);
    expect(await hit(a, 1)).toBe(false);
    expect(await hit(b, 1)).toBe(true);
  });

  it('starts the window at a whole multiple of its length (UTC)', async () => {
    const key = freshKey();
    await hit(key, 5, 3600);
    const [row] = await db.query<{ aligned: boolean }>(
      `select extract(epoch from window_start)::bigint % 3600 = 0 and window_start <= now()
              and window_start > now() - interval '1 hour' as aligned
       from app.rate_limits where key = $1`, [key]);
    expect(row!.aligned).toBe(true);
  });
});

describe('hit_rate_limit: a new window starts fresh', () => {
  it('a full window that has ended does not count against the next one', async () => {
    const key = freshKey();
    expect(await hit(key, 2, 3600)).toBe(true);
    expect(await hit(key, 2, 3600)).toBe(true);
    expect(await hit(key, 2, 3600)).toBe(false);
    // Move the full window back by one window, as if an hour had passed.
    await db.query(`update app.rate_limits set window_start = window_start - interval '1 hour' where key = $1`, [key]);
    expect(await hit(key, 2, 3600)).toBe(true);
    const found = await rows(key);
    expect(found.map((r) => r.count)).toEqual([3, 1]);
  });
});

describe('hit_rate_limit: cleaning', () => {
  it('deletes rows whose window ended more than a day ago, and keeps recent ones', async () => {
    const old = freshKey();
    const recent = freshKey();
    await db.query(
      `insert into app.rate_limits (key, window_start, count) values
         ($1, now() - interval '3 days', 4),
         ($2, now() - interval '2 hours', 4)`, [old, recent]);
    await hit(freshKey(), 5);
    expect(await rows(old)).toEqual([]);
    expect(await rows(recent)).toHaveLength(1);
  });
});

describe('hit_rate_limit: what it accepts', () => {
  it('refuses a key that is not a kind and a 64-character hex hash', async () => {
    for (const key of ['track_ref:ACC/2026/000001', 'phone:0711222333', 'test:' + 'g'.repeat(64), 'Test:' + 'a'.repeat(64), '']) {
      expect(await errorOf(db.as(SERVER, 'select public.hit_rate_limit($1, 5, 60)', [key])), key).toBe('22023 rate_key_invalid');
    }
  });

  it('refuses a limit below 1 and a window outside 1 second to 1 day', async () => {
    const key = freshKey();
    for (const [limit, seconds] of [[0, 60], [5, 0], [5, DAY + 1], [null, 60], [5, null]]) {
      expect(await errorOf(db.as(SERVER, 'select public.hit_rate_limit($1, $2, $3)', [key, limit, seconds]))).toBe('22023 rate_limit_invalid');
    }
  });

  it('the table refuses a key in another shape even from the owner', async () => {
    expect(await errorOf(db.query(
      `insert into app.rate_limits (key, window_start, count) values ('ip:10.0.0.1', now(), 1)`))).toMatch(/^23514/);
  });
});

describe('hit_rate_limit: who may call it', () => {
  it('runs as its owner with search_path pinned, and only the server may execute it', async () => {
    const [row] = await db.query<{ definer: boolean; config: string; anon: boolean; authenticated: boolean; server: boolean }>(
      `select prosecdef as definer, array_to_string(proconfig, ',') as config,
              has_function_privilege('anon', oid, 'execute') as anon,
              has_function_privilege('authenticated', oid, 'execute') as authenticated,
              has_function_privilege('service_role', oid, 'execute') as server
         from pg_proc where oid = 'public.hit_rate_limit(text, integer, integer)'::regprocedure`);
    expect(row).toEqual({ definer: true, config: 'search_path=""', anon: false, authenticated: false, server: true });
  });

  it('anon and a signed-in user are refused when they call it', async () => {
    for (const caller of [ANON, signedIn('00000000-0000-0000-0000-000000000001')]) {
      expect(await errorOf(db.as(caller, 'select public.hit_rate_limit($1, 5, 60)', [freshKey()])), caller.role).toMatch(/^42501/);
    }
  });

  it('no API role can read or write the table itself', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const [row] = await db.query<{ can: boolean }>(
        `select has_table_privilege($1, 'app.rate_limits', 'select, insert, update, delete, truncate') as can`, [role]);
      expect(row!.can, role).toBe(false);
    }
  });
});
