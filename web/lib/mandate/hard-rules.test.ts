import { describe, expect, it } from 'vitest';
import { hardOutcome } from './hard-rules';
import type { RespondentInput } from '../rules/types';

const ADVOCATE: RespondentInput = { type: 'advocate', onRoll: true, linkedToFirm: false, practisingCertificateCurrent: true };

describe('the rules before the model', () => {
  it('a magistrate, a judge or court staff is out of scope by rule', () => {
    for (const type of ['magistrate', 'judge', 'court_staff'] as const) {
      expect(hardOutcome({ respondent: { ...ADVOCATE, type }, allegesForgeryOrFraud: false }))
        .toEqual({ kind: 'rule_route', route: 'out_of_scope_other_body', flags: ['R14_OUT_OF_SCOPE_RESPONDENT'] });
    }
  });

  it('State Counsel is out of scope by rule too', () => {
    expect(hardOutcome({ respondent: { ...ADVOCATE, type: 'state_counsel' }, allegesForgeryOrFraud: false })).toMatchObject({ kind: 'rule_route', route: 'out_of_scope_other_body' });
  });

  it('a person not on the Roll is redirected by rule', () => {
    const notOnRoll: RespondentInput = { ...ADVOCATE, onRoll: false, linkedToFirm: false };
    expect(hardOutcome({ respondent: notOnRoll, allegesForgeryOrFraud: false })).toMatchObject({ kind: 'rule_route', route: 'redirect_not_advocate' });
  });

  it('an advocate in scope is left open for the model and the officer', () => {
    expect(hardOutcome({ respondent: ADVOCATE, allegesForgeryOrFraud: false })).toEqual({ kind: 'open', flags: [] });
  });

  it('a forgery or fraud allegation is never routed automatically: both options are shown (R20)', () => {
    expect(hardOutcome({ respondent: ADVOCATE, allegesForgeryOrFraud: true })).toEqual({ kind: 'both_options', flags: ['R20_FORGERY_OR_FRAUD'] });
  });

  it('a rule route still wins over the R20 flag, and the flag is kept', () => {
    expect(hardOutcome({ respondent: { ...ADVOCATE, type: 'magistrate' }, allegesForgeryOrFraud: true })).toEqual({
      kind: 'rule_route', route: 'out_of_scope_other_body', flags: ['R14_OUT_OF_SCOPE_RESPONDENT', 'R20_FORGERY_OR_FRAUD'],
    });
  });
});
