// The shared rate limit with the database replaced by a fake fetch: the keys hold no personal data in clear, the client
// address is read the way Vercel passes it, and every failure fails open with one codes-only log line.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { allowRequest, clientIp, NO_IP, RATE_LIMITS, RATE_WINDOW_SECONDS, rateKey, rateSecret } from './shared';

// Invented values only.
const SECRET = 'r'.repeat(40);
const IP = '203.0.113.7';
const REF = 'ACC/2026/000123';
const ENV = {
  RATE_LIMIT_SECRET: SECRET,
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.example.test/',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
};
/** The key shape the database accepts (0028_rate_limits.sql). */
const DB_KEY = /^[a-z_]{1,32}:[0-9a-f]{64}$/;

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const bodyOf = (fetchFn: ReturnType<typeof vi.fn>, call = 0) =>
  JSON.parse(String((fetchFn.mock.calls[call] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>;

afterEach(() => vi.restoreAllMocks());

describe('rateSecret', () => {
  it('takes RATE_LIMIT_SECRET, else MAGIC_LINK_SECRET, and refuses a short or missing one', () => {
    expect(rateSecret({ RATE_LIMIT_SECRET: SECRET, MAGIC_LINK_SECRET: 'm'.repeat(40) })).toBe(SECRET);
    expect(rateSecret({ MAGIC_LINK_SECRET: 'm'.repeat(40) })).toBe('m'.repeat(40));
    expect(rateSecret({ RATE_LIMIT_SECRET: 'short' })).toBeNull();
    expect(rateSecret({})).toBeNull();
  });
});

describe('rateKey', () => {
  it('is the kind and a 64-character keyed hash, in the shape the database accepts', () => {
    const key = rateKey('track_ref', REF, SECRET);
    expect(key).toMatch(DB_KEY);
    expect(key.startsWith('track_ref:')).toBe(true);
  });

  it('never holds the value in clear', () => {
    for (const value of [REF, IP, '0711222333']) {
      const key = rateKey('track_ip', value, SECRET);
      expect(key).not.toContain(value);
      expect(key).not.toContain(value.replace(/\D/g, ''));
    }
  });

  it('is the same for one secret, and differs by secret and by kind', () => {
    expect(rateKey('track_ip', IP, SECRET)).toBe(rateKey('track_ip', IP, SECRET));
    expect(rateKey('track_ip', IP, SECRET).split(':')[1]).not.toBe(rateKey('track_ip', IP, 's'.repeat(40)).split(':')[1]);
    expect(rateKey('track_ip', IP, SECRET).split(':')[1]).not.toBe(rateKey('intake_save_ip', IP, SECRET).split(':')[1]);
  });
});

describe('clientIp', () => {
  it('takes the first x-forwarded-for entry, then x-real-ip, then the fixed key', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': `${IP}, 10.0.0.1`, 'x-real-ip': '198.51.100.1' }))).toBe(IP);
    expect(clientIp(new Headers({ 'x-real-ip': ' 198.51.100.1 ' }))).toBe('198.51.100.1');
    expect(clientIp(new Headers({ 'x-forwarded-for': ' , ' }))).toBe(NO_IP);
    expect(clientIp(new Headers())).toBe(NO_IP);
  });

  it('keeps at most 64 characters of a long header', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': 'a'.repeat(500) }))).toHaveLength(64);
  });
});

describe('allowRequest', () => {
  it('allowed: the database says true, and is asked with the hashed key, the limit and the window', async () => {
    const fetchFn = reply(true);
    expect(await allowRequest([{ kind: 'intake_save_ip', value: IP }], { env: ENV, fetchImpl: fetchFn })).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://project.example.test/rest/v1/rpc/hit_rate_limit');
    expect(init.method).toBe('POST');
    expect(bodyOf(fetchFn)).toEqual({
      p_key: rateKey('intake_save_ip', IP, SECRET),
      p_limit: APP_SETTINGS.intakeSavesPerIp,
      p_window_seconds: APP_SETTINGS.rateLimitWindowMinutes * 60,
    });
    expect(JSON.stringify(init.body)).not.toContain(IP);
  });

  it('sends the service key in both headers: apikey and Authorization Bearer', async () => {
    const fetchFn = reply(true);
    await allowRequest([{ kind: 'track_ip', value: IP }], { env: ENV, fetchImpl: fetchFn });
    const headers = new Headers((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
    expect(headers.get('apikey')).toBe('test-service-key');
    expect(headers.get('authorization')).toBe('Bearer test-service-key');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('gives the call a timeout of rateLimitTimeoutSeconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchFn = reply(true);
    await allowRequest([{ kind: 'track_ip', value: IP }], { env: ENV, fetchImpl: fetchFn });
    expect(timeout).toHaveBeenCalledWith(APP_SETTINGS.rateLimitTimeoutSeconds * 1000);
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal).toBe(timeout.mock.results[0]!.value);
  });

  it('refused: the database says false', async () => {
    expect(await allowRequest([{ kind: 'track_ref', value: REF }], { env: ENV, fetchImpl: reply(false) })).toBe(false);
  });

  it('counts every check, and refuses when any one refuses', async () => {
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { p_key: string };
      return new Response(JSON.stringify(!body.p_key.startsWith('track_ip:')), { status: 200 });
    });
    const checks = [{ kind: 'track_ref' as const, value: REF }, { kind: 'track_ip' as const, value: IP }];
    expect(await allowRequest(checks, { env: ENV, fetchImpl: fetchFn as unknown as typeof fetch })).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('uses each kind its own limit from the app settings', () => {
    expect(RATE_LIMITS).toEqual({
      track_ref: APP_SETTINGS.trackChecksPerRef,
      track_ip: APP_SETTINGS.trackChecksPerIp,
      intake_save_ip: APP_SETTINGS.intakeSavesPerIp,
      intake_turn_ip: APP_SETTINGS.intakeTurnsPerIp,
      intake_pdf_ip: APP_SETTINGS.intakePdfsPerIp,
      staff_signin_ip: APP_SETTINGS.staffSignInsPerIp,
    });
    expect(RATE_WINDOW_SECONDS).toBeGreaterThan(0);
    expect(RATE_WINDOW_SECONDS).toBeLessThanOrEqual(86_400); // the longest window the database accepts
  });
});

describe('allowRequest fails open', () => {
  const cases: [string, Record<string, string>, typeof fetch, string][] = [
    ['the database answers with an error', ENV, reply({ code: 'XX000', message: 'boom' }, 500) as unknown as typeof fetch, 'http_500'],
    ['the network fails', ENV, vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch, 'network'],
    ['the call is too slow', ENV, vi.fn(async () => { throw new DOMException('slow', 'TimeoutError'); }) as unknown as typeof fetch, 'timeout'],
    ['the reply is not true or false', ENV, reply({ allowed: true }) as unknown as typeof fetch, 'bad_reply'],
    ['no secret is set', { ...ENV, RATE_LIMIT_SECRET: '' }, reply(false) as unknown as typeof fetch, 'secret_missing'],
    ['the database settings are missing', { RATE_LIMIT_SECRET: SECRET }, reply(false) as unknown as typeof fetch, 'not_configured'],
  ];

  for (const [what, env, fetchImpl, code] of cases) {
    it(`when ${what}: allowed, with one codes-only line`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await allowRequest([{ kind: 'track_ip', value: IP }], { env, fetchImpl })).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0]![0]);
      expect(line).toBe(`rate limit: check failed, request allowed (track_ip; ${code})`);
      expect(line).not.toContain(IP);
      expect(line).not.toContain('boom');
    });
  }
});
