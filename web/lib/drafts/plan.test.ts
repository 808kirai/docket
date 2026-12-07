import { describe, expect, it } from 'vitest';
import { answered, DOC_ID } from '../ledger/testing';
import { COMPENSATION_CAP_CENTS } from '../rules/constants';
import { formatKes } from './money';
import { planDraft, type DraftRequest } from './plan';

const ref = (row: number) => `doc:${DOC_ID}#row:${row}`;
const BASE: Omit<DraftRequest, 'kind'> = {
  lang: 'en', reference: 'ACC/2026/000001', status: 'order_drafted', ruleVersion: '2026-12-02-v1.5',
  statuteVersion: 's.53 as consolidated 26 Apr 2024', ledger: [],
};
const LINES = [
  answered('l1', 85_000_000, { position: 'admit_part', admittedCents: 60_000_000, reason: 'fees_claimed' }, { source_ref: ref(1) }),
  answered('l2', 10_000_000, { position: 'admit' }, { source_ref: ref(2) }),
  answered('l3', 5_000_000, { position: 'dispute' }, { source_ref: ref(3) }),
];

describe('a surrender draft takes its amount from the ledger', () => {
  it('the amount is the admitted total of the claim lines, and the body shows that amount', () => {
    const plan = planDraft({ ...BASE, kind: 'surrender_order', ledger: LINES, matterIsSurrender: true, civilSuitFiled: false });
    expect(plan).toMatchObject({ ok: true, amountCents: 70_000_000 });
    if (plan.ok) expect(plan.body).toContain(formatKes(70_000_000));
  });
  it('refused without the matter confirmed, and refused when a civil suit is filed', () => {
    expect(planDraft({ ...BASE, kind: 'surrender_order', ledger: LINES, matterIsSurrender: false })).toMatchObject({ ok: false, errors: ['R07_NOT_SURRENDER_MATTER'] });
    expect(planDraft({ ...BASE, kind: 'surrender_order', ledger: LINES, matterIsSurrender: true, civilSuitFiled: true })).toMatchObject({ ok: false, errors: ['R07_CIVIL_SUIT_BAR'] });
  });
});

describe('a compensation draft: the amount, the cap, and "Loss this award covers"', () => {
  it('needs an amount and a loss; an empty loss is refused', () => {
    expect(planDraft({ ...BASE, kind: 'compensation_rec' })).toMatchObject({ ok: false, errors: ['amount_required'] });
    expect(planDraft({ ...BASE, kind: 'compensation_rec', requestedCents: 1_000_000, lossCovers: '  ' })).toMatchObject({ ok: false, errors: ['loss_covers_required'] });
  });
  it('is capped by what is already awarded on the complaint', () => {
    const plan = planDraft({ ...BASE, kind: 'compensation_rec', requestedCents: 6_000_000, lossCovers: 'Fees paid', alreadyAwardedCents: 6_000_000 });
    expect(plan).toMatchObject({ ok: true, amountCents: COMPENSATION_CAP_CENTS - 6_000_000 });
  });
  it('the registration block is on the compensation order only', () => {
    const plan = planDraft({ ...BASE, kind: 'compensation_rec', requestedCents: 1_000_000, lossCovers: 'Fees paid' });
    expect(plan.ok && plan.body).toContain('For registration with the High Court under s.53(6A)');
  });
});

describe('the other drafts', () => {
  it('the call for an answer needs its deadline', () => {
    expect(planDraft({ ...BASE, kind: 'call_for_answer' })).toMatchObject({ ok: false, errors: ['deadline_required'] });
    const plan = planDraft({ ...BASE, kind: 'call_for_answer', deadline: '2026-12-14' });
    expect(plan.ok && plan.body).toContain('2026-12-14');
  });
  it('the fee note has no stored amount; the referral is a placeholder', () => {
    expect(planDraft({ ...BASE, kind: 'fee_note_order' })).toMatchObject({ ok: true, amountCents: null });
    const referral = planDraft({ ...BASE, kind: 'referral' });
    expect(referral.ok && referral.body).toContain('wording to be supplied by the Commission');
  });
  it('the summary shows the ledger\'s admitted and disputed totals, from the lines', () => {
    const plan = planDraft({ ...BASE, kind: 'summary', ledger: LINES, nextStep: 'Respond to the notice' });
    expect(plan.ok && plan.body).toContain(`Admitted on the ledger: ${formatKes(70_000_000)}`);
    // Disputed is the part not admitted (R07): the 25,000,000 left on the partly admitted line, plus the 5,000,000 disputed line.
    expect(plan.ok && plan.body).toContain(`Disputed: ${formatKes(30_000_000)}`);
  });
});
