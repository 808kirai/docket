import { describe, expect, it } from 'vitest';
import { parseDevSet, scoreMandate, type DevItem, type EvalOutcome } from './eval';
import type { MandateResult } from './suggest';

const item = (suggestedRoute: DevItem['suggestedRoute'], id = 'x'): DevItem => ({
  id, split: 'dev', lang: 'en', text: 'text', respondent: { type: 'advocate', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true },
  allegesForgeryOrFraud: false, suggestedRoute, reviewed_by: null,
});

describe('the mandate eval', () => {
  it('counts a route as right only when the predicted route is the labelled one', () => {
    const outcomes: EvalOutcome[] = [
      { item: item('53_4_cd', 'a'), result: { status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model', suggestion: { route: '53_4_cd', citations: [], reasons: [], missingFacts: [], confidence: 'low' }, chunkIds: [], llm: {} as never } },
      { item: item('53_4_a', 'b'), result: { status: 'suggested', route: '53_4_cd', flags: [], reliesOn: 'model', suggestion: { route: '53_4_cd', citations: [], reasons: [], missingFacts: [], confidence: 'low' }, chunkIds: [], llm: {} as never } },
      { item: item(null, 'c'), result: { status: 'both_options', route: null, flags: ['R20_FORGERY_OR_FRAUD'], reliesOn: 'officer' } },
      { item: item('53_4_b', 'd'), result: { status: 'discarded', reason: 'no_citation', flags: [], chunkIds: [], llm: {} as never } },
    ];
    const score = scoreMandate(outcomes);
    expect(score).toEqual({ items: 4, correct: 2, accuracy: 0.5, byStatus: { suggested: 2, both_options: 1, discarded: 1 }, unverified: true });
  });

  it('has no accuracy for an empty set', () => {
    expect(scoreMandate([]).accuracy).toBeNull();
  });

  it('a rule route counts when it matches', () => {
    const rule: MandateResult = { status: 'rule', route: 'out_of_scope_other_body', flags: [], reliesOn: 'rule', bothOptions: false };
    expect(scoreMandate([{ item: item('out_of_scope_other_body'), result: rule }]).correct).toBe(1);
  });

  it('parses the dev set, and refuses a line with no id, or an unknown route', () => {
    const good = JSON.stringify({ id: 'm-1', split: 'dev', lang: 'en', text: 't', respondent: {}, allegesForgeryOrFraud: false, suggestedRoute: '53_4_cd', reviewed_by: null });
    expect(parseDevSet(`${good}\n`)).toHaveLength(1);
    expect(() => parseDevSet(JSON.stringify({ text: 't', respondent: {} }))).toThrow('needs id');
    expect(() => parseDevSet(JSON.stringify({ id: 'x', text: 't', respondent: {}, suggestedRoute: 'reject' }))).toThrow('suggestedRoute');
  });
});
