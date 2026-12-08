'use server';
// The officer's writes on a case page: a route decision, a review of a suggestion, and an approval of a draft.
// Each one checks the officer first, then the plan, then calls the database as the officer. A refusal goes
// back to the page with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { base } from '../../../../lib/officer/paths';
import { approveDraft, loadCase, saveReview, transitionCase } from '../../../../lib/officer/data';
import { planApproval } from '../../../../lib/officer/approval';
import { applyRouteDecision } from '../../../../lib/officer/route';
import { prepareReview, type ReviewAction } from '../../../../lib/officer/review';
import { officerRest, OFFICER_ROLES } from '../../../../lib/officer/server';
import { requireStaff } from '../../../../lib/staff/require';
import { createRest } from '../../../../lib/advocate-link/rest';
import { readCorpusFiles } from '../../../../lib/mandate/corpus-files';
import { suggestForCase } from '../../../../lib/mandate/case-suggest';
import type { CaseStatus } from '../../../../lib/rules/types';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function langOf(formData: FormData): 'en' | 'sw' {
  return field(formData, 'lang') === 'sw' ? 'sw' : 'en';
}

export async function decideRoute(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  let recorded = false;
  try {
    const rest = await officerRest();
    // The status the database holds, never the one the form says (the form's "from" is not used).
    const view = await loadCase(rest, caseId);
    if (view) {
      const outcome = await applyRouteDecision(
        { caseId, route: field(formData, 'route'), from: view.status as CaseStatus, reason: field(formData, 'reason'), officerId: staff.userId },
        { transition: (move) => transitionCase(rest, move) },
      );
      recorded = outcome.ok;
    }
  } catch {
    recorded = false;
  }
  redirect(recorded ? `${path}?done=1` : `${path}?error=1`);
}

export async function decideReview(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  const action = field(formData, 'action') === 'override' ? 'override' : 'accept';
  let recorded = false;
  try {
    const rest = await officerRest();
    const view = await loadCase(rest, caseId);
    const suggestion = view?.suggestions.find((s) => s.id === field(formData, 'suggestionId'));
    if (suggestion) {
      const output = suggestion.output as { route?: unknown } | null;
      const route = typeof output?.route === 'string' ? output.route : null;
      const plan = prepareReview({ suggestion: { id: suggestion.id, route }, action: action as ReviewAction, officerId: staff.userId, reason: field(formData, 'reason') });
      if (plan.ok) {
        await saveReview(rest, plan.row);
        recorded = true;
      }
    }
  } catch {
    recorded = false;
  }
  redirect(recorded ? `${path}?done=1` : `${path}?error=1`);
}

/** Approval of a draft (four eyes). The plan refuses a second approval by the same officer before the database is asked. */
export async function decideApproval(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  let approved = false;
  try {
    const rest = await officerRest();
    const view = await loadCase(rest, caseId);
    const draftId = field(formData, 'draftId');
    const draft = view?.drafts.find((d) => d.id === draftId);
    if (draft) {
      const plan = planApproval({ id: draft.id, status: draft.status, approvedBy1: draft.approvedBy1, approvedBy2: draft.approvedBy2 }, staff.userId);
      if (plan.ok) {
        await approveDraft(rest, draft.id);
        approved = true;
      }
    }
  } catch {
    approved = false;
  }
  redirect(approved ? `${path}?done=1` : `${path}?error=approval`);
}

/** The officer asks for a suggestion on this case. It is stored as a suggestion only: the status does not move,
 *  and the officer decides through the route form. The corpus is read from MANDATE_CORPUS_DIR (default: the
 *  repository's eval/corpus, read from the web folder's parent). */
export async function requestSuggestion(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  // The corpus is read from MANDATE_CORPUS_DIR: a folder that holds the deployed corpus. Unset or unreadable is
  // reported as its own state (ai=corpus), so the officer knows it is the set-up, not the model.
  const dir = process.env.MANDATE_CORPUS_DIR ?? '';
  let corpus: ReturnType<typeof readCorpusFiles> | null = null;
  if (dir !== '') {
    try { corpus = readCorpusFiles(dir, { production: true }); } catch { corpus = null; }
  }
  if (corpus === null) redirect(`${path}?ai=corpus`);
  let asked = false;
  try {
    const officer = await officerRest();
    // The service key is used for the one write (the suggestion); the officer's own session reads the case.
    const service = createRest({ url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '' });
    const result = await suggestForCase({ caseId, officer, service, corpus });
    asked = result !== null && result.status !== 'needs_human';
  } catch {
    asked = false;
  }
  redirect(asked ? `${path}?ai=1` : `${path}?ai=0`);
}
