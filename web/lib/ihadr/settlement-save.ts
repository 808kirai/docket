// Saves the agreed settlement and moves the case to settlement_tracking. Both writes run as the signed-in officer, so
// row-level security applies (0006: officer_insert on settlements and instalments; 0012: only an officer can confirm a
// payment, which this does not touch). The move is the database's transition_case, the only call that moves a status.
//
// Order: the settlement and its instalments first, then the move. Each step can be retried without duplicates:
//   - no settlement yet: write the settlement and its instalments, then move;
//   - a settlement with no instalments (an earlier write failed part way) that is this same form (same terms and
//     total): write the instalments, then move;
//   - a settlement with no instalments that is NOT this form: refused, nothing is written. The instalments would
//     otherwise be written under terms and a total that are not theirs;
//   - a settlement with instalments that matches this form (same terms and total): the move was refused earlier, so
//     only the move is retried;
//   - a settlement with instalments that does not match (for example after a reopen, with new terms): refused, and the
//     case does not move. A second settlement per case is a product decision, not made here.
// The instalments go in one request (one database statement), so they are all written or none is: a retry never finds
// some of a form's instalments and not the rest.
import type { Rest } from '../advocate-link/rest';
import type { SettlementPlan } from './settlement-plan';

export type SaveOutcome =
  | { ok: true }
  | { ok: false; code: 'settlement_exists' | 'save_failed' | 'move_failed' };

type Planned = Extract<SettlementPlan, { ok: true }>;

function uuid(id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('not a case id');
  return id;
}

function instalmentRows(settlementId: string, plan: Planned): Record<string, unknown>[] {
  return plan.instalments.map((row) => ({
    settlement_id: settlementId,
    due_at: row.dueAt,
    amount_cents: row.amountCents,
  }));
}

async function writeInstalments(rest: Rest, settlementId: string, plan: Planned): Promise<void> {
  const rows = instalmentRows(settlementId, plan);
  // One request, never row by row: a failure part way would leave some instalments and not the rest.
  if (!rest.insertMany) throw new Error('the instalments must be written in one request');
  await rest.insertMany('instalments', rows);
}

export async function saveSettlementAndMove(
  rest: Rest,
  input: { caseId: string; plan: Planned; now: string },
): Promise<SaveOutcome> {
  const caseId = uuid(input.caseId);
  const { plan } = input;

  let existing: Record<string, unknown>[];
  try {
    existing = await rest.select('settlements', `select=id,terms,total_cents&case_id=eq.${caseId}&order=created_at.desc&limit=1`);
  } catch {
    return { ok: false, code: 'save_failed' };
  }

  if (existing.length > 0) {
    const settled = existing[0]!;
    const settlementId = String(settled.id);
    let instalments: Record<string, unknown>[];
    try {
      instalments = await rest.select('instalments', `select=id&settlement_id=eq.${settlementId}&limit=1`);
    } catch {
      return { ok: false, code: 'save_failed' };
    }
    // This same agreement only when the terms and total match.
    const same = settled.terms === plan.terms && Number(settled.total_cents) === plan.totalCents;
    if (instalments.length === 0) {
      // An earlier save wrote the settlement but not its instalments. Finish that, then move, but only for the same
      // agreement: another form's instalments must not go under these terms and this total.
      if (!same) return { ok: false, code: 'settlement_exists' };
      try {
        await writeInstalments(rest, settlementId, plan);
      } catch {
        return { ok: false, code: 'save_failed' };
      }
      return moveToSettlementTracking(rest, caseId);
    }
    // A settlement is already saved. It is this same agreement only when the terms and total match; then the earlier
    // move was refused and only the move is retried. Anything else is refused, so the officer's form is never dropped.
    if (!same) return { ok: false, code: 'settlement_exists' };
    return moveToSettlementTracking(rest, caseId);
  }

  let settlementId: string;
  try {
    const saved = await rest.insertReturning?.('settlements', {
      case_id: caseId,
      terms: plan.terms,
      total_cents: plan.totalCents,
      agreed_at: input.now,
    });
    if (!saved || typeof saved.id !== 'string') return { ok: false, code: 'save_failed' };
    settlementId = saved.id;
  } catch {
    return { ok: false, code: 'save_failed' };
  }

  try {
    await writeInstalments(rest, settlementId, plan);
  } catch {
    // The settlement row is there without its instalments. The next save finishes it (see above); the case stays in ihadr.
    return { ok: false, code: 'save_failed' };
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
