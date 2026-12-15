// The tracker action with the shared rate limit: the database's answer comes from a fake fetch, the case lookup and
// the in-memory limiter are fakes. Allowed goes on to the check, refused gives 'limited' without asking for the PIN,
// and a failing rate-limit call fails open. The form shows the 'limited' words in English and Kiswahili.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../lib/i18n';
import { RATE_LIMITED_KEY } from '../../../lib/rate-limit/messages';
import { checkCase, type TrackState } from './actions';

const fake = vi.hoisted(() => ({
  serviceEnv: vi.fn(),
  checkPin: vi.fn(),
  getCase: vi.fn(),
  limiter: { isLocked: vi.fn(), recordFailure: vi.fn(), undo: vi.fn() },
  headers: vi.fn(),
}));

vi.mock('../../../lib/channels/db', () => ({
  serviceEnv: fake.serviceEnv,
  checkTrackingPinRpc: () => fake.checkPin,
  getCaseRpc: () => fake.getCase,
}));
vi.mock('../../../lib/track/limiter', () => ({ trackerLimiter: fake.limiter }));
vi.mock('next/headers', () => ({ headers: fake.headers }));

// Invented values only.
const IDLE: TrackState = { state: 'idle' };
const CASE_ID = '11111111-2222-3333-4444-555555555555';
const REF = 'ACC/2026/000001';
const PIN = '123456';
const IP = '203.0.113.9';

function form(ref: string, pin: string): FormData {
  const data = new FormData();
  data.set('ref', ref);
  data.set('pin', pin);
  return data;
}

/** A fake database for hit_rate_limit only: `answer(kind)` gives its reply for each key kind. */
function rateDb(answer: (kind: string) => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('https://project.example.test/rest/v1/rpc/hit_rate_limit');
    const body = JSON.parse(String(init?.body)) as { p_key: string };
    return answer(body.p_key.split(':')[0]!);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('RATE_LIMIT_SECRET', 'q'.repeat(40));
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
  fake.serviceEnv.mockReturnValue({ url: 'https://example.invalid', key: 'k' });
  fake.limiter.isLocked.mockReturnValue(false);
  fake.checkPin.mockResolvedValue(CASE_ID);
  fake.getCase.mockResolvedValue({ status: 'received', language: 'en' });
  fake.headers.mockResolvedValue(new Headers({ 'x-forwarded-for': `${IP}, 10.0.0.1` }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the tracker action and the shared rate limit', () => {
  it('allowed: counts the reference and the IP address (hashed), then checks the PIN', async () => {
    const fetchFn = rateDb(() => json(true));
    const result = await checkCase(IDLE, form(REF, PIN));
    expect(result).toEqual({ state: 'found', status: t('en', 'channel.status.received'), next: t('en', 'track.next.wait') });
    expect(fetchFn.mock.calls.map((c) => (JSON.parse(String(c[1]?.body)) as { p_key: string }).p_key.split(':')[0]).sort())
      .toEqual(['track_ip', 'track_ref']);
    for (const call of fetchFn.mock.calls) {
      const body = String(call[1]?.body);
      expect(body).not.toContain(REF);
      expect(body).not.toContain(IP);
      expect(body).not.toContain(PIN);
    }
    expect(fake.checkPin).toHaveBeenCalledTimes(1);
  });

  it('two spellings of one reference send the same hashed key', async () => {
    const fetchFn = rateDb(() => json(true));
    await checkCase(IDLE, form('acc/2026/000038', PIN));
    await checkCase(IDLE, form('  ACC/2026/000038 ', PIN));
    const refKeys = fetchFn.mock.calls
      .map((c) => (JSON.parse(String(c[1]?.body)) as { p_key: string }).p_key)
      .filter((key) => key.startsWith('track_ref:'));
    expect(refKeys).toHaveLength(2);
    expect(refKeys[0]).toBe(refKeys[1]);
  });

  it('refused per reference: limited, and the PIN is not checked', async () => {
    rateDb((kind) => json(kind !== 'track_ref'));
    expect(await checkCase(IDLE, form(REF, PIN))).toEqual({ state: 'limited' });
    expect(fake.checkPin).not.toHaveBeenCalled();
    expect(fake.limiter.recordFailure).not.toHaveBeenCalled();
  });

  it('refused per IP address: limited, and the PIN is not checked', async () => {
    rateDb((kind) => json(kind !== 'track_ip'));
    expect(await checkCase(IDLE, form(REF, PIN))).toEqual({ state: 'limited' });
    expect(fake.checkPin).not.toHaveBeenCalled();
  });

  it('fails open when the rate-limit call fails: the check goes on, with one codes-only line', async () => {
    rateDb(() => json({ code: 'XX000' }, 503));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await checkCase(IDLE, form(REF, PIN));
    expect(result.state).toBe('found');
    expect(warn).toHaveBeenCalledTimes(2); // one line for each of the two checks
    for (const call of warn.mock.calls) {
      expect(String(call[0])).toMatch(/^rate limit: check failed, request allowed \(track_(ref|ip); http_503\)$/);
    }
  });

  it('fails open when the network fails', async () => {
    rateDb(() => { throw new TypeError('fetch failed'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await checkCase(IDLE, form(REF, PIN))).state).toBe('found');
  });

  it('a case already locked in this process is refused without asking the database', async () => {
    const fetchFn = rateDb(() => json(true));
    fake.limiter.isLocked.mockReturnValue(true);
    expect(await checkCase(IDLE, form(REF, PIN))).toEqual({ state: 'refused' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('with no client address, the IP check uses the fixed key and still counts', async () => {
    fake.headers.mockResolvedValue(new Headers());
    const fetchFn = rateDb(() => json(true));
    expect((await checkCase(IDLE, form(REF, PIN))).state).toBe('found');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('the tracker form shows the limited words', () => {
  it('renders RATE_LIMITED_KEY for the limited state', () => {
    const page = readFileSync(new URL('./tracker-form.tsx', import.meta.url), 'utf8');
    expect(page).toContain('state.state === "limited" ? <p role="alert" className="text-sm">{label(RATE_LIMITED_KEY)}</p>');
  });

  it('in English and Kiswahili', () => {
    expect(t('en', RATE_LIMITED_KEY)).toBe('Too many tries. Wait a few minutes and try again.');
    expect(t('sw', RATE_LIMITED_KEY)).toBe('Umejaribu mara nyingi. Subiri dakika chache ujaribu tena.');
  });
});
