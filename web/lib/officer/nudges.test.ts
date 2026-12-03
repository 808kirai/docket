import { describe, expect, it } from 'vitest';
import { accountsInquirySuggested, clientAccountWorthChecking, enforcementOptions, DISPUTED_ROUTING_OPTIONS, servedAfterDays, surrenderedBesideCompensation } from './nudges';

describe('R09: served after the order, for information', () => {
  it('counts whole days from the order date to the service date, on Nairobi dates', () => {
    expect(servedAfterDays('2026-12-01', '2026-12-04T09:00:00Z')).toBe(3);
    expect(servedAfterDays('2026-12-01', '2026-12-01T20:30:00Z')).toBe(0); // 23:30 in Nairobi, still the 1st
    expect(servedAfterDays('2026-12-01', '2026-12-01T22:00:00Z')).toBe(1); // 01:00 in Nairobi on the 2nd
  });
  it('no service date, no number; a date before the order gives none', () => {
    expect(servedAfterDays('2026-12-01', null)).toBeNull();
    expect(servedAfterDays('2026-12-05', '2026-12-01T09:00:00Z')).toBeNull();
  });
});

describe('R10: an accounts inquiry is a suggestion', () => {
  it('suggested when lines are disputed with no evidence', () => {
    expect(accountsInquirySuggested({ disputedWithoutEvidence: 1, receivingAccountName: 'Kamau Advocates Current' })).toBe(true);
  });
  it('suggested when the R16 hint fires (no client or trust in the name)', () => {
    expect(accountsInquirySuggested({ disputedWithoutEvidence: 0, receivingAccountName: 'Kamau Advocates Current' })).toBe(true);
  });
  it('not suggested for a clean case: nothing disputed, and the account name is a client account', () => {
    expect(accountsInquirySuggested({ disputedWithoutEvidence: 0, receivingAccountName: 'Client Account' })).toBe(false);
  });
});

describe('R16: the hint is "worth checking", never a finding', () => {
  it('a name with a whole word client or trust does not fire; other names do', () => {
    expect(clientAccountWorthChecking('Client Account')).toBe(false);
    expect(clientAccountWorthChecking('Trust Account')).toBe(false);
    expect(clientAccountWorthChecking('Kamau Advocates Current')).toBe(true);
    expect(clientAccountWorthChecking('Clientele Ltd')).toBe(true);
  });
});

describe('R11: enforcement options for an unpaid order are suggestions to confirm', () => {
  it('lists the two options when the order is unpaid, nothing otherwise', () => {
    expect(enforcementOptions(true)).toEqual(['warrant_s53_7_if_applicable', 'referral_s77_or_s60']);
    expect(enforcementOptions(false)).toEqual([]);
  });
});

describe('R20: both options, no automatic routing', () => {
  it('both bodies are offered', () => {
    expect([...DISPUTED_ROUTING_OPTIONS]).toEqual(['acc', 'dci']);
  });
});

describe('R05: the surrendered total beside a compensation draft', () => {
  it('returns a whole number of cents, and refuses anything else', () => {
    expect(surrenderedBesideCompensation(45_000_00)).toBe(4_500_000);
    expect(() => surrenderedBesideCompensation(12.5)).toThrow(RangeError);
    expect(() => surrenderedBesideCompensation(-1)).toThrow(RangeError);
  });
});
