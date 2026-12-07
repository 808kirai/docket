// What the complaint still needs, for the officer. The checklist rules (checklist.ts, items.ts) run on the
// complaint's answers and the types of its documents. Only the missing items come back: no answer, no
// name and no storage path leaves this file.
import { checklistFor, checklistStatus, type Answers, type UploadedDocument } from '../checklist/checklist';
import type { ChecklistItem } from '../checklist/items';
import type { Rest } from '../advocate-link/rest';

export interface EvidenceView {
  /** The checklist items the complaint needs and that no upload yet satisfies, in checklist order. */
  missing: ChecklistItem[];
  /** How many items the complaint needs in all. */
  required: number;
}

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function loadEvidence(rest: Rest, caseId: string): Promise<EvidenceView> {
  if (!CASE_ID.test(caseId)) throw new Error('not an id');
  const forms = await rest.select('help_forms', `select=form&case_id=eq.${caseId}&limit=1`);
  const answers = (forms[0]?.form ?? {}) as Answers;
  // Only the type column is read. The storage path and the file are never needed for the checklist.
  const rows = await rest.select('documents', `select=type&case_id=eq.${caseId}`);
  const documents: UploadedDocument[] = rows.map((row) => ({ type: typeof row.type === 'string' ? (row.type as UploadedDocument['type']) : null }));

  const required = checklistFor(answers);
  const missing = checklistStatus(required, documents)
    .filter((s) => s.status === 'missing')
    .map((s) => s.item);
  return { missing, required: required.length };
}
