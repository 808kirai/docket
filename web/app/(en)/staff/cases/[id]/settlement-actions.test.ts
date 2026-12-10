// The settlement form's action: an officer only, a case that is in ihadr, a plan that checks, then one save. Each
// refusal goes back with its code and writes nothing. The amounts and dates pair up by row position.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => guard.result),
}));

const state = vi.hoisted(() => ({
  view: null as null | { status: string },
  save: vi.fn(async (): Promise<unknown> => ({ ok: true })),
  officerRest: vi.fn(async () => ({ tag: 'officer' })),
  loadCase: vi.fn(async (): Promise<unknown> => null),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: () => state.officerRest(),
}));
vi.mock('../../../../../lib/officer/data', () => ({
  loadCase: (...args: unknown[]) => state.loadCase(...(args as [])),
}));
vi.mock('../../../../../lib/ihadr/settlement-save', () => ({
  saveSettlementAndMove: (...args: unknown[]) => state.save(...(args as [])),
}));

import { deadlineExpiresAt } from '../../../../../lib/rules';
import { saveSettlement } from './settlement-actions';

const CASE = '11111111-2222-3333-4444-555555555555';
const OFFICER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function form(fields: Record<string, string | string[]>): FormData {
  const out = new FormData();
  out.set('lang', 'en');
  out.set('caseId', CASE);
  for (const [name, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) out.append(name, v);
  }
  return out;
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

const goodRows = {
  terms: 'Paid in instalments.',
  amount: ['15,000', '', '15,000'],
  lastDay: ['2026-12-14', '', '2027-01-14'],
};

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: OFFICER, role: 'officer' };
  state.view = { status: 'ihadr' };
  state.loadCase.mockImplementation(async () => state.view);
  state.save.mockImplementation(async () => ({ ok: true }));
});

describe('saveSettlement', () => {
  it('a user who is not an officer is sent back before anything is read or written', async () => {
    guard.result = { status: 'forbidden' };
    expect(await redirectOf(saveSettlement(form(goodRows)))).toMatch(/\?error=1$/);
    expect(state.officerRest).not.toHaveBeenCalled();
    expect(state.loadCase).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
  });

  it('a case that is not in ihadr goes back with not_ihadr, and nothing is written', async () => {
    state.view = { status: 'awaiting_advocate' };
    expect(await redirectOf(saveSettlement(form(goodRows)))).toMatch(/\?settlement=not_ihadr$/);
    expect(state.save).not.toHaveBeenCalled();
  });

  it('a case that cannot be found goes back with not_ihadr, and nothing is written', async () => {
    state.view = null;
    expect(await redirectOf(saveSettlement(form(goodRows)))).toMatch(/\?settlement=not_ihadr$/);
    expect(state.save).not.toHaveBeenCalled();
  });

  it('a plan that does not check goes back with its first error code, before the case is read or anything is written', async () => {
    const to = await redirectOf(saveSettlement(form({ ...goodRows, amount: ['15,000.50', '', '15,000'] })));
    expect(to).toMatch(/\?settlement=not_whole_shillings$/);
    expect(state.loadCase).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
  });

  it('no instalment rows at all goes back with no_instalments', async () => {
    expect(await redirectOf(saveSettlement(form({ terms: 'x', amount: ['', '', ''], lastDay: ['', '', ''] }))))
      .toMatch(/\?settlement=no_instalments$/);
    expect(state.save).not.toHaveBeenCalled();
  });

  it.each(['settlement_exists', 'move_failed', 'save_failed'])('the save outcome %s is sent back as that code', async (code) => {
    state.save.mockImplementation(async () => ({ ok: false, code }));
    expect((await redirectOf(saveSettlement(form(goodRows))))).toMatch(`?settlement=${code}`);
  });

  it('only a saved outcome goes back with saved', async () => {
    state.save.mockImplementation(async () => ({ ok: true }));
    expect(await redirectOf(saveSettlement(form(goodRows)))).toMatch(/\?settlement=saved$/);
    expect(state.save).toHaveBeenCalledTimes(1);
  });

  it('a thrown error goes back with save_failed, not saved', async () => {
    state.save.mockImplementation(async () => { throw new Error('network'); });
    expect(await redirectOf(saveSettlement(form(goodRows)))).toMatch(/\?settlement=save_failed$/);
  });

  it('pairs each amount with the date in the same row: an empty row is skipped, the rest keep their order', async () => {
    await redirectOf(saveSettlement(form({
      terms: 'Paid in instalments.',
      amount: ['15,000', '', '20,000'],
      lastDay: ['2026-12-14', '', '2027-01-14'],
    })));
    const [, args] = state.save.mock.calls[0] as unknown as [unknown, { caseId: string; plan: { instalments: { amountCents: number; dueAt: string }[] } }];
    expect(args.caseId).toBe(CASE);
    expect(args.plan.instalments).toEqual([
      { amountCents: 1_500_000, dueAt: deadlineExpiresAt('2026-12-14') },
      { amountCents: 2_000_000, dueAt: deadlineExpiresAt('2027-01-14') },
    ]);
  });

  it('a row with an amount and no date is refused, not paired with the next row\'s date', async () => {
    const to = await redirectOf(saveSettlement(form({
      terms: 'x',
      amount: ['15,000', '20,000'],
      lastDay: ['', '2027-01-14'],
    })));
    expect(to).toMatch(/\?settlement=bad_date$/);
    expect(state.save).not.toHaveBeenCalled();
  });
});

describe('the redirect addresses the case, in the language the form was sent in', () => {
  it('a saved outcome goes back to the exact case page, in English', async () => {
    state.save.mockImplementation(async () => ({ ok: true }));
    expect(await redirectOf(saveSettlement(form(goodRows)))).toBe(`/staff/cases/${CASE}?settlement=saved`);
  });

  it('a saved outcome goes back to the exact case page, in Kiswahili', async () => {
    state.save.mockImplementation(async () => ({ ok: true }));
    const fields = new FormData();
    fields.set('lang', 'sw');
    fields.set('caseId', CASE);
    fields.append('terms', 'Paid in instalments.');
    fields.append('amount', '15,000');
    fields.append('lastDay', '2026-12-14');
    expect(await redirectOf(saveSettlement(fields))).toBe(`/sw/staff/cases/${CASE}?settlement=saved`);
  });

  it('an error code goes back to the exact case page with that code', async () => {
    state.save.mockImplementation(async () => ({ ok: false, code: 'settlement_exists' }));
    expect(await redirectOf(saveSettlement(form(goodRows)))).toBe(`/staff/cases/${CASE}?settlement=settlement_exists`);
  });
});
