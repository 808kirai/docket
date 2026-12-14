// R03: the route form's working days, and the call for an answer's refusals, in English and Kiswahili. The guard, the
// REST client and the officer data are faked, as in actions.test.ts. The default (10) and the limit (60) are app
// values, not law.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseRefusal } from '../../../../../lib/advocate-link/rest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => ({ status: 'ok', userId: 'officer-1', role: 'officer' })),
}));

vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => ({})),
}));

const data = vi.hoisted(() => ({
  loadCase: vi.fn(),
  transitionCase: vi.fn(),
  saveReview: vi.fn(),
  approveDraft: vi.fn(),
  loadLedger: vi.fn(),
  saveDraft: vi.fn(),
  issueOrder: vi.fn(),
}));
const plan = vi.hoisted(() => ({ planDraft: vi.fn() }));
vi.mock('../../../../../lib/drafts/plan', () => plan);
vi.mock('../../../../../lib/officer/data', () => data);

import { decideDraft, decideRoute } from './actions';

const CASE_ID = '11111111-2222-3333-4444-555555555555';
const REASON = 'A written reason, long enough to read.';
const LANGS = [['en', ''], ['sw', '/sw']] as const;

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

const caseAt = (status: string, deadlines: unknown[] = []) => ({ status, suggestions: [], drafts: [], deadlines, audit: [] });

beforeEach(() => {
  vi.clearAllMocks();
  data.loadCase.mockResolvedValue(caseAt('preliminary_enquiry'));
  data.transitionCase.mockResolvedValue('awaiting_advocate');
});

describe('decideRoute: the working days on a call for an answer', () => {
  for (const [lang, prefix] of LANGS) {
    it(`${lang}: the officer's working days go to the move, and a success goes back with done=1`, async () => {
      const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: ' 15 ', lang })));
      expect(to).toBe(`${prefix}/staff/cases/${CASE_ID}?done=1`);
      expect(data.transitionCase).toHaveBeenCalledWith({}, expect.objectContaining({ route: '53_4_cd', to: 'awaiting_advocate', workingDays: 15 }));
    });

    it(`${lang}: a form without the field uses the default period of 10 working days`, async () => {
      await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, lang })));
      expect(data.transitionCase).toHaveBeenCalledWith({}, expect.objectContaining({ workingDays: 10 }));
    });

    it(`${lang}: a bad value goes back with error=working_days and the database is never asked to move the case`, async () => {
      for (const bad of ['', '0', '61', '10.5', 'ten', '-1']) {
        const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: bad, lang })));
        expect(to, bad).toBe(`${prefix}/staff/cases/${CASE_ID}?error=working_days`);
      }
      expect(data.transitionCase).not.toHaveBeenCalled();
    });

    it(`${lang}: an answer period already open goes back with error=answer_open`, async () => {
      data.transitionCase.mockRejectedValue(new DatabaseRefusal('answer_deadline_open'));
      const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: '10', lang })));
      expect(to).toBe(`${prefix}/staff/cases/${CASE_ID}?error=answer_open`);
    });

    it(`${lang}: the database's own working-days refusal goes back with error=working_days`, async () => {
      data.transitionCase.mockRejectedValue(new DatabaseRefusal('working_days_invalid'));
      const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: '10', lang })));
      expect(to).toBe(`${prefix}/staff/cases/${CASE_ID}?error=working_days`);
    });

    it(`${lang}: any other failure is still the generic error=1`, async () => {
      data.transitionCase.mockRejectedValue(new DatabaseRefusal('some_other_refusal'));
      expect(await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: '10', lang }))))
        .toBe(`${prefix}/staff/cases/${CASE_ID}?error=1`);
      data.transitionCase.mockRejectedValue(new Error('network'));
      expect(await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, workingDays: '10', lang }))))
        .toBe(`${prefix}/staff/cases/${CASE_ID}?error=1`);
    });

    it(`${lang}: another route ignores the field, even a bad value, and the move carries no working days`, async () => {
      data.transitionCase.mockResolvedValue('rejected_no_substance');
      const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_a', reason: REASON, workingDays: 'ten', lang })));
      expect(to).toBe(`${prefix}/staff/cases/${CASE_ID}?done=1`);
      const move = data.transitionCase.mock.calls[0]![1] as Record<string, unknown>;
      expect('workingDays' in move).toBe(false);
    });
  }
});

describe('decideDraft: the call-for-answer letter uses the open answer deadline', () => {
  for (const [lang] of LANGS) {
    it(`${lang}: an open answer deadline is preferred over an older one that was met`, async () => {
      data.loadCase.mockResolvedValue({ reference: 'ACC/2026/000001', status: 'awaiting_advocate', civilSuitFiled: null, suggestions: [], drafts: [], audit: [],
        deadlines: [
          { kind: 'advocate_response', dueAt: '2026-11-20T21:00:00Z', status: 'met' },
          { kind: 'advocate_response', dueAt: '2026-12-28T21:00:00Z', status: 'open' },
        ] });
      data.loadLedger.mockResolvedValue([]);
      plan.planDraft.mockReturnValue({ ok: true, kind: 'call_for_answer', body: 'text', amountCents: null });
      await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: 'call_for_answer', lang })));
      // 21:00 UTC on 28 December is 00:00 on 29 December in Nairobi.
      expect(plan.planDraft).toHaveBeenCalledWith(expect.objectContaining({ deadline: '2026-12-29' }));
    });

    it(`${lang}: with no open one, the first answer deadline is used, as before`, async () => {
      data.loadCase.mockResolvedValue({ reference: 'ACC/2026/000001', status: 'overdue', civilSuitFiled: null, suggestions: [], drafts: [], audit: [],
        deadlines: [{ kind: 'advocate_response', dueAt: '2026-11-20T21:00:00Z', status: 'overdue' }] });
      data.loadLedger.mockResolvedValue([]);
      plan.planDraft.mockReturnValue({ ok: true, kind: 'call_for_answer', body: 'text', amountCents: null });
      await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: 'call_for_answer', lang })));
      expect(plan.planDraft).toHaveBeenCalledWith(expect.objectContaining({ deadline: '2026-11-21' }));
    });
  }
});
