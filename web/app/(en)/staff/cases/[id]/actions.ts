'use server';
// The officer's writes on a case page: a route decision, a review of a suggestion, and an approval of a draft.
// Each one checks the officer first, then the plan, then calls the database as the officer. A refusal goes
// back to the page with a code; the database's own message is never shown.
import { redirect } from 'next/navigation';
import { base } from '../../../../../lib/officer/paths';
import { approveDraft, issueOrder, loadCase, loadLedger, saveDraft, saveReview, transitionCase } from '../../../../../lib/officer/data';
import { planDraft } from '../../../../../lib/drafts/plan';
import { parseKesToCents } from '../../../../../lib/money/kes';
import { formatNairobiDate } from '../../../../../lib/format/nairobi';
import { DRAFT_KINDS, type DraftKind } from '../../../../../lib/drafts/templates';
import { planApproval } from '../../../../../lib/officer/approval';
import { applyRouteDecision } from '../../../../../lib/officer/route';
import { parseWorkingDays } from '../../../../../lib/officer/working-days';
import { DatabaseRefusal } from '../../../../../lib/advocate-link/rest';
import { prepareReview, type ReviewAction } from '../../../../../lib/officer/review';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import { createRest } from '../../../../../lib/advocate-link/rest';
import { readCorpusFiles } from '../../../../../lib/mandate/corpus-files';
import { DEFAULT_CORPUS_DIR } from '../../../../../lib/mandate/corpus-default';
import { suggestForCase } from '../../../../../lib/mandate/case-suggest';
import { failureCause } from '../../../../../lib/failure-cause';
import { canChooseRoute, caseStatusOf } from '../../../../../lib/officer/suggestions';
import type { CaseStatus } from '../../../../../lib/rules/types';
import { DEFAULT_ADVOCATE_RESPONSE_DAYS, RULES_VERSION, STATUTE_TEXT_VERSION } from '../../../../../lib/rules/constants';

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
  // R03: the working days the advocate has to answer, used only on a call for an answer (53_4_cd). A form without the
  // field gets the default period (an app default, not law); a field that is not a whole number from 1 to the app
  // setting's limit is refused (null).
  const daysField = formData.get('workingDays');
  const workingDays = typeof daysField === 'string' ? parseWorkingDays(daysField) : DEFAULT_ADVOCATE_RESPONSE_DAYS.days;
  let outcome: 'recorded' | 'refused' | 'working_days' | 'answer_open' = 'refused';
  try {
    const rest = await officerRest();
    // The status the database holds, never the one the form says (the form's "from" is not used).
    const view = await loadCase(rest, caseId);
    if (view) {
      const result = await applyRouteDecision(
        { caseId, route: field(formData, 'route'), from: view.status as CaseStatus, reason: field(formData, 'reason'), officerId: staff.userId, workingDays },
        { transition: (move) => transitionCase(rest, move) },
      );
      outcome = result.ok ? 'recorded' : result.errors.includes('working_days_invalid') ? 'working_days' : 'refused';
    }
  } catch (error) {
    // Only the call for an answer's own codes are told apart; any other failure is the generic line.
    const code = error instanceof DatabaseRefusal ? error.code : '';
    outcome = code === 'answer_deadline_open' ? 'answer_open' : code === 'working_days_invalid' ? 'working_days' : 'refused';
  }
  redirect(outcome === 'recorded' ? `${path}?done=1` : outcome === 'refused' ? `${path}?error=1` : `${path}?error=${outcome}`);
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
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?error=1`);
  const kind = field(formData, 'kind');
  // The shared strict parser (lib/money/kes): "45,000", "45000.50" or "KES 45,000" are read; "45 000" is refused.
  const amountText = field(formData, 'amountKes').trim();
  const requestedCents = amountText === '' ? undefined : parseKesToCents(amountText) ?? undefined;
  if (amountText !== '' && requestedCents === undefined) redirect(`${path}?error=amount`);
  let outcome: 'made' | 'capped' | 'refused' = 'refused';
  try {
    if ((DRAFT_KINDS as readonly string[]).includes(kind)) {
      const rest = await officerRest();
      const view = await loadCase(rest, caseId);
      if (view) {
        const ledger = await loadLedger(rest, caseId);
        // The open answer deadline first (a case can have an older one that was met or is overdue), then any.
        const dueAt = (view.deadlines.find((d) => d.kind === 'advocate_response' && d.status === 'open')
          ?? view.deadlines.find((d) => d.kind === 'advocate_response'))?.dueAt;
        // The letter gives the Nairobi date, not the UTC date.
        const deadline = dueAt ? formatNairobiDate(dueAt) : undefined;
        // Only compensation that is approved or issued counts toward the cap (R05). A pending draft does not.
        const alreadyAwardedCents = view.drafts
          .filter((d) => d.kind === 'compensation_rec' && (d.status === 'approved' || d.status === 'issued'))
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
          // The case's own flag decides (R07). The officer's tick box can add a bar, never remove one.
          civilSuitFiled: view.civilSuitFiled === true || field(formData, 'civilSuit') === 'on',
          requestedCents,
          lossCovers: field(formData, 'lossCovers'),
          alreadyAwardedCents,
          ledger,
          nextStep: lang === 'sw' ? 'Jibu la ilani' : 'Answer the notice',
        });
        if (plan.ok) {
          const version = Math.max(0, ...view.drafts.map((d) => d.version)) + 1;
          await saveDraft(rest, { case_id: caseId, kind: plan.kind, body: plan.body, version, rules_version: RULES_VERSION, amount_cents: plan.amountCents });
          outcome = plan.capped ? 'capped' : 'made';
        }
      }
    }
  } catch {
    outcome = 'refused';
  }
  redirect(outcome === 'made' ? `${path}?draft=1` : outcome === 'capped' ? `${path}?draft=capped` : `${path}?error=1`);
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

/** The officer asks for a suggestion on this case. It is stored as a suggestion only: the status does not move,
 *  and the officer decides through the route form. The corpus is read from MANDATE_CORPUS_DIR (default: the
 *  repository's eval/corpus, read from the web folder's parent). */
export async function requestSuggestion(formData: FormData): Promise<void> {
  const lang = langOf(formData);
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  // Every way this can fail writes one line starting "suggestion action failed:", with codes only: never the prompt,
  // the answer, the case id or a key.
  if (staff.status !== 'ok') {
    console.error(`suggestion action failed: staff ${staff.status}`);
    redirect(`${path}?error=1`);
  }
  // The corpus is read from MANDATE_CORPUS_DIR when it is set, and from the copy in the deployed bundle when it is not
  // set at all (lib/mandate/corpus-default.ts). A value that is set but empty is "not set", as before. A corpus that
  // cannot be read goes back with ai=corpus; the officer sees only the neutral line, and the cause is logged by name.
  const configured = process.env.MANDATE_CORPUS_DIR;
  const dir = configured === undefined ? DEFAULT_CORPUS_DIR : configured;
  let corpus: ReturnType<typeof readCorpusFiles> | null = null;
  let cause = 'not set';
  if (dir !== '') {
    try {
      corpus = readCorpusFiles(dir, { production: true });
    } catch (error) {
      // The errno code (ENOENT, EACCES) says more than the name, which is nearly always Error. Only a code-shaped
      // value is logged: no path, no message.
      const code = (error as { code?: unknown } | null)?.code;
      cause = typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code) ? code : error instanceof Error ? error.name : 'unreadable';
      corpus = null;
    }
  }
  if (corpus === null) {
    console.error(`suggestion action failed: corpus unavailable (${cause})`);
    redirect(`${path}?ai=corpus`);
  }
  let asked = false;
  // A rule outcome is never stored (lib/mandate/record.ts), so "stored below" would be wrong: the page says the rules
  // have already answered (ai=rule), or that the officer chooses between the options shown (ai=both).
  let answeredBy: 'rule' | 'both' | null = null;
  let stage = 'setup';
  let skipped = 'unknown';
  try {
    const officer = await officerRest();
    // The page does not offer a suggestion when no route can be chosen from the case's status (R02), and this refuses the
    // same request made some other way. A status that cannot be read holds nothing back: the route form checks it again.
    const status = await caseStatusOf(officer, caseId);
    if (status !== null && !canChooseRoute(status)) {
      console.error(`suggestion action failed: not offered at status ${status}`);
    } else {
      // The service key is used for the one write (the suggestion); the officer's own session reads the case.
      const service = createRest({ url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '' });
      const result = await suggestForCase({
        caseId,
        officer,
        service,
        corpus,
        onStage: (next) => { stage = next; },
        onSkip: (reason) => { skipped = reason; },
      });
      asked = result !== null && result.status !== 'needs_human';
      if (result !== null && (result.status === 'both_options' || (result.status === 'rule' && result.bothOptions))) answeredBy = 'both';
      else if (result !== null && result.status === 'rule') answeredBy = 'rule';
      if (result === null) console.error(`suggestion action failed: nothing to suggest (${skipped})`);
      else if (result.status === 'needs_human') {
        console.error(`suggestion action failed: needs_human ${result.why}${result.detail ? ` (${result.detail})` : ''}`);
      }
    }
  } catch (error) {
    console.error(`suggestion action failed: at ${stage}: ${failureCause(error)}`);
    asked = false;
  }
  redirect(answeredBy !== null ? `${path}?ai=${answeredBy}` : asked ? `${path}?ai=1` : `${path}?ai=0`);
}
