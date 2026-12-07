import { describe, expect, it } from 'vitest';
import { MOCK_REGISTER } from '../verification/mock-register';
import { lookupRegister, parseChoice, planVerification, type VerificationTarget } from './verify';

const CASE = '11111111-2222-3333-4444-555555555555';
const OFFICER = '99999999-8888-4777-8666-555555555555';
const ADVOCATE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const entry = MOCK_REGISTER[0]!;

function target(overrides: Partial<VerificationTarget> = {}): VerificationTarget {
  return {
    caseId: CASE,
    advocate: { id: ADVOCATE_ID, fullName: entry.fullName, admissionNo: entry.admissionNo, onRoll: null, practisingStatus: 'unknown', verificationSource: null, verifiedAt: null },
    respondent: { type: 'advocate', linkedToFirm: false },
    ...overrides,
  };
}

describe('the officer\'s choice from the form', () => {
  it('reads a candidate, none of these, and not on the Roll; anything else is no choice', () => {
    expect(parseChoice('match:ADV/123')).toEqual({ kind: 'match', admissionNo: 'ADV/123' });
    expect(parseChoice('none_of_these')).toEqual({ kind: 'none_of_these' });
    expect(parseChoice('not_on_roll')).toEqual({ kind: 'not_on_roll' });
    expect(parseChoice('match:')).toBeUndefined();
    expect(parseChoice('drop table')).toBeUndefined();
  });
});

describe('the register lookup', () => {
  it('finds a register entry by name, and only ever returns candidates', async () => {
    const lookup = await lookupRegister({ name: entry.fullName });
    expect(lookup.kind).toBe('register');
    expect(lookup.matches.map((m) => m.entry.admissionNo)).toContain(entry.admissionNo);
  });
});

describe('planning a confirmation', () => {
  it('a match confirmed by an officer writes the advocate result and a record with the officer named', async () => {
    const plan = await planVerification({ target: target(), choice: { kind: 'match', admissionNo: entry.admissionNo }, officerId: OFFICER });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.advocateUpdate).toMatchObject({ advocateId: ADVOCATE_ID, verificationSource: 'mock' });
    expect(plan.plan.record).toMatchObject({ case_id: CASE, advocate_id: ADVOCATE_ID, officer_confirmed: true, confirmed_by: OFFICER, adapter: 'mock' });
  });

  it('none of these writes no advocate result, but still records the officer\'s check', async () => {
    const plan = await planVerification({ target: target(), choice: { kind: 'none_of_these' }, officerId: OFFICER });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.advocateUpdate).toBeNull();
    expect(plan.plan.record).toMatchObject({ officer_confirmed: true, confirmed_by: OFFICER });
  });

  it('a choice that is not one of the candidates is refused', async () => {
    const plan = await planVerification({ target: target(), choice: { kind: 'match', admissionNo: 'NOT-IN-REGISTER' }, officerId: OFFICER });
    expect(plan).toEqual({ ok: false, errors: ['choice_not_a_candidate'] });
  });

  it('no officer, no choice, no advocate and no respondent type are each refused', async () => {
    expect(await planVerification({ target: target(), choice: { kind: 'none_of_these' }, officerId: null })).toEqual({ ok: false, errors: ['officer_required'] });
    expect(await planVerification({ target: target(), choice: undefined, officerId: OFFICER })).toEqual({ ok: false, errors: ['choice_required'] });
    expect(await planVerification({ target: target({ advocate: null }), choice: { kind: 'none_of_these' }, officerId: OFFICER })).toEqual({ ok: false, errors: ['no_advocate'] });
    expect(await planVerification({ target: target({ respondent: { type: null, linkedToFirm: false } }), choice: { kind: 'none_of_these' }, officerId: OFFICER })).toEqual({ ok: false, errors: ['respondent_unknown'] });
  });
});
