// Saves the agreed settlement and moves the case to settlement_tracking. Both writes run as the signed-in officer, so
// row-level security applies (0006: officer_insert on settlements and instalments; 0012: only an officer can confirm a
// payment, which this does not touch). The move is the database's transition_case, the only call that moves a status.
//
// Order: the settlement and its instalments first, then the move. If the move is refused, the saved settlement stays
// and the case stays in ihadr; a second save then sees the settlement and only retries the move (no duplicate rows).
import type { Rest } from '../advocate-link/rest';
import type { SettlementPlan } from './settlement-plan';

export type SaveOutcome =
  | { ok: true }
  | { ok: false; code: 'incomplete_settlement' | 'save_failed' | 'move_failed' };

function uuid(id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('not a case id');
  return id;
}

export async function saveSettlementAndMove(
  rest: Rest,
  input: { caseId: string; plan: Extract<SettlementPlan, { ok: true }>; now: string },
): Promise<SaveOutcome> {
  const caseId = uuid(input.caseId);
  let existing: Record<string, unknown>[];
  try {
    existing = await rest.select('settlements', `select=id&case_id=eq.${caseId}&limit=1`);
  } catch {
    return { ok: false, code: 'save_failed' };
  }

  if (existing.length > 0) {
    const settlementId = String(existing[0]!.id);
    const instalments = await rest.select('instalments', `select=id&settlement_id=eq.${settlementId}&limit=1`).catch(() => null);
    if (instalments === null || instalments.length === 0) return { ok: false, code: 'incomplete_settlement' };
    // Already saved: the case has not moved (the earlier move was refused). Only the move is retried.
    return moveToSettlementTracking(rest, caseId);
  }

  let settlementId: string;
  try {
    const saved = await rest.insertReturning?.('settlements', {
      case_id: caseId,
      terms: input.plan.terms,
      total_cents: input.plan.totalCents,
      agreed_at: input.now,
    });
    if (!saved || typeof saved.id !== 'string') return { ok: false, code: 'save_failed' };
    settlementId = saved.id;
  } catch {
    return { ok: false, code: 'save_failed' };
  }

  const rows = input.plan.instalments.map((row) => ({
    settlement_id: settlementId,
    due_at: row.dueAt,
    amount_cents: row.amountCents,
  }));
  try {
    if (rest.insertMany) await rest.insertMany('instalments', rows);
    else for (const row of rows) await rest.insert('instalments', row);
  } catch {
    return { ok: false, code: 'incomplete_settlement' };
  }

  return moveToSettlementTracking(rest, caseId);
}

async function moveToSettlementTracking(rest: Rest, caseId: string): Promise<SaveOutcome> {
  try {
    const status = await rest.rpc('transition_case', {
      p_case_id: caseId, p_to: 'settlement_tracking', p_reason: null, p_route: null, p_rules_version: null,
    });
    if (status !== 'settlement_tracking') return { ok: false, code: 'move_failed' };
    return { ok: true };
  } catch {
    return { ok: false, code: 'move_failed' };
  }
}
