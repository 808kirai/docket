// The case statuses a complainant can be told about by SMS or USSD. Each one has its words in
// en.json and sw.json under channel.status.<status>. The same enum as public.case_status (0001_types.sql).
export const CASE_STATUSES = [
  'received', 'preliminary_enquiry', 'redirected_out_of_scope', 'rejected_no_substance',
  'advised_to_court', 'referred_tribunal', 'awaiting_advocate', 'advocate_responded',
  'overdue', 'escalated', 'ledger_review', 'ihadr', 'investigation', 'order_drafted',
  'order_issued', 'settlement_tracking', 'closed_recovered', 'reopened',
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export function isCaseStatus(value: string): value is CaseStatus {
  return (CASE_STATUSES as readonly string[]).includes(value);
}
