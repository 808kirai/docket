// The officer confirms an advocate's verification on the case page. The lookup runs on the mock register here;
// the officer picks one candidate (or none) and confirmVerification (lib/verification) decides what is recorded.
// The database then writes the advocate's three columns through confirm_advocate_verification (0017), and the
// record goes into verification_records under the officer's own session. The officer confirms; nothing here
// calls an advocate verified or authentic, and no case status moves.
import { LinkError } from '../advocate-link/errors';
import type { Rest } from '../advocate-link/rest';
import { createMockAdapter } from '../verification/adapters';
import { confirmVerification, type Choice, type Confirmation } from '../verification/confirm';
import type { AdvocateMatch, PractisingStatus, RegisterLookup } from '../verification/types';
import type { RespondentType } from '../rules/types';

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface VerificationTarget {
  caseId: string;
  advocate: {
    id: string;
    fullName: string;
    admissionNo: string | null;
    onRoll: boolean | null;
    practisingStatus: PractisingStatus;
    verificationSource: string | null;
    verifiedAt: string | null;
  } | null;
  respondent: { type: RespondentType | null; linkedToFirm: boolean };
}

export async function loadVerificationTarget(rest: Rest, caseId: string): Promise<VerificationTarget> {
  if (!CASE_ID.test(caseId)) throw new Error('not an id');
  const [row] = await rest.select('cases', `select=advocate_id,respondent_type,respondent_linked_to_firm&id=eq.${caseId}&limit=1`);
  if (!row) throw new Error('case not found');
  const advocateId = typeof row.advocate_id === 'string' ? row.advocate_id : null;
  let advocate: VerificationTarget['advocate'] = null;
  if (advocateId) {
    const [a] = await rest.select('advocates', `select=id,full_name,admission_no,on_roll,practising_status,verification_source,verified_at&id=eq.${advocateId}&limit=1`);
    if (a) {
      advocate = {
        id: String(a.id),
        fullName: String(a.full_name),
        admissionNo: typeof a.admission_no === 'string' ? a.admission_no : null,
        onRoll: typeof a.on_roll === 'boolean' ? a.on_roll : null,
        practisingStatus: (typeof a.practising_status === 'string' ? a.practising_status : 'unknown') as PractisingStatus,
        verificationSource: typeof a.verification_source === 'string' ? a.verification_source : null,
        verifiedAt: typeof a.verified_at === 'string' ? a.verified_at : null,
      };
    }
  }
  return {
    caseId,
    advocate,
    respondent: {
      type: (typeof row.respondent_type === 'string' ? row.respondent_type : null) as RespondentType | null,
      linkedToFirm: row.respondent_linked_to_firm === true,
    },
  };
}

/** The register lookup for the name and number typed by the officer. Candidates only; nothing is recorded. */
export async function lookupRegister(query: { name: string; admissionNo?: string }): Promise<RegisterLookup> {
  return createMockAdapter().lookup(query);
}

/** The officer's answer from the form: "match:<admission number>", "none_of_these" or "not_on_roll". */
export function parseChoice(text: string): Choice | undefined {
  if (text === 'none_of_these') return { kind: 'none_of_these' };
  if (text === 'not_on_roll') return { kind: 'not_on_roll' };
  if (text.startsWith('match:')) {
    const admissionNo = text.slice('match:'.length).trim();
    if (admissionNo.length > 0) return { kind: 'match', admissionNo };
  }
  return undefined;
}

/** Everything confirm_advocate_verification (0017) needs: one call writes the advocate result and the record together. */
export interface VerificationPlan {
  caseId: string;
  /** The matched advocate, or null when none of these was chosen (the record is still written). */
  advocateId: string | null;
  onRoll: boolean | null;
  practisingStatus: PractisingStatus;
  verificationSource: string;
  query: { name: string; admissionNo?: string };
  adapter: string;
  result: unknown;
  rawSnapshot: unknown;
}

export type VerificationPlanResult = { ok: true; plan: VerificationPlan } | { ok: false; errors: string[] };

/**
 * Re-runs the lookup on the server (never trusts the candidates sent back by the form), then asks
 * confirmVerification what to record. A refusal comes back as a code; the database is not asked.
 */
export async function planVerification(input: {
  target: VerificationTarget;
  choice: Choice | undefined;
  officerId: string | null;
}): Promise<VerificationPlanResult> {
  const { target, choice, officerId } = input;
  if (!target.respondent.type) return { ok: false, errors: ['respondent_unknown'] };
  if (!target.advocate) return { ok: false, errors: ['no_advocate'] };
  const lookup = await lookupRegister({ name: target.advocate.fullName, admissionNo: target.advocate.admissionNo ?? undefined });
  let confirmation: Confirmation;
  try {
    confirmation = confirmVerification({
      lookup,
      choice,
      officer: { type: 'officer', id: officerId },
      respondent: { type: target.respondent.type, linkedToFirm: target.respondent.linkedToFirm },
    });
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : 'verification_refused'] };
  }
  const adv = confirmation.advocate;
  return {
    ok: true,
    plan: {
      caseId: target.caseId,
      advocateId: adv ? target.advocate.id : null,
      onRoll: adv ? adv.onRoll : null,
      practisingStatus: adv ? (adv.practisingStatus as PractisingStatus) : target.advocate.practisingStatus,
      verificationSource: adv ? adv.verificationSource : 'mock',
      query: confirmation.record.query,
      adapter: confirmation.record.adapter,
      result: confirmation.record.result,
      rawSnapshot: confirmation.record.rawSnapshot,
    },
  };
}

export type { AdvocateMatch };

/**
 * The verification panel's target for a case page, or null when it cannot be read. A failure is logged by its code and
 * table only (never the case id or any advocate detail), so the page can say the panel is missing and the log says why.
 */
export async function verificationTargetOrNull(rest: Rest, caseId: string): Promise<VerificationTarget | null> {
  try {
    return await loadVerificationTarget(rest, caseId);
  } catch (error) {
    const code = error instanceof LinkError ? error.code : error instanceof Error ? error.name : 'unknown';
    console.error(`case page: the verification panel could not be read (${code})`);
    return null;
  }
}
