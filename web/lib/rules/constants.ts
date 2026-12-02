// Source of truth: docs/legal-rules.md. Changing a value needs legal sign-off.
/** Always equal to the Version line of docs/legal-rules.md (tested). */
export const RULES_VERSION = '2026-12-02-v1.4';

/** R22 · Q6: statute text the rules follow. Shown in every order draft footer. */
export const STATUTE_TEXT_VERSION = 's.53 as consolidated 26 Apr 2024';

/** R05 · s.53(6): KES 100,000 in cents. Applies to compensation only, not to s.53(6B). */
export const COMPENSATION_CAP_CENTS = 10_000_000;

/** R17 · s.60(4): Tribunal powers, shown for information only. */
export const TRIBUNAL_COMPENSATION_CAP_CENTS = 500_000_000; // KES 5,000,000
export const TRIBUNAL_FINE_CAP_CENTS = 100_000_000; // KES 1,000,000

/** R09 · s.53(6D): days to produce a fee note after the order. */
export const FEE_NOTE_DAYS = 14;

/** R09 · Cap. 2 s.57(b). Q5 still open: true gives the later deadline. Keep configurable. */
export const SATURDAY_IS_EXCLUDED = true;

/** R03 · APP DEFAULT, in working days. The Act says only "such reasonable period" set by the Commission. */
export const DEFAULT_ADVOCATE_RESPONSE_DAYS = { days: 10, unit: 'working_days', statutory: false } as const;

/** R09 · Fix 4: Kenya is UTC+3 all year (no daylight saving). */
export const NAIROBI_UTC_OFFSET_HOURS = 3;

/** R02 */
export const MIN_REASON_LENGTH = 10;
export const ROUTES = [
  '53_4_a', '53_4_b', '53_4_cd', '53_4_e', '53_5_ihadr',
  'out_of_scope_other_body', 'redirect_not_advocate',
] as const;
export const ROUTES_NEEDING_REASON = [
  '53_4_a', '53_4_b', '53_4_e', 'out_of_scope_other_body', 'redirect_not_advocate',
] as const;

/** R14 (ACC policy) and R15 */
export const JUDICIARY_REDIRECTS = ['Judicial Service Commission', 'Office of the Judiciary Ombudsman'] as const;
/** R14 · Q2: OAG Act s.9(5)(d). No public channel documented, so the UI labels it "suggested". */
export const STATE_COUNSEL_REDIRECTS = ['Office of the Attorney-General (Solicitor-General)'] as const;
/**
 * R14 · Q2: not returned by screenRespondent. The UI shows it as a second option for
 * State Counsel, "If this is a prosecutor". Officer confirms which applies.
 */
export const PROSECUTOR_REDIRECTS = ['Office of the Director of Public Prosecutions'] as const;
export const NOT_ADVOCATE_REDIRECTS = ['National Police Service', 'Law Society of Kenya'] as const;

/** R21 · case status machine */
export const CASE_STATUSES = [
  'received', 'preliminary_enquiry', 'redirected_out_of_scope', 'rejected_no_substance',
  'advised_to_court', 'referred_tribunal', 'awaiting_advocate', 'advocate_responded',
  'overdue', 'escalated', 'ledger_review', 'ihadr', 'investigation', 'order_drafted',
  'order_issued', 'settlement_tracking', 'closed_recovered', 'reopened',
] as const;
type Status = (typeof CASE_STATUSES)[number];

export const TERMINAL_STATUSES: readonly Status[] = [
  'redirected_out_of_scope', 'rejected_no_substance', 'advised_to_court',
  'referred_tribunal', 'closed_recovered',
];

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  received: ['preliminary_enquiry', 'redirected_out_of_scope'],
  preliminary_enquiry: ['awaiting_advocate', 'rejected_no_substance', 'advised_to_court', 'referred_tribunal', 'ihadr', 'redirected_out_of_scope'],
  awaiting_advocate: ['advocate_responded', 'overdue'],
  overdue: ['advocate_responded', 'escalated'],
  advocate_responded: ['ledger_review'],
  escalated: ['ledger_review'],
  ledger_review: ['ihadr', 'order_drafted', 'investigation', 'referred_tribunal'],
  investigation: ['order_drafted', 'referred_tribunal', 'ledger_review', 'rejected_no_substance', 'advised_to_court'],
  ihadr: ['settlement_tracking', 'ledger_review', 'awaiting_advocate'],
  order_drafted: ['order_issued', 'ledger_review'],
  order_issued: ['closed_recovered', 'reopened'],
  settlement_tracking: ['closed_recovered', 'reopened'],
  reopened: ['ledger_review'],
  redirected_out_of_scope: [],
  rejected_no_substance: [],
  advised_to_court: [],
  referred_tribunal: [],
  closed_recovered: [],
};

/** R02 + R21 · Fix 2: each route leads to exactly one status. */
type RouteName = (typeof ROUTES)[number];
export const ROUTE_TARGET_STATUS: Record<RouteName, Status> = {
  '53_4_a': 'rejected_no_substance',
  '53_4_b': 'referred_tribunal',
  '53_4_cd': 'awaiting_advocate',
  '53_4_e': 'advised_to_court',
  '53_5_ihadr': 'ihadr',
  out_of_scope_other_body: 'redirected_out_of_scope',
  redirect_not_advocate: 'redirected_out_of_scope',
};

/** R02 + R21 · Fix 2: the statuses each route may be chosen from. Every pair is also in TRANSITIONS (T-R02-7). */
export const ROUTE_ALLOWED_FROM: Record<RouteName, readonly Status[]> = {
  '53_4_a': ['preliminary_enquiry', 'investigation'],
  '53_4_b': ['preliminary_enquiry', 'ledger_review', 'investigation'],
  '53_4_cd': ['preliminary_enquiry', 'ihadr'], // ihadr: an early reconciliation failed
  '53_4_e': ['preliminary_enquiry', 'investigation'],
  '53_5_ihadr': ['preliminary_enquiry', 'ledger_review'],
  out_of_scope_other_body: ['received', 'preliminary_enquiry'],
  redirect_not_advocate: ['received', 'preliminary_enquiry'],
};
