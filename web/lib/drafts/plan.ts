// Turns an officer's request for a draft into its text and its stored amount. Pure: the ledger lines and
// the approved compensation total come in as inputs. The amounts come from the ledger and the cap rules
// only; the officer's typed amount is used for a compensation request, and the rules decide what it can be.
import { ledgerTotals } from '../rules/index';
import { toRuleLine } from '../ledger/rows';
import type { LineRow } from '../ledger/types';
import { planCompensationDraft } from './compensation';
import { planSurrenderDraft } from './surrender';
import { renderDraft, type DraftKind } from './templates';

export interface DraftRequest {
  kind: DraftKind;
  lang: 'en' | 'sw';
  reference: string;
  status: string;
  ruleVersion: string;
  statuteVersion: string;
  /** The advocate's answer deadline (YYYY-MM-DD), for the call for an answer. */
  deadline?: string;
  /** Surrender only: the officer confirms the matter is surrender of funds or property, and whether a civil suit is filed. */
  matterIsSurrender?: boolean;
  civilSuitFiled?: boolean;
  /** Compensation only: the requested amount in cents, and "Loss this award covers" (required). */
  requestedCents?: number;
  lossCovers?: string;
  /** Compensation only: the approved compensation drafts already on this complaint (R05). */
  alreadyAwardedCents?: number;
  /** The ledger's claim lines for the case. */
  ledger: LineRow[];
  nextStep?: string;
}

export type DraftPlan =
  | { ok: true; kind: DraftKind; body: string; amountCents: number | null; capped?: boolean; requestedCents?: number }
  | { ok: false; errors: string[] };

export function planDraft(req: DraftRequest): DraftPlan {
  const base = { reference: req.reference, ruleVersion: req.ruleVersion, statuteVersion: req.statuteVersion, status: req.status };
  switch (req.kind) {
    case 'surrender_order': {
      const plan = planSurrenderDraft({
        matter: req.matterIsSurrender ? 'surrender_of_funds_or_property' : 'other',
        civilSuitFiled: req.civilSuitFiled === true,
        lines: req.ledger,
      });
      if (!plan.ok) return { ok: false, errors: [...plan.errors] };
      return { ok: true, kind: req.kind, amountCents: plan.amountCents, body: renderDraft(req.kind, req.lang, { ...base, amountCents: plan.amountCents }) };
    }
    case 'compensation_rec': {
      if (req.requestedCents === undefined) return { ok: false, errors: ['amount_required'] };
      const plan = planCompensationDraft({
        requestedCents: req.requestedCents,
        lossCovers: req.lossCovers ?? '',
        alreadyAwardedCents: req.alreadyAwardedCents ?? 0,
      });
      if (!plan.ok) return { ok: false, errors: [...plan.errors] };
      // R17: a capped award is told to the officer with the amount requested, never silently reduced.
      return { ok: true, kind: req.kind, amountCents: plan.amountCents, capped: plan.capped, requestedCents: req.requestedCents, body: renderDraft(req.kind, req.lang, { ...base, amountCents: plan.amountCents, lossCovers: plan.lossCovers }) };
    }
    case 'fee_note_order':
      return { ok: true, kind: req.kind, amountCents: null, body: renderDraft(req.kind, req.lang, base) };
    case 'call_for_answer':
      if (!req.deadline) return { ok: false, errors: ['deadline_required'] };
      return { ok: true, kind: req.kind, amountCents: null, body: renderDraft(req.kind, req.lang, { ...base, deadline: req.deadline }) };
    case 'referral':
      return { ok: true, kind: req.kind, amountCents: null, body: renderDraft(req.kind, req.lang, base) };
    case 'summary': {
      const totals = ledgerTotals(req.ledger.map(toRuleLine));
      return {
        ok: true, kind: req.kind, amountCents: null,
        body: renderDraft(req.kind, req.lang, { ...base, admittedCents: totals.admittedCents, disputedCents: totals.disputedCents, nextStep: req.nextStep ?? '' }),
      };
    }
  }
}
