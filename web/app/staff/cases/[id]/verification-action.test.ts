// The officer's advocate verification action. The guard and the REST client are faked; the plan is real.
// A refusal writes nothing. A success writes the advocate's result (through the function) and the record.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_REGISTER } from '../../../../lib/verification/mock-register';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../../lib/staff/require', () => ({ requireStaff: vi.fn(async () => guard.result) }));

const fake = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), select: vi.fn() }));
vi.mock('../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => fake),
}));

import { decideVerification } from './verification-action';

const CASE = '11111111-2222-3333-4444-555555555555';
const ADVOCATE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const entry = MOCK_REGISTER[0]!;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function redirectOf(work: Promise<void>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: 'officer-1', role: 'officer' };
  fake.select.mockImplementation(async (table: string) => {
    if (table === 'cases') return [{ advocate_id: ADVOCATE, respondent_type: 'advocate', respondent_linked_to_firm: false }];
    if (table === 'advocates') return [{ id: ADVOCATE, full_name: entry.fullName, admission_no: entry.admissionNo, on_roll: null, practising_status: 'unknown', verification_source: null, verified_at: null }];
    return [];
  });
  fake.rpc.mockResolvedValue(null);
  fake.insert.mockResolvedValue(undefined);
});

describe('decideVerification', () => {
  it('a role that may not decide refuses with error=verify, and nothing is read or written', async () => {
    guard.result = { status: 'forbidden', userId: 'x', role: 'advocate' };
    expect(await redirectOf(decideVerification(form({ caseId: CASE, choice: `match:${entry.admissionNo}`, lang: 'en' })))).toBe(`/staff/cases/${CASE}?error=verify`);
    expect(fake.select).not.toHaveBeenCalled();
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it('a candidate confirmed: the advocate result goes through the function, the record is written, and done goes back', async () => {
    expect(await redirectOf(decideVerification(form({ caseId: CASE, choice: `match:${entry.admissionNo}`, lang: 'en' })))).toBe(`/staff/cases/${CASE}?verified=1`);
    expect(fake.rpc).toHaveBeenCalledWith('confirm_advocate_verification', expect.objectContaining({ p_advocate_id: ADVOCATE, p_verification_source: 'mock' }));
    expect(fake.insert).toHaveBeenCalledWith('verification_records', expect.objectContaining({ officer_confirmed: true, confirmed_by: 'officer-1', advocate_id: ADVOCATE }));
  });

  it('none of these: no advocate result is written, but the officer\'s check is recorded', async () => {
    expect(await redirectOf(decideVerification(form({ caseId: CASE, choice: 'none_of_these', lang: 'sw' })))).toBe(`/sw/staff/cases/${CASE}?verified=1`);
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.insert).toHaveBeenCalledWith('verification_records', expect.objectContaining({ officer_confirmed: true }));
  });

  it('a choice that is not one of the register candidates is refused with a code, and nothing is written', async () => {
    expect(await redirectOf(decideVerification(form({ caseId: CASE, choice: 'match:NOT-IN-REGISTER', lang: 'en' })))).toBe(`/staff/cases/${CASE}?error=verify`);
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it('a database refusal goes back as error=verify, with no database text, and no record is written', async () => {
    fake.rpc.mockRejectedValue(new Error('named_officer_only: secret detail about someone'));
    const to = await redirectOf(decideVerification(form({ caseId: CASE, choice: `match:${entry.admissionNo}`, lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE}?error=verify`);
    expect(to).not.toContain('secret');
    expect(fake.insert).not.toHaveBeenCalled();
  });
});
