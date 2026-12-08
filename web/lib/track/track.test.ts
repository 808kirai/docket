import { describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { AttemptLimiter } from '../channels/attempts';
import { CASE_STATUSES, type CaseStatus } from '../channels/status';
import { normalisePin, normaliseRef, nextStepKey, trackCase, trackingKey, type TrackDeps } from './track';

const REF = 'ACC/2026/000001';
const PIN = '123456';
const CASE = '11111111-2222-3333-4444-555555555555';

function deps(overrides: Partial<TrackDeps> & { pinOk?: boolean; status?: CaseStatus } = {}) {
  const calls = { checkPin: [] as [string, string][], getCase: [] as string[] };
  const limiter = overrides.limiter ?? new AttemptLimiter(2, 60_000);
  const d: TrackDeps = {
    limiter,
    async checkPin(ref, pin) {
      calls.checkPin.push([ref, pin]);
      // Only the real PIN matches, as the database does.
      return overrides.pinOk === false || pin !== PIN ? null : CASE;
    },
    async getCase(caseId) {
      calls.getCase.push(caseId);
      return { status: overrides.status ?? 'awaiting_advocate', language: 'sw' };
    },
  };
  return { d, calls, limiter };
}

describe('normalising what the complainant types', () => {
  it('a reference is trimmed and upper-cased; anything else is not a reference', () => {
    expect(normaliseRef(' acc/2026/000001 ')).toBe(REF);
    expect(normaliseRef('ACC/26/1')).toBeNull();
    expect(normaliseRef("ACC/2026/000001'; drop")).toBeNull();
  });

  it('a PIN is six digits once trimmed', () => {
    expect(normalisePin(' 123456 ')).toBe(PIN);
    expect(normalisePin('12345')).toBeNull();
    expect(normalisePin('12345a')).toBeNull();
  });
});

describe('trackCase', () => {
  it('a matching reference and PIN give the status words and the next step, in the case language', async () => {
    const { d } = deps({ status: 'awaiting_advocate' });
    expect(await trackCase(REF, PIN, d)).toEqual({ state: 'found', language: 'sw', statusKey: 'channel.status.awaiting_advocate', nextKey: 'track.next.wait' });
  });

  it('the database is asked with the normalised reference and PIN', async () => {
    const { d, calls } = deps();
    await trackCase(' acc/2026/000001 ', ' 123456 ', d);
    expect(calls.checkPin).toEqual([[REF, PIN]]);
  });

  it('a wrong PIN is refused, with no case read', async () => {
    const { d, calls } = deps({ pinOk: false });
    expect(await trackCase(REF, PIN, d)).toEqual({ state: 'refused' });
    expect(calls.getCase).toHaveLength(0);
  });

  it('a value that is not a reference or PIN is refused, but the database is still asked (a fixed dummy)', async () => {
    const { d, calls } = deps();
    expect(await trackCase('nope', 'abc', d)).toEqual({ state: 'refused' });
    expect(calls.checkPin).toHaveLength(1);
    expect(calls.checkPin[0]![1]).toBe('000000');
  });

  it('a lockout gives the same answer as a miss, and the database is still asked', async () => {
    const { d: miss } = deps({ pinOk: false });
    const missed = await trackCase(REF, '000001', miss);
    const { d: locked, calls, limiter } = deps();
    await trackCase(REF, '000002', locked); // reserves the second try: the limit is 2
    await trackCase(REF, '000003', locked); // reserves the third
    expect(limiter.isLocked([trackingKey(REF)])).toBe(true);
    const lockedAnswer = await trackCase(REF, PIN, locked); // the right PIN, but locked
    expect(lockedAnswer).toEqual(missed);
    expect(calls.checkPin.length).toBeGreaterThanOrEqual(3);
  });

  it('the limit counts the case, not the spelling: two spellings of one reference share one count', async () => {
    const { d, limiter } = deps({ pinOk: false });
    await trackCase('ACC/2026/000001', '000001', d);
    await trackCase('acc/2026/000001 ', '000002', d);
    expect(limiter.isLocked([trackingKey(REF)])).toBe(true);
  });

  it('a success gives the try back, so good attempts do not lock the case', async () => {
    const { d, limiter } = deps();
    for (let i = 0; i < 5; i += 1) await trackCase(REF, PIN, d);
    expect(limiter.isLocked([trackingKey(REF)])).toBe(false);
  });

  it('nothing sent back carries the reference or the PIN', async () => {
    const { d } = deps();
    const result = await trackCase(REF, PIN, d);
    expect(JSON.stringify(result)).not.toContain(REF);
    expect(JSON.stringify(result)).not.toContain(PIN);
  });

  it('a database failure is "unavailable", not a miss', async () => {
    const d: TrackDeps = {
      limiter: new AttemptLimiter(2, 60_000),
      checkPin: vi.fn(async () => { throw new Error('connection refused with secret detail'); }),
      getCase: vi.fn(),
    };
    expect(await trackCase(REF, PIN, d)).toEqual({ state: 'unavailable' });
  });
});

describe('the next step', () => {
  it('every status has one of the two next-step texts, and the closed ones are the three that end here', () => {
    for (const status of CASE_STATUSES) {
      expect(['track.next.closed', 'track.next.wait']).toContain(nextStepKey(status));
    }
    expect(CASE_STATUSES.filter((s) => nextStepKey(s) === 'track.next.closed').sort()).toEqual(['closed_recovered', 'redirected_out_of_scope', 'rejected_no_substance']);
  });
});

describe('the words on the page', () => {
  it('every status has its words and every tracker string exists in English and Kiswahili', () => {
    const strings = [
      ...CASE_STATUSES.map((s) => `channel.status.${s}`),
      'track.title', 'track.lead', 'track.ref_label', 'track.pin_label', 'track.submit', 'track.checking',
      'track.result_status', 'track.result_next', 'track.refused', 'track.unavailable', 'track.next.wait', 'track.next.closed',
    ];
    for (const key of strings) {
      expect((en as Record<string, string>)[key], `en ${key}`).toBeTruthy();
      expect((sw as Record<string, string>)[key], `sw ${key}`).toBeTruthy();
    }
  });
});
