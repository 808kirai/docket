import { describe, expect, it } from 'vitest';
import { planApproval } from './approval';

const DRAFT = { id: 'd1', status: 'draft', approvedBy1: null, approvedBy2: null };

describe('four eyes on a draft', () => {
  it('the first officer approves as approver 1; the draft is still a draft', () => {
    expect(planApproval(DRAFT, 'achieng')).toEqual({ ok: true, patch: { approved_by_1: 'achieng' } });
  });

  it('a second, different officer approves as approver 2', () => {
    expect(planApproval({ ...DRAFT, approvedBy1: 'achieng' }, 'kamau')).toEqual({ ok: true, patch: { approved_by_2: 'kamau' } });
  });

  it('the same officer cannot approve twice', () => {
    expect(planApproval({ ...DRAFT, approvedBy1: 'achieng' }, 'achieng')).toEqual({ ok: false, errors: ['already_approved_by_you'] });
  });

  it('a third approval is refused once both have approved', () => {
    expect(planApproval({ ...DRAFT, approvedBy1: 'a', approvedBy2: 'b' }, 'c')).toEqual({ ok: false, errors: ['already_fully_approved'] });
  });

  it('an issued or approved draft cannot be approved again', () => {
    expect(planApproval({ ...DRAFT, status: 'approved', approvedBy1: 'a', approvedBy2: 'b' }, 'c')).toEqual({ ok: false, errors: ['not_a_draft'] });
  });

  it('no officer, no approval', () => {
    expect(planApproval(DRAFT, null)).toEqual({ ok: false, errors: ['officer_required'] });
  });
});
