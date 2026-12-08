import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { COMPENSATION_CAP_CENTS } from '../rules/constants';
import { answered, DOC_ID } from '../ledger/testing';
import { formatKes } from './money';
import { planCompensationDraft } from './compensation';
import { planSurrenderDraft } from './surrender';
import { DRAFT_KINDS, ORDER_KINDS, renderDraft, type DraftFacts } from './templates';
import { en as enStrings, sw as swStrings } from './strings-check';

const SURRENDER = 'surrender_of_funds_or_property' as const;
const FACTS: DraftFacts = { reference: 'ACC/2026/000001', ruleVersion: '2026-12-02-v1.5', statuteVersion: 's.53 as consolidated 26 Apr 2024' };
const ref = (row: number) => `doc:${DOC_ID}#row:${row}`;

describe('money in a draft', () => {
  it('shows whole shillings with thousands grouped, and two cent digits', () => {
    expect(formatKes(45_000_00)).toBe('KES 45,000.00');
    expect(formatKes(60_000_000)).toBe('KES 600,000.00');
    expect(formatKes(5)).toBe('KES 0.05');
    expect(formatKes(0)).toBe('KES 0.00');
  });
  it('refuses anything that is not a whole, non-negative number of cents', () => {
    expect(() => formatKes(1.5)).toThrow(RangeError);
    expect(() => formatKes(-1)).toThrow(RangeError);
  });
});

describe('the s.53(6) compensation draft (R05): the cap is per complaint', () => {
  it('refuses an empty "Loss this award covers" (a required field)', () => {
    expect(planCompensationDraft({ requestedCents: 5_000_00, lossCovers: '   ', alreadyAwardedCents: 0 })).toEqual({ ok: false, errors: ['loss_covers_required'] });
  });
  it('caps the award at the room left after earlier approved awards', () => {
    expect(planCompensationDraft({ requestedCents: 12_000_000, lossCovers: 'Fees paid', alreadyAwardedCents: 0 }))
      .toEqual({ ok: true, amountCents: COMPENSATION_CAP_CENTS, capped: true, lossCovers: 'Fees paid' });
    expect(planCompensationDraft({ requestedCents: 5_000_000, lossCovers: 'Fees paid', alreadyAwardedCents: 9_000_000 }))
      .toEqual({ ok: true, amountCents: 1_000_000, capped: true, lossCovers: 'Fees paid' });
  });
  it('refuses when the cap is already used up', () => {
    expect(planCompensationDraft({ requestedCents: 1_000_00, lossCovers: 'Fees paid', alreadyAwardedCents: COMPENSATION_CAP_CENTS }).ok).toBe(false);
  });
  it('two drafts on one case: the amount of the second is capped by the first, whichever is drafted first', () => {
    const first = planCompensationDraft({ requestedCents: 6_000_000, lossCovers: 'A', alreadyAwardedCents: 0 });
    const second = planCompensationDraft({ requestedCents: 6_000_000, lossCovers: 'B', alreadyAwardedCents: first.ok ? first.amountCents : 0 });
    expect(first).toMatchObject({ ok: true, amountCents: 6_000_000 });
    expect(second).toMatchObject({ ok: true, amountCents: 4_000_000, capped: true });
  });
});

describe('the s.53(6B) surrender draft (R07)', () => {
  it('is blocked when a civil suit is filed', () => {
    const lines = [answered('l1', 100_000_00, { position: 'admit' }, { source_ref: ref(1) })];
    expect(planSurrenderDraft({ matter: SURRENDER, civilSuitFiled: true, lines })).toMatchObject({ ok: false, errors: ['R07_CIVIL_SUIT_BAR'] });
  });
  it('is blocked when nothing is undisputed', () => {
    const lines = [answered('l1', 100_000_00, { position: 'dispute' }, { source_ref: ref(1) })];
    expect(planSurrenderDraft({ matter: SURRENDER, civilSuitFiled: false, lines })).toMatchObject({ ok: false, errors: ['R07_NOTHING_UNDISPUTED'] });
  });
  it('property: the amount of the draft is the ledger\'s admitted total, and the body shows exactly that amount', () => {
    // A partial admission is always between 1 and the line amount less 1, as the ledger requires.
    const lineArb = fc.integer({ min: 1_000, max: 1_000_000_000 }).chain((amount) => fc.tuple(
      fc.constant(amount),
      fc.oneof(
        fc.constant({ position: 'admit' as const }),
        fc.constant({ position: 'dispute' as const }),
        fc.integer({ min: 1, max: amount - 1 }).map((admittedCents) => ({ position: 'admit_part' as const, admittedCents, reason: 'other' as const })),
      ),
    ));
    fc.assert(fc.property(fc.array(lineArb, { minLength: 1, maxLength: 6 }), (rows) => {
      const lines = rows.map(([amount, a], i) => answered(`l${i}`, amount, a, { source_ref: ref(i + 1) }));
      const plan = planSurrenderDraft({ matter: SURRENDER, civilSuitFiled: false, lines });
      // Worked out from the answers, not from the code under test: admitted, or the admitted part, or nothing.
      const expected = rows.reduce((sum, [amount, a]) => sum + (a.position === 'admit' ? amount : a.position === 'admit_part' ? a.admittedCents : 0), 0);
      if (expected === 0) {
        expect(plan.ok).toBe(false);
        return;
      }
      expect(plan).toMatchObject({ ok: true, amountCents: expected });
      expect(renderDraft('surrender_order', 'en', { ...FACTS, amountCents: expected })).toContain(formatKes(expected));
    }));
  });
});

describe('the text of each draft', () => {
  it('every kind exists in English and in Kiswahili, with the DRAFT marker first', () => {
    for (const kind of DRAFT_KINDS) for (const lang of ['en', 'sw'] as const) {
      const body = renderDraft(kind, lang, { ...FACTS, amountCents: 1, lossCovers: 'x', deadline: '2026-12-14', status: 'x', admittedCents: 1, disputedCents: 0, nextStep: 'x' });
      expect(body.startsWith(lang === 'en' ? 'DRAFT' : 'RASIMU'), `${kind}:${lang}`).toBe(true);
      expect(body, `${kind}:${lang}`).not.toMatch(/\{\w+\}/);
    }
  });

  it('every order carries the review line, the appeal line and the footer with both versions (R08, R12, R22)', () => {
    for (const kind of ORDER_KINDS) {
      const body = renderDraft(kind, 'en', { ...FACTS, amountCents: 100, lossCovers: 'Fees paid' });
      expect(body).toContain('Review: an advocate who has not appealed under s.62');
      expect(body).toContain('Appeal: any party aggrieved may appeal to the High Court');
      expect(body).toContain(`Rules version ${FACTS.ruleVersion}. Statute text: ${FACTS.statuteVersion}.`);
    }
  });

  it('the surrender order states the exact s.77 sentence, and has no registration block', () => {
    const body = renderDraft('surrender_order', 'en', { ...FACTS, amountCents: 100 });
    expect(body).toContain('Failure to comply with this order without good and lawful excuse is an offence under section 77 of the Advocates Act and may lead to proceedings under section 60.');
    expect(body).not.toContain('For registration with the High Court');
  });

  it('only a compensation order carries the registration block (R06); the fee note and the summary do not', () => {
    expect(renderDraft('compensation_rec', 'en', { ...FACTS, amountCents: 100, lossCovers: 'Fees paid' })).toContain('For registration with the High Court under s.53(6A)');
    expect(renderDraft('fee_note_order', 'en', FACTS)).not.toContain('For registration');
    expect(renderDraft('summary', 'en', { ...FACTS, status: 'x', admittedCents: 0, disputedCents: 0, nextStep: 'x' })).not.toContain('For registration');
  });

  it('the referral is a placeholder with no legal claim, and the summary is facts only', () => {
    expect(renderDraft('referral', 'en', FACTS)).toContain('wording to be supplied by the Commission');
    const summary = renderDraft('summary', 'en', { ...FACTS, status: 'Waiting for the advocate response', admittedCents: 0, disputedCents: 0, nextStep: 'Respond' });
    expect(summary).not.toMatch(/section|s\.\d|Advocates Act|offence/i);
  });

  it('no draft says fraud, fake or forgery, and the strings match between the two languages', () => {
    for (const kind of DRAFT_KINDS) for (const lang of ['en', 'sw'] as const) {
      expect(renderDraft(kind, lang, { ...FACTS, amountCents: 1, lossCovers: 'x', deadline: 'x', status: 'x', admittedCents: 1, disputedCents: 0, nextStep: 'x' }))
        .not.toMatch(/fraud|fake|forg/i);
    }
    expect(Object.keys(swStrings).filter((k) => k.startsWith('draft.')).sort()).toEqual(Object.keys(enStrings).filter((k) => k.startsWith('draft.')).sort());
  });
});
