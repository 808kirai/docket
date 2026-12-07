'use server';
// The officer's writes on a case page: a route decision, a review of a suggestion, and an approval of a draft.
// Each one checks the officer first, then the plan, then calls the database as the officer. A refusal goes
// back to the page with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { base } from '../../../../lib/officer/paths';
import { approveDraft, issueOrder, loadCase, loadLedger, saveDraft, saveReview, transitionCase } from '../../../../lib/officer/data';
import { planDraft } from '../../../../lib/drafts/plan';
import { DRAFT_KINDS, type DraftKind } from '../../../../lib/drafts/templates';
import { planApproval } from '../../../../lib/officer/approval';
import { applyRouteDecision } from '../../../../lib/officer/route';
import { prepareReview, type ReviewAction } from '../../../../lib/officer/review';
import { officerRest, OFFICER_ROLES } from '../../../../lib/officer/server';
import { requireStaff } from '../../../../lib/staff/require';
import type { CaseStatus } from '../../../../lib/rules/types';
import { RULES_VERSION, STATUTE_TEXT_VERSION } from '../../../../lib/rules/constants';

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
        const shillings = /^\d+$/.test(amountText) ? Number(amountText) : null;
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
