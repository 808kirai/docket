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
}

/** Null when the case cannot be read or has no complaint text. Otherwise the result, which is stored. */
export async function suggestForCase(input: CaseSuggestInput): Promise<MandateResult | null> {
  if (!UUID.test(input.caseId)) return null;
  const [caseRow] = await input.officer.select('cases', `select=respondent_type&id=eq.${input.caseId}&limit=1`);
  if (!caseRow) return null;
  // A case with no known type (an older case may have none) is not guessed at: no suggestion.
  const type = caseRow.respondent_type;
  if (typeof type !== 'string' || !RESPONDENT_TYPES.includes(type as RespondentType)) return null;
  const [helpForm] = await input.officer.select('help_forms', `select=form&case_id=eq.${input.caseId}&limit=1`);
  const form = (helpForm?.form ?? {}) as HelpForm;
  const complaint = complaintText(form);
  if (complaint === '') return null;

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
  await storeSuggestion(input.service, input.caseId, result);
  return result;
}
