// The REST client's update (PATCH): the rows come back as saved, and a database refusal with a short code is passed
// on as that code, while any other database text stays out.
import { describe, expect, it } from 'vitest';
import { createRest, DatabaseRefusal } from './rest';

const KEY = 'service-key-do-not-leak-0123456789';
const URL_BASE = 'https://db.example.test';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fake(respond: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond();
  }) as typeof fetch;
  return { fetchFn, calls };
}

describe('the REST client: update', () => {
  it('sends a PATCH with the filter in the URL and returns the rows saved', async () => {
    const { fetchFn, calls } = fake(() => json([{ id: 'i1', paid_at: '2026-12-10T06:00:00Z' }]));
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fetchFn });
    const saved = await rest.update!('instalments', 'id=eq.i1&paid_at=is.null', { paid_at: '2026-12-10T06:00:00Z' });
    expect(calls[0]!.init.method).toBe('PATCH');
    expect(calls[0]!.url).toBe(`${URL_BASE}/rest/v1/instalments?id=eq.i1&paid_at=is.null`);
    expect((calls[0]!.init.headers as Record<string, string>).Prefer).toBe('return=representation');
    expect(saved).toEqual([{ id: 'i1', paid_at: '2026-12-10T06:00:00Z' }]);
  });

  it('a refusal with a short code is raised as DatabaseRefusal with that code', async () => {
    const { fetchFn } = fake(() => json({ code: '42501', message: 'payment_not_confirmed_by_officer' }, 403));
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fetchFn });
    let caught: unknown;
    try { await rest.update!('instalments', 'id=eq.i1', { paid_at: 'x' }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(DatabaseRefusal);
    expect((caught as DatabaseRefusal).code).toBe('payment_not_confirmed_by_officer');
  });

  it('any other database text on an update is not passed on: it becomes db_failed', async () => {
    const leaky = 'new row violates row-level security policy for table "instalments" of Wakili Sampuli';
    const { fetchFn } = fake(() => json({ code: '42501', message: leaky }, 403));
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fetchFn });
    let caught: unknown;
    try { await rest.update!('instalments', 'id=eq.i1', { paid_at: 'x' }); } catch (error) { caught = error; }
    expect(caught).not.toBeInstanceOf(DatabaseRefusal);
    expect((caught as Error).message).toBe('db_failed');
    expect(JSON.stringify(caught)).not.toContain('Sampuli');
  });
});
