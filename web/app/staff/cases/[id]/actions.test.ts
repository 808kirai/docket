// The officer's case actions: route, review and approval. The guard, the REST client and the officer data are
// faked. A refusal never reaches the data layer; a success goes back to the case page with done=1.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => guard.result),
}));

vi.mock('../../../../lib/officer/server', () => ({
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
vi.mock("../../../../lib/drafts/plan", () => plan);
vi.mock('../../../../lib/officer/data', () => data);

import { requireStaff } from '../../../../lib/staff/require';
import { decideApproval, decideDraft, decideIssue, decideReview, decideRoute } from './actions';

const CASE_ID = '11111111-2222-3333-4444-555555555555';
const REASON = 'A written reason, long enough to read.';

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

function signedInAs(role: string, userId = 'officer-1') {
  guard.result = role === 'forbidden' ? { status: 'forbidden', userId, role } : { status: 'ok', userId, role };
}

beforeEach(() => {
  vi.clearAllMocks();
  signedInAs('officer');
});

describe('decideRoute', () => {
  it('a role that may not decide refuses with error=1 and the database is never asked', async () => {
    signedInAs('forbidden');
    const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.loadCase).not.toHaveBeenCalled();
    expect(data.transitionCase).not.toHaveBeenCalled();
  });

  it('the status comes from the database, not from the form, and a success goes back with done=1', async () => {
    data.loadCase.mockResolvedValue({ status: 'preliminary_enquiry', suggestions: [], drafts: [], deadlines: [], audit: [] });
    data.transitionCase.mockResolvedValue('awaiting_advocate');
    const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, from: 'closed_recovered', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?done=1`);
    expect(data.transitionCase).toHaveBeenCalledWith({}, expect.objectContaining({ caseId: CASE_ID, to: 'awaiting_advocate', route: '53_4_cd' }));
  });

  it('a route the database status does not allow is refused with error=1 and no move is made', async () => {
    data.loadCase.mockResolvedValue({ status: 'closed_recovered', suggestions: [], drafts: [], deadlines: [], audit: [] });
    const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.transitionCase).not.toHaveBeenCalled();
  });

  it('a Kiswahili page returns to /sw/staff', async () => {
    signedInAs('forbidden');
    const to = await redirectOf(decideRoute(form({ caseId: CASE_ID, route: '53_4_cd', reason: REASON, lang: 'sw' })));
    expect(to).toBe(`/sw/staff/cases/${CASE_ID}?error=1`);
  });
});

describe('decideReview', () => {
  const suggestions = [{ id: 's1', output: { route: '53_4_cd' } }];

  it('a forbidden role gets error=1 and nothing is saved', async () => {
    signedInAs('forbidden');
    const to = await redirectOf(decideReview(form({ caseId: CASE_ID, suggestionId: 's1', action: 'accept', reason: '', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.saveReview).not.toHaveBeenCalled();
  });

  it('an accept is saved with the officer id from the session, and done=1 goes back', async () => {
    data.loadCase.mockResolvedValue({ status: 'awaiting_advocate', suggestions, drafts: [], deadlines: [], audit: [] });
    const to = await redirectOf(decideReview(form({ caseId: CASE_ID, suggestionId: 's1', action: 'accept', reason: '', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?done=1`);
    expect(data.saveReview).toHaveBeenCalledWith({}, expect.objectContaining({ suggestion_id: 's1', officer_id: 'officer-1', action: 'accept' }));
  });

  it('an override with no reason is refused before saving', async () => {
    data.loadCase.mockResolvedValue({ status: 'awaiting_advocate', suggestions, drafts: [], deadlines: [], audit: [] });
    const to = await redirectOf(decideReview(form({ caseId: CASE_ID, suggestionId: 's1', action: 'override', reason: '', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.saveReview).not.toHaveBeenCalled();
  });

  it('a suggestion id that is not on this case is refused', async () => {
    data.loadCase.mockResolvedValue({ status: 'awaiting_advocate', suggestions, drafts: [], deadlines: [], audit: [] });
    const to = await redirectOf(decideReview(form({ caseId: CASE_ID, suggestionId: 'other', action: 'accept', reason: '', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.saveReview).not.toHaveBeenCalled();
  });
});

describe('decideApproval', () => {
  it('a forbidden role gets error=1 and no approval is made', async () => {
    signedInAs('forbidden');
    const to = await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.approveDraft).not.toHaveBeenCalled();
  });

  it('a first approval is recorded and done=1 goes back', async () => {
    data.loadCase.mockResolvedValue({ status: 'order_drafted', suggestions: [], drafts: [{ id: 'd1', status: 'draft', approvedBy1: null, approvedBy2: null }], deadlines: [], audit: [] });
    data.approveDraft.mockResolvedValue('first');
    const to = await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?done=1`);
    expect(data.approveDraft).toHaveBeenCalledWith({}, 'd1');
  });

  it('the same officer cannot approve twice: refused with error=approval and no database call', async () => {
    data.loadCase.mockResolvedValue({ status: 'order_drafted', suggestions: [], drafts: [{ id: 'd1', status: 'draft', approvedBy1: 'officer-1', approvedBy2: null }], deadlines: [], audit: [] });
    const to = await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=approval`);
    expect(data.approveDraft).not.toHaveBeenCalled();
  });

  it('a draft that is no longer a draft is refused with error=approval', async () => {
    data.loadCase.mockResolvedValue({ status: 'order_issued', suggestions: [], drafts: [{ id: 'd1', status: 'issued', approvedBy1: 'a', approvedBy2: 'b' }], deadlines: [], audit: [] });
    const to = await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'en' })));
    expect(to).toBe(`/staff/cases/${CASE_ID}?error=approval`);
    expect(data.approveDraft).not.toHaveBeenCalled();
  });

  it('a database refusal is shown only as the generic approval error', async () => {
    data.loadCase.mockResolvedValue({ status: 'order_drafted', suggestions: [], drafts: [{ id: 'd1', status: 'draft', approvedBy1: null, approvedBy2: null }], deadlines: [], audit: [] });
    data.approveDraft.mockRejectedValue(new Error('amount_required: secret detail'));
    const to = await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'sw' })));
    expect(to).toBe(`/sw/staff/cases/${CASE_ID}?error=approval`);
    expect(to).not.toContain('secret');
  });
});

it('the guard is asked for the officer roles only', async () => {
  await redirectOf(decideApproval(form({ caseId: CASE_ID, draftId: 'd1', lang: 'en' }))).catch(() => undefined);
  expect(requireStaff).toHaveBeenCalledWith('en', `/staff/cases/${CASE_ID}`, ['officer', 'senior_officer']);
});

describe("decideDraft", () => {
  const view = { reference: "ACC/2026/000001", status: "order_drafted", suggestions: [], drafts: [], deadlines: [{ kind: "advocate_response", dueAt: "2026-12-14T21:00:00Z" }], audit: [] };

  it("a forbidden role gets error=1 and no draft is saved", async () => {
    signedInAs("forbidden");
    expect(await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: "compensation_rec", lang: "en" })))).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.saveDraft).not.toHaveBeenCalled();
  });

  it("a whole-shilling amount is passed to the planner as cents", async () => {
    data.loadCase.mockResolvedValue(view);
    data.loadLedger.mockResolvedValue([]);
    plan.planDraft.mockReturnValue({ ok: true, kind: "compensation_rec", body: "text", amountCents: 4_500_000 });
    expect(await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: "compensation_rec", amountKes: "45000", lang: "en" })))).toBe(`/staff/cases/${CASE_ID}?draft=1`);
    expect(plan.planDraft).toHaveBeenCalledWith(expect.objectContaining({ requestedCents: 4_500_000, kind: "compensation_rec" }));
    expect(data.saveDraft).toHaveBeenCalledWith({}, expect.objectContaining({ case_id: CASE_ID, version: 1, amount_cents: 4_500_000 }));
  });

  it("an amount with separators is not read as a number of shillings", async () => {
    data.loadCase.mockResolvedValue(view);
    data.loadLedger.mockResolvedValue([]);
    plan.planDraft.mockReturnValue({ ok: false, errors: ["amount_required"] });
    await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: "compensation_rec", amountKes: "45,000", lang: "en" })));
    expect(plan.planDraft).toHaveBeenCalledWith(expect.objectContaining({ requestedCents: undefined }));
  });

  it("a kind that is not a draft kind is refused before any database call", async () => {
    expect(await redirectOf(decideDraft(form({ caseId: CASE_ID, kind: "drop_table", lang: "en" })))).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.saveDraft).not.toHaveBeenCalled();
  });
});

describe("decideIssue", () => {
  it("a forbidden role gets error=1 and nothing is issued", async () => {
    signedInAs("forbidden");
    expect(await redirectOf(decideIssue(form({ caseId: CASE_ID, lang: "en" })))).toBe(`/staff/cases/${CASE_ID}?error=1`);
    expect(data.issueOrder).not.toHaveBeenCalled();
  });

  it("an issued order goes back with issued=1", async () => {
    data.issueOrder.mockResolvedValue("order_issued");
    expect(await redirectOf(decideIssue(form({ caseId: CASE_ID, lang: "sw" })))).toBe(`/sw/staff/cases/${CASE_ID}?issued=1`);
    expect(data.issueOrder).toHaveBeenCalledWith({}, CASE_ID);
  });

  it("a refused issue goes back with error=1", async () => {
    data.issueOrder.mockRejectedValue(new Error("needs two approvers"));
    expect(await redirectOf(decideIssue(form({ caseId: CASE_ID, lang: "en" })))).toBe(`/staff/cases/${CASE_ID}?error=1`);
  });
});
