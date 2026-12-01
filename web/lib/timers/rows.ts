// The deadline rows other work packages insert, built the one right way: the last day from the rules
// engine, and the expiry from deadlineExpiresAt(). Column names, so a row can go straight into
// public.deadlines (its checks in 0002 hold for any row built here).
import { answerDeadline, deadlineExpiresAt, feeNoteDeadline } from '../rules';

/** R03: the advocate's answer is due `workingDays` working days after the notice is served. */
export function answerDeadlineRow(input: { caseId: string; servedOn: string; workingDays: number; holidays: readonly string[] }) {
  const lastDay = answerDeadline(input.servedOn, input.workingDays, input.holidays);
  return {
    case_id: input.caseId,
    kind: 'advocate_response' as const,
    starts_on: input.servedOn,
    working_days: input.workingDays,
    last_day: lastDay,
    due_at: deadlineExpiresAt(lastDay),
    rule_ref: 'R03',
  };
}

/** R09: 14 days from the date of the order (not from service), rolled past excluded days. */
export function feeNoteDeadlineRow(input: { caseId: string; orderDate: string; holidays: readonly string[] }) {
  const lastDay = feeNoteDeadline(input.orderDate, input.holidays);
  return {
    case_id: input.caseId,
    kind: 'fee_note_6d' as const,
    starts_on: input.orderDate,
    last_day: lastDay,
    due_at: deadlineExpiresAt(lastDay),
    rule_ref: 'R09',
  };
}
