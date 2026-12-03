// The USSD callback: a secret path segment, then the menu. The database is a fake fetch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const SECRET = 'x'.repeat(40);
const CASE_ID = '11111111-2222-3333-4444-555555555555';
const URL_BASE = 'https://app.example.test/api/ussd/';

function callback(token: string, fields: Record<string, string>): [Request, { params: Promise<{ token: string }> }] {
  const body = new URLSearchParams(fields);
  const request = new Request(`${URL_BASE}${token}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  return [request, { params: Promise.resolve({ token }) }];
}

function fakeDatabase() {
  const fetchFn = vi.fn(async (url: string) => {
    if (url.includes('/rpc/check_tracking_pin')) return new Response(JSON.stringify(CASE_ID), { status: 200 });
    if (url.includes('/rest/v1/cases')) return new Response(JSON.stringify([{ status: 'received', language: 'en' }]), { status: 200 });
    return new Response('', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /api/ussd/[token]', () => {
  it('is shut when no secret is configured, and does not touch the database', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', '');
    const db = fakeDatabase();
    const response = await POST(...callback(SECRET, { text: '', phoneNumber: '+254700000001' }));
    expect(response.status).toBe(404);
    expect(db).not.toHaveBeenCalled();
  });

  it('refuses a wrong token with 404, and does not touch the database', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', SECRET);
    const db = fakeDatabase();
    const response = await POST(...callback('y'.repeat(40), { text: '1', phoneNumber: '+254700000001' }));
    expect(response.status).toBe(404);
    expect(db).not.toHaveBeenCalled();
  });

  it('with the right token, the menu comes back as text starting with CON', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', SECRET);
    fakeDatabase();
    const response = await POST(...callback(SECRET, { text: '', phoneNumber: '+254700000001' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toMatch(/^CON Welcome to ACC/);
  });

  it('with the right token and a right reference and PIN, the case status comes back as END', async () => {
    vi.stubEnv('AT_CALLBACK_SECRET', SECRET);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-not-real');
    const db = fakeDatabase();
    const response = await POST(...callback(SECRET, { text: '1*ACC/2026/000777*123456', phoneNumber: '+254700000002' }));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('END Case ACC/2026/000777: Received');
    expect(db).toHaveBeenCalledTimes(2);
  });
});
