'use server';
// The officer's two writes on a case page: a route decision and a review of a suggestion. Each one checks
// the officer first, then the plan, then calls the database as the officer. A refusal returns to the page
// with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { approveDraft, issueOrder, loadCase, loadLedger, saveDraft, saveReview, transitionCase } from '@/lib/officer/data';
import { planDraft } from '@/lib/drafts/plan';
import { DRAFT_KINDS, type DraftKind } from '@/lib/drafts/templates';
import { RULES_VERSION, STATUTE_TEXT_VERSION } from '@/lib/rules/constants';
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

/** Creates a draft from the ledger and the officer's form. The text and the amount come from lib/drafts. */
export async function decideDraft(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  const kind = field(formData, 'kind');
  let made = false;
  try {
    if ((DRAFT_KINDS as readonly string[]).includes(kind)) {
      const rest = await officerRest();
      const view = await loadCase(rest, caseId);
      if (view) {
        const ledger = await loadLedger(rest, caseId);
        const amountText = field(formData, 'amountKes').trim();
        const shillings = /^d+$/.test(amountText) ? Number(amountText) : null;
        const deadline = view.deadlines.find((d) => d.kind === 'advocate_response')?.dueAt.slice(0, 10);
        const alreadyAwardedCents = view.drafts
          .filter((d) => d.kind === 'compensation_rec' && d.status !== 'draft')
          .reduce((sum, d) => sum + (d.amountCents ?? 0), 0);
        const plan = planDraft({
          kind: kind as DraftKind,
          lang,
          reference: view.reference,
          status: view.status,
          ruleVersion: RULES_VERSION,
          statuteVersion: STATUTE_TEXT_VERSION,
          deadline,
          matterIsSurrender: field(formData, 'matter') === 'on',
          civilSuitFiled: field(formData, 'civilSuit') === 'on',
          requestedCents: shillings === null ? undefined : shillings * 100,
          lossCovers: field(formData, 'lossCovers'),
          alreadyAwardedCents,
          ledger,
          nextStep: lang === 'sw' ? 'Jibu la ilani' : 'Answer the notice',
        });
        if (plan.ok) {
          const version = Math.max(0, ...view.drafts.map((d) => d.version)) + 1;
          await saveDraft(rest, { case_id: caseId, kind: plan.kind, body: plan.body, version, rules_version: RULES_VERSION, amount_cents: plan.amountCents });
          made = true;
        }
      }
    }
  } catch {
    made = false;
  }
  redirect(made ? `${path}?draft=1` : `${path}?error=1`);
}

/** Issues an approved order: the database allows it only when two different officers approved it (0014). */
export async function decideIssue(formData: FormData): Promise<void> {
  const lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  let issued = false;
  try {
    await issueOrder(await officerRest(), caseId);
    issued = true;
  } catch {
    issued = false;
  }
  redirect(issued ? `${path}?issued=1` : `${path}?error=1`);
}
