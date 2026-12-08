// The officer's view of the screening: stored flags are shown as they are; a case with none stored is screened
// again from its type, so an out-of-scope complaint is never shown without its suggestion (R01, R14, R15).
import { describe, expect, it } from 'vitest';
import { JUDICIARY_REDIRECTS, STATE_COUNSEL_REDIRECTS } from '../rules/constants';
import { screeningView } from './view';

describe('the screening shown to the officer', () => {
  it.each(['judge', 'magistrate', 'court_staff'] as const)('%s with no stored flags: the R14 suggestion and both judiciary names', (type) => {
    const view = screeningView(type, []);
    expect(view.flags).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.redirectTo).toEqual([...JUDICIARY_REDIRECTS]);
    expect(view.redirectTo).toEqual(['Judicial Service Commission', 'Office of the Judiciary Ombudsman']);
    expect(view.recomputed).toBe(true);
  });

  it('State Counsel: the Attorney-General\'s office only; the prosecutor is a note, not a route', () => {
    const view = screeningView('state_counsel', []);
    expect(view.flags).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.redirectTo).toEqual([...STATE_COUNSEL_REDIRECTS]);
    expect(view.redirectTo.join(' ')).not.toMatch(/Public Prosecutions/);
  });

  it('stored flags win over what the type would give now, and no redirect is recomputed', () => {
    const view = screeningView('advocate', ['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.flags).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.redirectTo).toEqual([]);
    expect(view.recomputed).toBe(false);
  });

  it('stored flags are shown as they are', () => {
    const view = screeningView('magistrate', ['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.flags).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    expect(view.recomputed).toBe(false);
  });

  it('an advocate not verified yet: the pending flag, and no redirect', () => {
    const view = screeningView('advocate', []);
    expect(view.flags).toEqual(['R15_VERIFICATION_PENDING']);
    expect(view.redirectTo).toEqual([]);
  });

  it('a firm with nothing to flag', () => {
    expect(screeningView('firm', [])).toEqual({ flags: [], redirectTo: [], recomputed: true });
  });
});
