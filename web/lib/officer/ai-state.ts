// What the suggestion panel says after the officer asks for one. The request goes back to the page with ai=1 (stored),
// ai=corpus (no legal text to work from), ai=rule (the rules already answer: nothing is stored, see the screening panel),
// ai=both (the rules show more than one option: the officer chooses) or ai=0 (nothing stored). For ai=0 the page looks at the case: with no complaint
// text, that is the reason and the panel says so. Any other reason keeps the general line.
import type { Rest } from '../advocate-link/rest';
import { hasComplaintText } from '../mandate/case-suggest';

export type AiState = 'asked' | 'failed' | 'no_text' | 'corpus' | 'rule' | 'both';

export async function aiStateOf(rest: Rest, caseId: string, ai: string | undefined): Promise<AiState | null> {
  if (ai === '1') return 'asked';
  if (ai === 'corpus') return 'corpus';
  if (ai === 'rule') return 'rule';
  if (ai === 'both') return 'both';
  if (ai !== '0') return null;
  try {
    return (await hasComplaintText(rest, caseId)) ? 'failed' : 'no_text';
  } catch {
    // The case could not be read just now: the general line, as before.
    return 'failed';
  }
}
