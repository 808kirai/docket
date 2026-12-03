import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareReview } from './review';

const OFFICER = 'officer-1';
const ROUTE_SUGGESTION = { id: 'sugg-1', route: '53_4_a' };

describe('the AI panel records a review and nothing more', () => {
  it('accept is recorded with the officer, no reason needed', () => {
    expect(prepareReview({ suggestion: ROUTE_SUGGESTION, action: 'accept', officerId: OFFICER, reason: '' }))
      .toEqual({ ok: true, row: { suggestion_id: 'sugg-1', officer_id: OFFICER, action: 'accept', reason: null, final_value: null } });
  });

  it('an override needs a non-blank reason', () => {
    expect(prepareReview({ suggestion: { id: 's', route: null }, action: 'override', officerId: OFFICER, reason: '   ' }))
      .toEqual({ ok: false, errors: ['override_reason_required'] });
  });

  it('an override of a route that needs a reason needs 10 characters (R02)', () => {
    expect(prepareReview({ suggestion: ROUTE_SUGGESTION, action: 'override', officerId: OFFICER, reason: 'too short' }))
      .toEqual({ ok: false, errors: ['reason_too_short'] });
    expect(prepareReview({ suggestion: ROUTE_SUGGESTION, action: 'override', officerId: OFFICER, reason: 'long enough now' }).ok).toBe(true);
  });

  it('an edit needs the value the officer wrote', () => {
    expect(prepareReview({ suggestion: ROUTE_SUGGESTION, action: 'edit', officerId: OFFICER, reason: '' }))
      .toEqual({ ok: false, errors: ['edited_value_required'] });
  });

  it('no officer, no review', () => {
    expect(prepareReview({ suggestion: ROUTE_SUGGESTION, action: 'accept', officerId: null, reason: '' }))
      .toEqual({ ok: false, errors: ['officer_required'] });
  });

  it('the panel never moves a case: this file does not name the transition, or write to the cases table', () => {
    const source = readFileSync(new URL('./review.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/transition/i);
    expect(source).not.toMatch(/cases/);
  });
});
