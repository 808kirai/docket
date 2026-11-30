import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  COMPENSATION_CAP_CENTS, FEE_NOTE_DAYS, DEFAULT_ADVOCATE_RESPONSE_DAYS, SATURDAY_IS_EXCLUDED,
  CASE_STATUSES, TERMINAL_STATUSES, TRANSITIONS, ROUTES, ROUTES_NEEDING_REASON,
  TRIBUNAL_COMPENSATION_CAP_CENTS, TRIBUNAL_FINE_CAP_CENTS, ROUTE_TARGET_STATUS, ROUTE_ALLOWED_FROM,
} from './constants';
import {
  ledgerTotals, checkSurrenderOrder, checkCompensation, feeNoteDeadline, screenRespondent,
  validateRouteDecision, suggestIhadr, clientAccountHint, isAllowedTransition,
  netHeldCents, statusForRoute, deadlineExpiresAt, isOverdue, answerDeadline,
} from './index';
import type { LedgerLine, LineStatus, RespondentType, Route } from './types';

// ---------- helpers ----------
const KES = (shillings: number) => shillings * 100;
const line = (id: string, kes: number, status: LineStatus): LedgerLine => ({ id, amountCents: KES(kes), status });
const officer = { type: 'officer' as const, id: 'officer-achieng' };
const DAY = 86_400_000;
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
const BASE = '2026-01-01';

const lineArb = fc.record({
  id: fc.uuid(),
  amountCents: fc.integer({ min: 1, max: 10_000_000_000 }),
  status: fc.constantFrom<LineStatus>('claimed', 'admitted', 'disputed', 'unanswered'),
});
const sumWhere = (lines: LedgerLine[], s: LineStatus) =>
  lines.filter((l) => l.status === s).reduce((t, l) => t + l.amountCents, 0);

// ---------- tripwires: legal constants must not drift ----------
describe('tripwires', () => {
  it('T-R05-0 compensation cap is KES 100,000 (s.53(6))', () => {
    expect(COMPENSATION_CAP_CENTS).toBe(KES(100_000));
  });
  it('T-R09-0 fee note period is 14 days (s.53(6D))', () => {
    expect(FEE_NOTE_DAYS).toBe(14);
  });
  it('T-R03-0 the advocate response default is NOT statutory', () => {
    expect(DEFAULT_ADVOCATE_RESPONSE_DAYS.statutory).toBe(false);
  });
  it('T-R17-0 tribunal compensation cap is KES 5,000,000 (s.60(4), info only)', () => {
    expect(TRIBUNAL_COMPENSATION_CAP_CENTS).toBe(KES(5_000_000));
  });
  it('T-R17-1 tribunal fine cap is KES 1,000,000 (s.60(4), info only)', () => {
    expect(TRIBUNAL_FINE_CAP_CENTS).toBe(KES(1_000_000));
  });
});

// ---------- ledger ----------
describe('ledgerTotals', () => {
  it('rejects invalid amounts', () => {
    for (const bad of [-1, 10.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(() => ledgerTotals([{ id: 'x', amountCents: bad, status: 'admitted' }])).toThrow(RangeError);
    }
  });
  it('rejects totals beyond the safe integer range', () => {
    const big = Number.MAX_SAFE_INTEGER; // each line on its own is valid
    expect(() => ledgerTotals([
      { id: 'a', amountCents: big, status: 'admitted' },
      { id: 'b', amountCents: 1, status: 'admitted' },
    ])).toThrow(RangeError); // the admitted bucket overflows
    expect(() => ledgerTotals([
      { id: 'a', amountCents: big, status: 'admitted' },
      { id: 'b', amountCents: 1, status: 'disputed' },
    ])).toThrow(RangeError); // each bucket is safe, but the overall total overflows
    expect(() => checkSurrenderOrder({
      matter: 'surrender_of_funds_or_property', civilSuitFiled: false,
      lines: [{ id: 'a', amountCents: big, status: 'admitted' }, { id: 'b', amountCents: big, status: 'admitted' }],
    })).toThrow(RangeError);
  });
  it('P: the four buckets always add up to the total', () => {
    fc.assert(fc.property(fc.array(lineArb, { maxLength: 60 }), (lines) => {
      const t = ledgerTotals(lines);
      expect(t.claimedCents + t.admittedCents + t.disputedCents + t.unansweredCents).toBe(t.totalCents);
      expect(t.admittedCents).toBe(sumWhere(lines, 'admitted'));
    }));
  });
});

// ---------- R07 surrender of undisputed funds (s.53(6B)) ----------
describe('R07 checkSurrenderOrder', () => {
  const base = { matter: 'surrender_of_funds_or_property' as const, civilSuitFiled: false };

  it('T-R07-1 counts admitted lines only (Mama Wanjiku: 600k admitted, 250k disputed)', () => {
    const r = checkSurrenderOrder({ ...base, lines: [line('a', 600_000, 'admitted'), line('b', 250_000, 'disputed')] });
    expect(r).toEqual({ allowed: true, amountCents: KES(600_000), reasons: [] });
  });
  it('T-R07-2 is NOT capped by the s.53(6) KES 100,000 limit', () => {
    const r = checkSurrenderOrder({ ...base, lines: [line('a', 600_000, 'admitted')] });
    expect(r.allowed).toBe(true);
    expect(r.amountCents).toBeGreaterThan(COMPENSATION_CAP_CENTS);
  });
  it('T-R07-3 is blocked when a civil suit has been filed', () => {
    const r = checkSurrenderOrder({ ...base, civilSuitFiled: true, lines: [line('a', 600_000, 'admitted')] });
    expect(r.allowed).toBe(false);
    expect(r.reasons).toContain('R07_CIVIL_SUIT_BAR');
  });
  it('T-R07-4 excludes claimed and unanswered lines (Q4: silence is not "not disputing")', () => {
    const r = checkSurrenderOrder({
      ...base,
      lines: [line('a', 10_000, 'admitted'), line('b', 50_000, 'unanswered'), line('c', 5_000, 'claimed')],
    });
    expect(r.amountCents).toBe(KES(10_000));
  });
  it('T-R07-5 is blocked when nothing is admitted', () => {
    const r = checkSurrenderOrder({ ...base, lines: [line('a', 80_000, 'disputed')] });
    expect(r.allowed).toBe(false);
    expect(r.reasons).toContain('R07_NOTHING_UNDISPUTED');
  });
  it('T-R07-6 is blocked when the matter is not about surrender of funds or property', () => {
    const r = checkSurrenderOrder({ ...base, matter: 'other', lines: [line('a', 1_000, 'admitted')] });
    expect(r.allowed).toBe(false);
    expect(r.reasons).toContain('R07_NOT_SURRENDER_MATTER');
  });
  it('P: amount always equals the admitted sum, is a non-negative integer, and a suit always blocks', () => {
    fc.assert(fc.property(fc.array(lineArb, { maxLength: 50 }), fc.boolean(), (lines, suit) => {
      const r = checkSurrenderOrder({ ...base, civilSuitFiled: suit, lines });
      expect(r.amountCents).toBe(sumWhere(lines, 'admitted'));
      expect(Number.isSafeInteger(r.amountCents) && r.amountCents >= 0).toBe(true);
      if (suit) expect(r.allowed).toBe(false);
      if (r.allowed) expect(r.amountCents).toBeGreaterThan(0);
    }));
  });
  it('P: adding a disputed or unanswered line never changes the amount', () => {
    fc.assert(fc.property(
      fc.array(lineArb, { maxLength: 30 }),
      fc.integer({ min: 1, max: 1_000_000_000 }),
      fc.constantFrom<LineStatus>('disputed', 'unanswered', 'claimed'),
      (lines, amt, status) => {
        const before = checkSurrenderOrder({ ...base, lines }).amountCents;
        const after = checkSurrenderOrder({ ...base, lines: [...lines, { id: 'extra', amountCents: amt, status }] }).amountCents;
        expect(after).toBe(before);
      },
    ));
  });
});

// ---------- R05 compensation (s.53(6)) ----------
describe('R05 checkCompensation', () => {
  it('T-R05-1 caps KES 150,000 at KES 100,000 and points to other routes', () => {
    const r = checkCompensation({ requestedCents: KES(150_000), lossShown: true });
    expect(r.awardableCents).toBe(KES(100_000));
    expect(r.capped).toBe(true);
    expect(r.reasons).toEqual(expect.arrayContaining(['R05_CAPPED', 'R17_CONSIDER_OTHER_ROUTES']));
  });
  it('T-R05-2 exactly KES 100,000 is not capped', () => {
    expect(checkCompensation({ requestedCents: KES(100_000), lossShown: true }))
      .toEqual({ awardableCents: KES(100_000), capped: false, reasons: [] });
  });
  it('T-R05-3 needs loss or damage', () => {
    const r = checkCompensation({ requestedCents: KES(40_000), lossShown: false });
    expect(r.awardableCents).toBe(0);
    expect(r.reasons).toContain('R05_NO_LOSS_SHOWN');
  });
  it('T-R05-4 rejects invalid money', () => {
    expect(() => checkCompensation({ requestedCents: -100, lossShown: true })).toThrow(RangeError);
    expect(() => checkCompensation({ requestedCents: 99.5, lossShown: true })).toThrow(RangeError);
  });
  it('T-R05-4b rejects a negative prior award', () => {
    expect(() => checkCompensation({ requestedCents: 100, lossShown: true, alreadyAwardedCents: -1 })).toThrow(RangeError);
  });
  it('T-R05-5 cap is per complaint: KES 60,000 already awarded leaves KES 40,000', () => {
    const r = checkCompensation({ requestedCents: KES(80_000), lossShown: true, alreadyAwardedCents: KES(60_000) });
    expect(r.awardableCents).toBe(KES(40_000));
    expect(r.capped).toBe(true);
    expect(r.reasons).toContain('R05_CAPPED');
  });
  it('T-R05-6 nothing is left once the cap is used up', () => {
    expect(checkCompensation({ requestedCents: KES(10_000), lossShown: true, alreadyAwardedCents: KES(100_000) }).awardableCents).toBe(0);
  });
  it('P: earlier awards plus this award never exceed the cap', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1_000_000_000 }),
      fc.integer({ min: 0, max: COMPENSATION_CAP_CENTS }),
      (req, prior) => {
        const r = checkCompensation({ requestedCents: req, lossShown: true, alreadyAwardedCents: prior });
        expect(prior + r.awardableCents).toBeLessThanOrEqual(COMPENSATION_CAP_CENTS);
        expect(r.awardableCents).toBeGreaterThanOrEqual(0);
      },
    ));
  });
  it('P: never above the cap or the amount requested', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 10_000_000_000 }), fc.boolean(), (req, loss) => {
      const r = checkCompensation({ requestedCents: req, lossShown: loss });
      expect(r.awardableCents).toBeLessThanOrEqual(COMPENSATION_CAP_CENTS);
      expect(r.awardableCents).toBeLessThanOrEqual(req);
      expect(Number.isSafeInteger(r.awardableCents)).toBe(true);
    }));
  });
});

// ---------- R09 fee note deadline (s.53(6D) + Cap. 2 s.57) ----------
describe('R09 feeNoteDeadline', () => {
  const HOLIDAYS = ['2026-12-12', '2026-12-25', '2026-12-26', '2027-01-01', '2027-06-01'];

  it('T-R09-1 excludes the order day: Tue 1 Dec 2026 -> Tue 15 Dec 2026', () => {
    expect(feeNoteDeadline('2026-12-01', HOLIDAYS)).toBe('2026-12-15');
  });
  it('T-R09-2 crosses the year: Mon 21 Dec 2026 -> Mon 4 Jan 2027', () => {
    expect(feeNoteDeadline('2026-12-21', HOLIDAYS)).toBe('2027-01-04');
  });
  it('T-R09-3 rolls past Christmas, Boxing Day and Sunday: Fri 11 Dec -> Mon 28 Dec 2026', () => {
    expect(feeNoteDeadline('2026-12-11', HOLIDAYS)).toBe('2026-12-28');
  });
  it('T-R09-4 rolls past Madaraka Day: Tue 18 May 2027 -> Wed 2 Jun 2027', () => {
    expect(feeNoteDeadline('2027-05-18', HOLIDAYS)).toBe('2027-06-02');
  });
  it('T-R09-5 with no holidays, a weekday order lands exactly 14 days later', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1500 }), (n) => {
      const order = addDays(BASE, n);
      fc.pre(weekday(order) >= 1 && weekday(order) <= 5);
      expect(feeNoteDeadline(order, [])).toBe(addDays(order, FEE_NOTE_DAYS));
    }));
  });
  it('P: never earlier than order + 14 and never on an excluded day', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1500 }),
      fc.uniqueArray(fc.integer({ min: 0, max: 1600 }), { maxLength: 40 }),
      (n, hol) => {
        const order = addDays(BASE, n);
        const holidays = hol.map((h) => addDays(BASE, h));
        const d = feeNoteDeadline(order, holidays);
        expect(d >= addDays(order, FEE_NOTE_DAYS)).toBe(true);
        expect(holidays).not.toContain(d);
        expect(weekday(d)).not.toBe(0);
        if (SATURDAY_IS_EXCLUDED) expect(weekday(d)).not.toBe(6);
      },
    ));
  });
});

// ---------- R14 / R15 respondent screening ----------
describe('R14/R15 screenRespondent', () => {
  const adv = { type: 'advocate' as const, linkedToFirm: false };

  it('T-R14-1 judges, magistrates and court staff: suggest JSC / Judiciary Ombudsman, officer confirms', () => {
    for (const type of ['judge', 'magistrate', 'court_staff'] as const) {
      const r = screenRespondent({ type, onRoll: null, linkedToFirm: false, practisingCertificateCurrent: null });
      expect(r.outcome).toBe('suggest_redirect');
      expect(r.redirectTo).toContain('Judicial Service Commission');
      expect(r.flags).toContain('R14_OUT_OF_SCOPE_RESPONDENT');
      expect(r.requiresOfficerConfirmation).toBe(true);
    }
  });
  it('T-R14-2 State Counsel: suggest the Office of the Attorney-General, officer confirms (Q2)', () => {
    const r = screenRespondent({ type: 'state_counsel', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true });
    expect(r.outcome).toBe('suggest_redirect');
    expect(r.redirectTo).toEqual(['Office of the Attorney-General (Solicitor-General)']);
    expect(r.requiresOfficerConfirmation).toBe(true);
  });
  it('T-R15-1 an advocate on the Roll is in scope', () => {
    expect(screenRespondent({ ...adv, onRoll: true, practisingCertificateCurrent: true }))
      .toEqual({ outcome: 'in_scope', redirectTo: [], flags: [], requiresOfficerConfirmation: false });
  });
  it('T-R15-2 no current practising certificate: still in scope, flagged', () => {
    const r = screenRespondent({ ...adv, onRoll: true, practisingCertificateCurrent: false });
    expect(r.outcome).toBe('in_scope');
    expect(r.flags).toContain('R15_NO_CURRENT_PC');
  });
  it('T-R15-3 not on the Roll but works for a firm: in scope (member or employee, s.53(4))', () => {
    const r = screenRespondent({ ...adv, onRoll: false, linkedToFirm: true, practisingCertificateCurrent: null });
    expect(r.outcome).toBe('in_scope');
    expect(r.flags).toContain('R15_NOT_ON_ROLL');
  });
  it('T-R15-4 not on the Roll, no firm: suggest police + LSK, officer confirms', () => {
    const r = screenRespondent({ ...adv, onRoll: false, practisingCertificateCurrent: null });
    expect(r.outcome).toBe('suggest_redirect');
    expect(r.redirectTo).toEqual(['National Police Service', 'Law Society of Kenya']);
    expect(r.requiresOfficerConfirmation).toBe(true);
  });
  it('T-R15-5 not verified yet: officer review', () => {
    const r = screenRespondent({ ...adv, onRoll: null, practisingCertificateCurrent: null });
    expect(r.outcome).toBe('officer_review');
    expect(r.flags).toContain('R15_VERIFICATION_PENDING');
  });
  it('T-R15-6 firms and firm employees are in scope', () => {
    for (const type of ['firm', 'firm_employee'] as const) {
      expect(screenRespondent({ type, onRoll: null, linkedToFirm: true, practisingCertificateCurrent: null }).outcome).toBe('in_scope');
    }
  });
  it('T-R15-7 recorded as firm or firm_employee: in scope with no flags, on the Roll or not', () => {
    for (const type of ['firm', 'firm_employee'] as const) {
      for (const onRoll of [true, false, null]) {
        expect(screenRespondent({ type, onRoll, linkedToFirm: true, practisingCertificateCurrent: null }))
          .toEqual({ outcome: 'in_scope', redirectTo: [], flags: [], requiresOfficerConfirmation: false });
      }
    }
  });
  it('T-R15-8 recorded as advocate and only linked to a firm: in scope, but flagged not on the Roll', () => {
    expect(screenRespondent({ ...adv, onRoll: false, linkedToFirm: true, practisingCertificateCurrent: null }))
      .toEqual({ outcome: 'in_scope', redirectTo: [], flags: ['R15_NOT_ON_ROLL'], requiresOfficerConfirmation: false });
  });
  it('P (R15): an advocate not on the Roll is always flagged, linked to a firm or not', () => {
    fc.assert(fc.property(fc.boolean(), fc.constantFrom<boolean | null>(true, false, null), (linkedToFirm, pc) => {
      const r = screenRespondent({ type: 'advocate', onRoll: false, linkedToFirm, practisingCertificateCurrent: pc });
      expect(r.flags).toContain('R15_NOT_ON_ROLL');
    }));
  });
  it('P (R01/G1): anything not in scope needs an officer; in-scope never redirects', () => {
    fc.assert(fc.property(
      fc.record({
        type: fc.constantFrom<RespondentType>('advocate', 'firm', 'firm_employee', 'judge', 'magistrate', 'court_staff', 'state_counsel'),
        onRoll: fc.constantFrom<boolean | null>(true, false, null),
        linkedToFirm: fc.boolean(),
        practisingCertificateCurrent: fc.constantFrom<boolean | null>(true, false, null),
      }),
      (input) => {
        const r = screenRespondent(input);
        expect(['in_scope', 'suggest_redirect', 'officer_review']).toContain(r.outcome);
        if (r.outcome !== 'in_scope') expect(r.requiresOfficerConfirmation).toBe(true);
        if (r.outcome === 'in_scope') expect(r.redirectTo).toEqual([]);
      },
    ));
  });
});

// ---------- R02 + G1 route decisions ----------
describe('R02 validateRouteDecision', () => {
  const goodReason = 'No payment to the advocate is shown in any document.';

  it('T-R02-1 AI and system actors can never set a route', () => {
    for (const route of ROUTES) {
      for (const actor of [{ type: 'ai' as const, id: 'model' }, { type: 'system' as const, id: 'cron' }]) {
        const r = validateRouteDecision({ route, actor, reason: goodReason });
        expect(r.valid).toBe(false);
        expect(r.errors).toContain('R02_OFFICER_REQUIRED');
      }
    }
  });
  it('T-R02-2 an officer without an id is refused', () => {
    expect(validateRouteDecision({ route: '53_4_cd', actor: { type: 'officer', id: null }, reason: '' }).valid).toBe(false);
  });
  it('T-R02-3 reject, refer, advise-court and redirects need a real reason', () => {
    for (const route of ROUTES_NEEDING_REASON) {
      expect(validateRouteDecision({ route, actor: officer, reason: '          ' }).errors).toContain('R02_REASON_REQUIRED');
      expect(validateRouteDecision({ route, actor: officer, reason: goodReason }).valid).toBe(true);
    }
  });
  it('T-R02-4 calling for an answer (53_4_cd) needs an officer but no reason', () => {
    expect(validateRouteDecision({ route: '53_4_cd', actor: officer, reason: '' }).valid).toBe(true);
  });
  it('P: only a named officer ever produces a valid decision', () => {
    fc.assert(fc.property(
      fc.constantFrom<Route>(...ROUTES),
      fc.constantFrom<'officer' | 'ai' | 'system'>('officer', 'ai', 'system'),
      fc.option(fc.string({ minLength: 1 }), { nil: null }),
      fc.string(),
      (route, type, id, reason) => {
        const r = validateRouteDecision({ route, actor: { type, id }, reason });
        if (r.valid) { expect(type).toBe('officer'); expect(id).not.toBeNull(); }
      },
    ));
  });
});

// ---------- R04 IHADR heuristic ----------
describe('R04 suggestIhadr', () => {
  const ok = { allegesDishonesty: false, admittedCents: KES(600_000), priorComplaintsAgainstAdvocate: 0 };
  it('T-R04-1 suggests IHADR for a first, non-dishonest complaint with money admitted', () => {
    expect(suggestIhadr(ok)).toEqual({ suggest: true, basis: 'app_heuristic', decidedBy: 'officer' });
  });
  it('T-R04-2 does not suggest it when dishonesty is alleged, there are prior complaints, or nothing is admitted', () => {
    expect(suggestIhadr({ ...ok, allegesDishonesty: true }).suggest).toBe(false);
    expect(suggestIhadr({ ...ok, priorComplaintsAgainstAdvocate: 2 }).suggest).toBe(false);
    expect(suggestIhadr({ ...ok, admittedCents: 0 }).suggest).toBe(false);
  });
});

// ---------- R16 client account hint ----------
describe('R16 clientAccountHint', () => {
  it.each([
    ['Mfano & Co. Advocates Client Account', false],
    ['MFANO AND COMPANY ADVOCATES - CLIENTS A/C', false],
    ['Mfano & Co Trust Account', false],
    ['Mfano & Co. Advocates', true],
    ['Clientele Holdings Ltd', true],
    ['Trustworthy Motors', true],
    ['', true],
  ])('T-R16 "%s" -> hint %s', (name, expected) => {
    expect(clientAccountHint(name)).toBe(expected);
  });
});

// ---------- R21 status machine ----------
describe('R21 isAllowedTransition', () => {
  it('T-R21-1 known good and bad moves', () => {
    expect(isAllowedTransition('received', 'preliminary_enquiry')).toBe(true);
    expect(isAllowedTransition('received', 'order_issued')).toBe(false);
    expect(isAllowedTransition('awaiting_advocate', 'order_drafted')).toBe(false);
    expect(isAllowedTransition('reopened', 'ledger_review')).toBe(true);
  });
  it('T-R21-2 terminal statuses have no way out', () => {
    for (const from of TERMINAL_STATUSES) for (const to of CASE_STATUSES) {
      expect(isAllowedTransition(from, to)).toBe(false);
    }
  });
  it('T-R21-3 nothing returns to "received" and the function matches TRANSITIONS exactly', () => {
    for (const from of CASE_STATUSES) for (const to of CASE_STATUSES) {
      expect(isAllowedTransition(from, to)).toBe(TRANSITIONS[from].includes(to));
      if (to === 'received') expect(isAllowedTransition(from, to)).toBe(false);
    }
  });
});

// ---------- Fix 1: partial admission and money trail (R07) ----------
const partly = (id: string, kes: number, admittedKes: number): LedgerLine =>
  ({ id, amountCents: KES(kes), status: 'partly_admitted', admittedCents: KES(admittedKes) });
const partialArb = fc.integer({ min: 2, max: 1_000_000_000 }).chain((amount) => fc.record({
  id: fc.uuid(),
  amountCents: fc.constant(amount),
  status: fc.constant<LineStatus>('partly_admitted'),
  admittedCents: fc.integer({ min: 1, max: amount - 1 }),
}));
const admittedPart = (l: LedgerLine) =>
  l.status === 'admitted' ? l.amountCents : l.status === 'partly_admitted' ? (l.admittedCents ?? 0) : 0;

describe('Fix 1 partial admission and money trail', () => {
  const base = { matter: 'surrender_of_funds_or_property' as const, civilSuitFiled: false };

  it('T-R07-7 one KSh 850,000 line, advocate admits KSh 600,000', () => {
    expect(checkSurrenderOrder({ ...base, lines: [partly('a', 850_000, 600_000)] }))
      .toEqual({ allowed: true, amountCents: KES(600_000), reasons: [] });
    const t = ledgerTotals([partly('a', 850_000, 600_000)]);
    expect(t.admittedCents).toBe(KES(600_000));
    expect(t.disputedCents).toBe(KES(250_000));
    expect(t.totalCents).toBe(KES(850_000));
  });
  it('T-R07-8 rejects admissions that do not match the status', () => {
    expect(() => ledgerTotals([partly('a', 100, 100)])).toThrow(RangeError);   // whole line: use 'admitted'
    expect(() => ledgerTotals([partly('a', 100, 0)])).toThrow(RangeError);     // nothing admitted: use 'disputed'
    expect(() => ledgerTotals([partly('a', 100, 150)])).toThrow(RangeError);   // more than claimed
    expect(() => ledgerTotals([{ id: 'a', amountCents: KES(100), status: 'disputed', admittedCents: 1 }])).toThrow(RangeError);
    expect(() => ledgerTotals([{ id: 'a', amountCents: KES(100), status: 'admitted', admittedCents: KES(50) }])).toThrow(RangeError);
  });
  it('P: undisputed = sum of admitted parts, never more than the claim', () => {
    fc.assert(fc.property(
      fc.array(fc.oneof(lineArb, partialArb) as fc.Arbitrary<LedgerLine>, { maxLength: 40 }),
      (lines) => {
        const r = checkSurrenderOrder({ ...base, lines });
        const t = ledgerTotals(lines);
        expect(r.amountCents).toBe(lines.reduce((s, l) => s + admittedPart(l), 0));
        expect(r.amountCents).toBeLessThanOrEqual(t.totalCents);
        expect(t.claimedCents + t.admittedCents + t.disputedCents + t.unansweredCents).toBe(t.totalCents);
      },
    ));
  });
  it('T-M-1 money trail: buyer pays KSh 850,000 in, KSh 20,000 stamp duty out -> KSh 830,000 held', () => {
    expect(netHeldCents([
      { id: 'm1', amountCents: KES(850_000), direction: 'third_party_to_advocate', occurredOn: '2026-03-02', sourceRef: 'doc:1#row:4' },
      { id: 'm2', amountCents: KES(20_000), direction: 'advocate_to_third_party', occurredOn: '2026-03-09', sourceRef: 'doc:2#row:1' },
    ])).toBe(KES(830_000));
  });
  it('T-M-2 money trail rejects zero, negative or fractional amounts', () => {
    for (const bad of [0, -5, 1.5]) {
      expect(() => netHeldCents([{ id: 'x', amountCents: bad, direction: 'client_to_advocate', occurredOn: '2026-01-01', sourceRef: 's' }]))
        .toThrow(RangeError);
    }
  });
});

// ---------- Fix 2: which case status each route leads to (R02, R21) ----------
describe('Fix 2 statusForRoute', () => {
  it('T-R02-5 each route lands on its status', () => {
    expect(statusForRoute('53_4_cd', 'preliminary_enquiry')).toBe('awaiting_advocate');
    expect(statusForRoute('53_4_a', 'preliminary_enquiry')).toBe('rejected_no_substance');
    expect(statusForRoute('53_4_b', 'ledger_review')).toBe('referred_tribunal');
    expect(statusForRoute('53_4_e', 'investigation')).toBe('advised_to_court');
    expect(statusForRoute('53_5_ihadr', 'ledger_review')).toBe('ihadr');
    expect(statusForRoute('out_of_scope_other_body', 'received')).toBe('redirected_out_of_scope');
  });
  it('T-R02-6 a route chosen from the wrong status is refused', () => {
    expect(() => statusForRoute('53_4_cd', 'ledger_review')).toThrow(RangeError);
    expect(() => statusForRoute('53_4_a', 'order_issued')).toThrow(RangeError);
    expect(() => statusForRoute('53_5_ihadr', 'closed_recovered')).toThrow(RangeError);
  });
  it('T-R02-7 every allowed route move is also an allowed status move', () => {
    for (const route of ROUTES) {
      expect(ROUTE_ALLOWED_FROM[route].length).toBeGreaterThan(0);
      for (const from of ROUTE_ALLOWED_FROM[route]) {
        expect(isAllowedTransition(from, ROUTE_TARGET_STATUS[route])).toBe(true);
        expect(statusForRoute(route, from)).toBe(ROUTE_TARGET_STATUS[route]);
      }
    }
  });
});

// ---------- Fix 4: the exact moment a deadline expires (R09) ----------
describe('Fix 4 deadline expiry', () => {
  it('T-R09-6 a deadline on Tue 15 Dec 2026 expires at 21:00 UTC that day (midnight in Nairobi)', () => {
    expect(deadlineExpiresAt('2026-12-15')).toBe('2026-12-15T21:00:00.000Z');
  });
  it('T-R09-7 not overdue one millisecond before, overdue at the instant', () => {
    expect(isOverdue('2026-12-15T20:59:59.999Z', '2026-12-15')).toBe(false); // 23:59:59.999 in Nairobi
    expect(isOverdue('2026-12-15T21:00:00.000Z', '2026-12-15')).toBe(true);  // 00:00 on 16 Dec in Nairobi
  });
  it('T-R09-8 works across month and year ends', () => {
    expect(deadlineExpiresAt('2026-12-31')).toBe('2026-12-31T21:00:00.000Z');
    expect(deadlineExpiresAt('2027-02-28')).toBe('2027-02-28T21:00:00.000Z');
  });
  it('P: expiry is always 21:00 UTC on the deadline date', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 3000 }), (n) => {
      const d = addDays(BASE, n);
      expect(deadlineExpiresAt(d)).toBe(`${d}T21:00:00.000Z`);
    }));
  });
});

// ---------- R03 answer period in working days (v1) ----------
describe('R03 answerDeadline', () => {
  const HOLIDAYS = ['2026-12-12', '2026-12-25', '2026-12-26', '2027-01-01'];
  const isWorkingDay = (iso: string, holidays: readonly string[]) =>
    weekday(iso) !== 0 && weekday(iso) !== 6 && !holidays.includes(iso);

  it('T-R03-0b the default answer period is 10 working days, not statutory', () => {
    expect(DEFAULT_ADVOCATE_RESPONSE_DAYS).toEqual({ days: 10, unit: 'working_days', statutory: false });
  });
  it('T-R03-1 the service day does not count: Mon 7 Dec 2026 + 10 working days -> Mon 21 Dec 2026', () => {
    expect(answerDeadline('2026-12-07', 10, [])).toBe('2026-12-21');
  });
  it('T-R03-2 skips weekends and holidays: Fri 18 Dec 2026 + 10 -> Tue 5 Jan 2027', () => {
    expect(answerDeadline('2026-12-18', 10, HOLIDAYS)).toBe('2027-01-05');
  });
  it('T-R03-3 a notice served on a Saturday: Sat 5 Dec 2026 + 10 -> Fri 18 Dec 2026', () => {
    expect(answerDeadline('2026-12-05', 10, HOLIDAYS)).toBe('2026-12-18');
  });
  it('T-R03-4 a holiday added inside the period moves the deadline one day later', () => {
    expect(answerDeadline('2026-12-07', 10, ['2026-12-14'])).toBe('2026-12-22');
  });
  it('T-R03-5 rejects a bad period or date', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => answerDeadline('2026-12-07', bad, [])).toThrow(RangeError);
    expect(() => answerDeadline('2026-02-30', 10, [])).toThrow(RangeError);
    expect(() => answerDeadline('7/12/2026', 10, [])).toThrow(RangeError);
  });
  it('P: the deadline is a working day after service, with exactly N working days counted', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1500 }),
      fc.integer({ min: 1, max: 30 }),
      fc.uniqueArray(fc.integer({ min: 0, max: 1600 }), { maxLength: 30 }),
      (n, days, hol) => {
        const served = addDays(BASE, n);
        const holidays = hol.map((h) => addDays(BASE, h));
        const deadline = answerDeadline(served, days, holidays);
        expect(deadline > served).toBe(true);
        expect(isWorkingDay(deadline, holidays)).toBe(true);
        let counted = 0;
        for (let d = addDays(served, 1); d <= deadline; d = addDays(d, 1)) if (isWorkingDay(d, holidays)) counted += 1;
        expect(counted).toBe(days);
      },
    ));
  });
  it('P: adding a holiday never moves the deadline earlier', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1500 }),
      fc.integer({ min: 1, max: 30 }),
      fc.uniqueArray(fc.integer({ min: 0, max: 1600 }), { maxLength: 20 }),
      fc.integer({ min: 0, max: 1600 }),
      (n, days, hol, extra) => {
        const served = addDays(BASE, n);
        const holidays = hol.map((h) => addDays(BASE, h));
        const before = answerDeadline(served, days, holidays);
        const after = answerDeadline(served, days, [...holidays, addDays(BASE, extra)]);
        expect(after >= before).toBe(true);
      },
    ));
  });
});

// ---------- R02 calling for an answer after a failed early IHADR (v1) ----------
describe('R02 call for an answer from IHADR', () => {
  it('T-R02-8 calling for an answer from IHADR starts a new answer period', () => {
    expect(statusForRoute('53_4_cd', 'ihadr')).toBe('awaiting_advocate');
  });
});
