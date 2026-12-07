import { describe, expect, it } from 'vitest';
import { AttemptLimiter, attemptKey } from './attempts';

describe('the USSD PIN limiter', () => {
  it('locks at the limit and frees again after the window', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, 1000, () => now);
    const keys = [attemptKey('ref', 'ACC/2026/000001')];
    for (let i = 0; i < 2; i++) limiter.recordFailure(keys);
    expect(limiter.isLocked(keys)).toBe(false);
    limiter.recordFailure(keys);
    expect(limiter.isLocked(keys)).toBe(true);
    now = 1000; // exactly the window length: the old tries no longer count
    expect(limiter.isLocked(keys)).toBe(false);
  });

  it('locks when any one of the keys is at the limit (per reference or per phone)', () => {
    const limiter = new AttemptLimiter(2, 1000, () => 0);
    const ref = attemptKey('ref', 'ACC/2026/000001');
    const phone = attemptKey('phone', '+254700000000');
    limiter.recordFailure([ref, phone]);
    limiter.recordFailure([attemptKey('ref', 'ACC/2026/000002'), phone]);
    expect(limiter.isLocked([attemptKey('ref', 'ACC/2026/000003'), phone])).toBe(true);
    expect(limiter.isLocked([attemptKey('ref', 'ACC/2026/000003')])).toBe(false);
  });

  it('keys are hashes: the phone number and the reference are not in the key', () => {
    const key = attemptKey('phone', '+254700000000');
    expect(key).not.toContain('254700000000');
    expect(key).toMatch(/^phone:[0-9a-f]{64}$/);
  });
});

describe('giving a try back', () => {
  it('undo removes one try for each key, so a successful check does not count', () => {
    const limiter = new AttemptLimiter(2, 1000, () => 0);
    const keys = [attemptKey('ref', 'ACC/2026/000001')];
    limiter.recordFailure(keys);
    limiter.recordFailure(keys);
    expect(limiter.isLocked(keys)).toBe(true);
    limiter.undo(keys);
    expect(limiter.isLocked(keys)).toBe(false);
  });
});
