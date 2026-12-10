// Confirming a payment: an officer only; the instalment must be in this case; the write is one update of paid_at,
// under the officer's token; a refusal by the database is passed on as its code, and any other failure is a fault.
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

const rest = vi.hoisted(() => ({
  select: vi.fn(),
  update: vi.fn(),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => rest),
}));

import { DatabaseRefusal } from '../../../../../lib/advocate-link/rest';
import { confirmPayment } from './confirm-payment';

const CASE = '11111111-2222-3333-4444-555555555555';
const SETTLEMENT = '77777777-8888-9999-0000-111111111111';
const INSTALMENT = '22222222-3333-4444-5555-666666666666';
const OFFICER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function form(fields: Record<string, string>): FormData {
  const out = new FormData();
  for (const [name, value] of Object.entries(fields)) out.set(name, value);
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

const good = { lang: 'en', caseId: CASE, instalmentId: INSTALMENT };

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: OFFICER, role: 'officer' };
  rest.select.mockImplementation(async (table: string) => {
    if (table === 'instalments') return [{ id: INSTALMENT, settlement_id: SETTLEMENT }];
    if (table === 'settlements') return [{ id: SETTLEMENT }];
    return [];
  });
  rest.update.mockResolvedValue([{ id: INSTALMENT }]);
});

describe('confirming a payment', () => {
  it('someone who is not an officer is sent back before anything is read or written', async () => {
    guard.result = { status: 'forbidden', role: 'complainant' };
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=forbidden`);
    expect(rest.select).not.toHaveBeenCalled();
    expect(rest.update).not.toHaveBeenCalled();
  });

  it('ids that are not uuids are refused with no read or write', async () => {
    expect(await redirectOf(confirmPayment(form({ ...good, instalmentId: 'nope' })))).toBe(`/staff/cases/${CASE}?settle=bad_request`);
    expect(rest.update).not.toHaveBeenCalled();
  });

  it('an instalment that belongs to another case is refused, and nothing is written', async () => {
    rest.select.mockImplementation(async (table: string) => (table === 'instalments' ? [{ id: INSTALMENT, settlement_id: SETTLEMENT }] : []));
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=bad_request`);
    expect(rest.update).not.toHaveBeenCalled();
  });

  it('the write is one update of paid_at, for this unpaid instalment only: the trigger sets who confirmed', async () => {
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=confirmed`);
    expect(rest.update).toHaveBeenCalledTimes(1);
    const [table, query, row] = rest.update.mock.calls[0];
    expect(table).toBe('instalments');
    expect(query).toBe(`id=eq.${INSTALMENT}&paid_at=is.null`);
    expect(Object.keys(row)).toEqual(['paid_at']);
    expect(Number.isNaN(Date.parse(row.paid_at))).toBe(false);
  });

  it('an instalment that is already paid changes nothing and says so', async () => {
    rest.update.mockResolvedValue([]);
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=already_confirmed`);
  });

  it('a refusal by the database is passed on as its code: only an officer can confirm', async () => {
    rest.update.mockRejectedValue(new DatabaseRefusal('payment_not_confirmed_by_officer'));
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=payment_not_confirmed_by_officer`);
  });

  it('a paid instalment cannot be changed: the code is passed on', async () => {
    rest.update.mockRejectedValue(new DatabaseRefusal('paid_instalment_is_final'));
    expect(await redirectOf(confirmPayment(form(good)))).toBe(`/staff/cases/${CASE}?settle=paid_instalment_is_final`);
  });

  it('any other failure is db_failed, and the database text is not shown', async () => {
    rest.update.mockRejectedValue(new Error('new row violates row-level security for Wakili Sampuli'));
    const to = await redirectOf(confirmPayment(form(good)));
    expect(to).toBe(`/staff/cases/${CASE}?settle=db_failed`);
    expect(to).not.toContain('Sampuli');
  });
});
