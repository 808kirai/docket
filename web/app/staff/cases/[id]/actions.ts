'use server';
// The officer's two writes on a case page: a route decision and a review of a suggestion. Each one checks
// the officer first, then the plan, then calls the database as the officer. A refusal returns to the page
// with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { approveDraft, loadCase, saveReview, transitionCase } from '@/lib/officer/data';
import { applyRouteDecision } from '@/lib/officer/route';
import { prepareReview, type ReviewAction } from '@/lib/officer/review';
import { officerRest, OFFICER_ROLES } from '@/lib/officer/server';
import { base } from '@/components/officer-pages';
import { requireStaff } from '@/lib/staff/require';
import type { CaseStatus } from '@/lib/rules/types';

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export async function decideRoute(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  let recorded = false;
  try {
    const rest = await officerRest();
    const view = await loadCase(rest, caseId); // the status the database holds, not the one the form says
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
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  const action = field(formData, 'action') === 'override' ? 'override' : 'accept';
  let recorded = false;
  try {
    const rest = await officerRest();
    const view = await loadCase(rest, caseId);
    const suggestionId = field(formData, 'suggestionId');
    const suggestion = view?.suggestions.find((s) => s.id === suggestionId);
    if (suggestion) {
      const route = typeof (suggestion.output as { route?: unknown })?.route === 'string' ? (suggestion.output as { route: string }).route : null;
      const plan = prepareReview({
        suggestion: { id: suggestion.id, route },
        action: action as ReviewAction,
        officerId: staff.userId,
        reason: field(formData, 'reason'),
      });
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

export async function decideApproval(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  let recorded = false;
  try {
    await approveDraft(await officerRest(), field(formData, 'draftId'));
    recorded = true;
  } catch {
    recorded = false;
  }
  redirect(recorded ? `${path}?done=1` : `${path}?error=1`);
}
