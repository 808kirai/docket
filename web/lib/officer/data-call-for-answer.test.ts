// R03: a call for an answer with its working days goes to call_for_answer (migration 0026), which moves the case
// through transition_case and makes the answer deadline in one transaction. Without working days, nothing changes.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { RULES_VERSION } from '../rules/constants';
import { transitionCase } from './data';

const CASE_ID = '11111111-2222-3333-4444-555555555555';
const REASON = 'A written reason, long enough.';

function fakeRest(rpcResult: unknown = 'awaiting_advocate') {
  const rpc: { name: string; body: unknown }[] = [];
  const rest: Rest = {
    async select() { return []; },
    async insert() {},
    async rpc(name, body) { rpc.push({ name, body }); return rpcResult; },
  };
  return { rest, rpc };
}

describe('the call for an answer', () => {
  it('with working days, calls call_for_answer with the case, reason, rules version and working days', async () => {
    const { rest, rpc } = fakeRest();
    const status = await transitionCase(rest, { caseId: CASE_ID, to: 'awaiting_advocate', reason: REASON, route: '53_4_cd', rulesVersion: RULES_VERSION, workingDays: 10 });
    expect(status).toBe('awaiting_advocate');
    expect(rpc).toEqual([{ name: 'call_for_answer', body: { p_case_id: CASE_ID, p_reason: REASON, p_rules_version: RULES_VERSION, p_working_days: 10 } }]);
  });

  it('without working days, it is the same transition_case call as before', async () => {
    const { rest, rpc } = fakeRest();
    await transitionCase(rest, { caseId: CASE_ID, to: 'awaiting_advocate', reason: REASON, route: '53_4_cd', rulesVersion: RULES_VERSION });
    expect(rpc.map((c) => c.name)).toEqual(['transition_case']);
  });

  it('another route never calls call_for_answer, even if a move carried working days', async () => {
    const { rest, rpc } = fakeRest('rejected_no_substance');
    await transitionCase(rest, { caseId: CASE_ID, to: 'rejected_no_substance', reason: REASON, route: '53_4_a', rulesVersion: RULES_VERSION, workingDays: 10 });
    expect(rpc.map((c) => c.name)).toEqual(['transition_case']);
  });

  it('refuses a bad case id before any call, and a missing status from the database', async () => {
    const bad = fakeRest();
    await expect(transitionCase(bad.rest, { caseId: 'nope', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION, workingDays: 10 })).rejects.toThrow('not an id');
    expect(bad.rpc).toHaveLength(0);
    const empty = fakeRest(null);
    await expect(transitionCase(empty.rest, { caseId: CASE_ID, to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION, workingDays: 10 })).rejects.toThrow('no status');
  });
});
