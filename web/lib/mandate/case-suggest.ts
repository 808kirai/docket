// The officer's request for a suggestion on one case. It reads the case and its record with the officer's own
// access (row-level security applies), runs the mandate assistant (redact.ts, then llm.ts, through suggestMandate),
// and stores the answer with the server's write (ai_suggestions is insert-only for the server). It never changes
// the case status: the officer decides, through the route form. A suggestion is only ever a suggestion.
import type { Rest } from '../advocate-link/rest';
import { partiesOf } from '../intake/turn';
import type { HelpForm } from '../intake/schema';
import type { RespondentInput, RespondentType } from '../rules/types';
import type { Chunk } from './corpus';
import { storeSuggestion } from './record';
import { suggestMandate, type MandateResult, type SuggestOptions } from './suggest';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UNKNOWN = 'unknown';
const RESPONDENT_TYPES: readonly RespondentType[] = ['advocate', 'firm', 'firm_employee', 'judge', 'magistrate', 'court_staff', 'state_counsel'];

// The record's free-text answers that describe the complaint. Read, never followed as instructions.
const COMPLAINT_FIELDS = ['s22_complaint', 's15a_legal_work', 's15b_work_status', 's11d_last_contact_detail', 's11g_fee_understanding'] as const;

/** The complaint in the officer's words of the form: the person's own answers, joined, unknown skipped. */
export function complaintText(form: HelpForm): string {
  return COMPLAINT_FIELDS
    .map((id) => form[id])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '' && value !== UNKNOWN)
    .join('\n');
}

export interface CaseSuggestInput {
  caseId: string;
  /** The officer's own connection: reads the case and the record. */
  officer: Rest;
  /** The server's connection (service key): writes the suggestion. */
  service: Rest;
  corpus: readonly Chunk[];
  options?: SuggestOptions;
  /** For the server's log: the step now running, so a thrown error can be placed. */
  onStage?: (stage: 'read' | 'model' | 'store') => void;
  /** For the server's log: why nothing is suggested (the result is null). A code, never a value. */
  onSkip?: (reason: SkipReason) => void;
}

export type SkipReason = 'bad_case_id' | 'case_not_readable' | 'no_respondent_type' | 'no_complaint_text';

/** True when the case's help form holds complaint text: what a suggestion is made from. Reads only. */
export async function hasComplaintText(rest: Rest, caseId: string): Promise<boolean> {
  if (!UUID.test(caseId)) return false;
  const [helpForm] = await rest.select('help_forms', `select=form&case_id=eq.${caseId}&limit=1`);
  return complaintText((helpForm?.form ?? {}) as HelpForm) !== '';
}

/** Null when the case cannot be read or has no complaint text. Otherwise the result, which is stored. */
export async function suggestForCase(input: CaseSuggestInput): Promise<MandateResult | null> {
  const skip = (reason: SkipReason): null => {
    input.onSkip?.(reason);
    return null;
  };
  if (!UUID.test(input.caseId)) return skip('bad_case_id');
  input.onStage?.('read');
  const [caseRow] = await input.officer.select('cases', `select=respondent_type&id=eq.${input.caseId}&limit=1`);
  if (!caseRow) return skip('case_not_readable');
  // A case with no known type (an older case may have none) is not guessed at: no suggestion.
  const type = caseRow.respondent_type;
  if (typeof type !== 'string' || !RESPONDENT_TYPES.includes(type as RespondentType)) return skip('no_respondent_type');
  const [helpForm] = await input.officer.select('help_forms', `select=form&case_id=eq.${input.caseId}&limit=1`);
  const form = (helpForm?.form ?? {}) as HelpForm;
  const complaint = complaintText(form);
  if (complaint === '') return skip('no_complaint_text');
  input.onStage?.('model');

  const respondent: RespondentInput = {
    type: type as RespondentType,
    // Not verified at this point: the officer's own check comes later (R15).
    onRoll: null,
    linkedToFirm: false,
    practisingCertificateCurrent: null,
  };
  const result = await suggestMandate(
    {
      scope: `case:${input.caseId}`,
      complaint,
      corpus: input.corpus,
      respondent,
      // Nothing in the record says whether forgery or fraud is alleged, so R20 is not raised from this path;
      // the officer sees R20 only when the rules output carries it.
      allegesForgeryOrFraud: false,
      parties: partiesOf(form),
    },
    input.options,
  );
  input.onStage?.('store');
  await storeSuggestion(input.service, input.caseId, result);
  return result;
}
