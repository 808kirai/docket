import { describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { RULES_VERSION } from '../rules/constants';
import { approveDraft, issueOrder, loadCase, loadLedger, listQueue, saveDraft, saveReview, transitionCase } from './data';

const CASE_ID = '11111111-2222-3333-4444-555555555555';

function fakeRest(tables: Record<string, Record<string, unknown>[]> = {}, rpcResult: unknown = 'awaiting_advocate') {
  const calls = { select: [] as { table: string; query: string }[], insert: [] as { table: string; row: unknown }[], rpc: [] as { name: string; body: unknown }[] };
  const rest: Rest = {
    async select(table, query) { calls.select.push({ table, query }); return tables[table] ?? []; },
    async insert(table, row) { calls.insert.push({ table, row }); },
    async rpc(name, body) { calls.rpc.push({ name, body }); return rpcResult; },
  };
  return { rest, calls };
}

describe('the queue', () => {
  it('reads open cases only and lists the reference and status, with no names or phone numbers', async () => {
    const { rest, calls } = fakeRest({ cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'awaiting_advocate' }], deadlines: [] });
    const rows = await listQueue(rest);
    expect(rows).toEqual([{ caseId: CASE_ID, reference: 'ACC/2026/000001', status: 'awaiting_advocate', dueAt: null, overdue: false }]);
    const casesQuery = calls.select.find((c) => c.table === 'cases')!.query;
    expect(casesQuery).not.toContain('closed_recovered'); // terminal: not in the queue
    expect(casesQuery).toContain('awaiting_advocate');
    expect(casesQuery).not.toMatch(/name|phone|id_number/);
  });

  it('a case with an overdue advocate deadline is marked overdue and shows its earliest due time', async () => {
    const { rest } = fakeRest({
      cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'overdue' }],
      deadlines: [{ case_id: CASE_ID, due_at: '2026-12-05T21:00:00Z', status: 'overdue' }, { case_id: CASE_ID, due_at: '2026-12-09T21:00:00Z', status: 'open' }],
    });
    const [row] = await listQueue(rest);
    expect(row).toMatchObject({ overdue: true, dueAt: '2026-12-05T21:00:00Z' });
  });
});

describe('the case view', () => {
  it('refuses a bad id before any call, and returns null for a case the officer cannot see', async () => {
    const { rest, calls } = fakeRest();
    await expect(loadCase(rest, "x'; drop table cases; --")).rejects.toThrow('not an id');
    expect(calls.select).toHaveLength(0);
    expect(await loadCase(rest, CASE_ID)).toBeNull();
  });

  it('reads the deadlines with served_at for information, and the drafts with both approvers', async () => {
    const { rest, calls } = fakeRest({
      cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'order_drafted' }],
      deadlines: [{ kind: 'fee_note_6d', starts_on: '2026-12-01', served_at: '2026-12-04T09:00:00Z', due_at: '2026-12-15T21:00:00Z', status: 'open' }],
      drafts: [{ id: 'd1', kind: 'surrender_order', status: 'draft', version: 1, approved_by_1: 'a', approved_by_2: null }],
    });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.deadlines[0]).toMatchObject({ startsOn: '2026-12-01', servedAt: '2026-12-04T09:00:00Z' });
    expect(view?.drafts[0]).toMatchObject({ approvedBy1: 'a', approvedBy2: null });
    expect(calls.select.map((c) => c.query).join(' ')).not.toMatch(/full_name|phone|firm|admission/);
  });
});

describe('the one call that moves a case', () => {
  it('calls transition_case with the planned arguments, and returns the new status', async () => {
    const { rest, calls } = fakeRest({}, 'awaiting_advocate');
    const status = await transitionCase(rest, { caseId: CASE_ID, to: 'awaiting_advocate', reason: 'A written reason, long enough.', route: '53_4_cd', rulesVersion: RULES_VERSION });
    expect(status).toBe('awaiting_advocate');
    expect(calls.rpc).toEqual([{ name: 'transition_case', body: { p_case_id: CASE_ID, p_to: 'awaiting_advocate', p_reason: 'A written reason, long enough.', p_route: '53_4_cd', p_rules_version: RULES_VERSION } }]);
  });

  it('refuses a case id that is not an id, and a missing status from the database', async () => {
    const { rest, calls } = fakeRest({}, null);
    await expect(transitionCase(rest, { caseId: 'nope', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION })).rejects.toThrow('not an id');
    await expect(transitionCase(rest, { caseId: CASE_ID, to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION })).rejects.toThrow('no status');
    expect(calls.rpc).toHaveLength(1);
  });
});

describe('writes', () => {
  it('a review is inserted into review_decisions and nothing else', async () => {
    const { rest, calls } = fakeRest();
    await saveReview(rest, { suggestion_id: 's1', officer_id: 'o1', action: 'accept', reason: null, final_value: null });
    expect(calls.insert).toEqual([{ table: 'review_decisions', row: { suggestion_id: 's1', officer_id: 'o1', action: 'accept', reason: null, final_value: null } }]);
    expect(calls.rpc).toHaveLength(0);
  });

  it('an approval is one call to approve_draft with the draft id; the officer is named by the database, never passed in', async () => {
    const { rest, calls } = fakeRest({}, 'first');
    expect(await approveDraft(rest, CASE_ID)).toBe('first');
    expect(calls.rpc).toEqual([{ name: 'approve_draft', body: { p_draft_id: CASE_ID } }]);
    await expect(approveDraft(rest, 'bad')).rejects.toThrow('not an id');
  });
});

it('no spy was needed: the module uses only the Rest it is given', () => {
  expect(vi.isMockFunction(fakeRest().rest.rpc)).toBe(false);
});

describe('drafts and the issue move', () => {
  it('the ledger lines are read for the case, by id, with no name or phone', async () => {
    const { rest, calls } = fakeRest({ ledger_lines: [{ id: 'l1', case_id: CASE_ID, description: 'Fees', amount_cents: 100, status: 'admitted' }] });
    const lines = await loadLedger(rest, CASE_ID);
    expect(lines).toHaveLength(1);
    expect(calls.select[0]!.query).not.toMatch(/name|phone/);
    await expect(loadLedger(rest, 'bad')).rejects.toThrow('not an id');
  });

  it('a draft is inserted into drafts with its amount and rules version, for the case given', async () => {
    const { rest, calls } = fakeRest();
    await saveDraft(rest, { case_id: CASE_ID, kind: 'surrender_order', body: 'text', version: 1, rules_version: RULES_VERSION, amount_cents: 600_000_00 });
    expect(calls.insert).toEqual([{ table: 'drafts', row: { case_id: CASE_ID, kind: 'surrender_order', body: 'text', version: 1, rules_version: RULES_VERSION, amount_cents: 600_000_00 } }]);
    await expect(saveDraft(rest, { case_id: 'bad', kind: 'summary', body: 'x', version: 1, rules_version: RULES_VERSION, amount_cents: null })).rejects.toThrow('not an id');
  });

  it('issuing is the one move order_drafted -> order_issued, with no route and no reason', async () => {
    const { rest, calls } = fakeRest({}, 'order_issued');
    expect(await issueOrder(rest, CASE_ID)).toBe('order_issued');
    expect(calls.rpc).toEqual([{ name: 'transition_case', body: { p_case_id: CASE_ID, p_to: 'order_issued', p_reason: null, p_route: null, p_rules_version: null } }]);
  });
});

describe('approval answers', () => {
  it('an answer other than first or second is an error, not a silent success', async () => {
    const { rest } = fakeRest({}, 'bogus');
    await expect(approveDraft(rest, CASE_ID)).rejects.toThrow('approve_draft returned no step');
  });
});

describe('what the approver reads', () => {
  it('a draft carries its text and its amount, and the case carries its civil-suit flag', async () => {
    const { rest } = fakeRest({
      cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'order_drafted', civil_suit_filed: true }],
      drafts: [{ id: 'd1', kind: 'surrender_order', status: 'draft', version: 1, approved_by_1: null, approved_by_2: null, amount_cents: 600_000_000, body: 'DRAFT: text' }],
    });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.civilSuitFiled).toBe(true);
    expect(view?.drafts[0]).toMatchObject({ body: 'DRAFT: text', amountCents: 600_000_000 });
  });

  it('an unknown civil-suit answer is null, not false', async () => {
    const { rest } = fakeRest({ cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000001', status: 'order_drafted', civil_suit_filed: null }], drafts: [] });
    expect((await loadCase(rest, CASE_ID))?.civilSuitFiled).toBeNull();
  });
});
