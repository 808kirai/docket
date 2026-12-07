// Four eyes on a draft (plan M8). The first officer to approve sets approved_by_1, the second sets
// approved_by_2. The database enforces the same rules (0002 check constraints; 0004 named_officer_only
// makes each approver the signed-in officer). This file gives the reason before the database refuses.
export interface DraftApprovals {
  id: string;
  status: string;
  approvedBy1: string | null;
  approvedBy2: string | null;
}

export type ApprovalPlan =
  | { ok: true; patch: { approved_by_1: string } | { approved_by_2: string } }
  | { ok: false; errors: string[] };

export function planApproval(draft: DraftApprovals, officerId: string | null): ApprovalPlan {
  if (!officerId) return { ok: false, errors: ['officer_required'] };
  if (draft.status !== 'draft') return { ok: false, errors: ['not_a_draft'] };
  if (draft.approvedBy1 === officerId || draft.approvedBy2 === officerId) {
    return { ok: false, errors: ['already_approved_by_you'] };
  }
  if (draft.approvedBy1 === null) return { ok: true, patch: { approved_by_1: officerId } };
  if (draft.approvedBy2 === null) return { ok: true, patch: { approved_by_2: officerId } };
  return { ok: false, errors: ['already_fully_approved'] };
}
