// The money trail of one case, as the officer's screen shows it: the claim lines and the money movements, put together
// by ledgerSummary (lib/ledger/summary.ts), which takes every figure from lib/rules. This file only reads the two
// tables, as the officer (their read policies apply), and passes the rows on.
import type { Rest } from '../advocate-link/rest';
import { ledgerSummary } from '../ledger/summary';
import type { LedgerSummary, LineRow, MovementRow } from '../ledger/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The ledger of the case, or null if it cannot be read or does not add up (the page then shows no trail). */
export async function loadMoneyTrail(rest: Rest, caseId: string): Promise<LedgerSummary | null> {
  if (!UUID.test(caseId)) return null;
  const lines = await rest.select(
    'ledger_lines',
    `select=id,case_id,transaction_id,description,amount_cents,status,admitted_cents,not_admitted_reason,source_ref&case_id=eq.${caseId}&order=created_at.asc`,
  );
  const movements = await rest.select(
    'money_movements',
    `select=id,case_id,transaction_id,direction,amount_cents,occurred_on,source_ref,entered_by&case_id=eq.${caseId}&order=occurred_on.asc`,
  );
  try {
    return ledgerSummary(movements as unknown as MovementRow[], lines as unknown as LineRow[]);
  } catch {
    // ledgerSummary refuses rows that break a rule (for example a status that does not fit its answer).
    return null;
  }
}
