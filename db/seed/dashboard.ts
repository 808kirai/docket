// Extra made-up cases for the Commission dashboard (WP17). SYNTHETIC DATA ONLY: every name is invented.
//
// Opt-in, so the demo database keeps its three persona cases unless asked: `DASHBOARD_DATA=1 make seed`.
// The cases go in through the same two functions the app uses (app.insert_case and
// app.apply_transition), so every history is one the rules allow, each move with an actor that may
// make it: an officer for routes and reviews, the system for timers and for the advocate's answer.
//
// The expected numbers are worked out here from the spec below, in plain TypeScript, never by
// asking the database. tests/dashboard.test.ts checks the dashboard views against them.
import { RULES_VERSION } from '../../web/lib/rules/constants';
import type { CaseStatus, Route } from '../../web/lib/rules/types';
import type { Db } from '../lib/db';
import { PEOPLE } from './data';
import { addDays, nairobi } from './demo-date';

const id = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * Invented advocates and firms; the names are Kiswahili words. Kigezo has exactly two cases and Pekee
 * exactly one, so the "two or more complaints" line is tested on both sides.
 */
export const DASHBOARD_ADVOCATES = {
  sampuli: { id: id(301), fullName: 'Wakili Sampuli', admissionNo: 'DEMO/0101', firm: 'Sampuli & Co. Advocates' },
  dhahiri: { id: id(302), fullName: 'Wakili Dhahiri', admissionNo: 'DEMO/0102', firm: 'Dhahiri Advocates' },
  kifani: { id: id(303), fullName: 'Wakili Kifani', admissionNo: 'DEMO/0103', firm: 'Kifani & Partners' },
  jaribio: { id: id(304), fullName: 'Wakili Jaribio', admissionNo: 'DEMO/0104', firm: 'Jaribio & Co. Advocates' },
  kigezo: { id: id(305), fullName: 'Wakili Kigezo', admissionNo: 'DEMO/0105', firm: 'Kigezo Advocates' },
  pekee: { id: id(306), fullName: 'Wakili Pekee', admissionNo: 'DEMO/0106', firm: 'Pekee Advocates' },
} as const;
type AdvocateKey = keyof typeof DASHBOARD_ADVOCATES;

const COMPLAINANT_COUNT = 10;
const complainantId = (n: number) => id(400 + n);
const OFFICERS = { achieng: PEOPLE.achieng.id, kamau: PEOPLE.kamau.id } as const;
type OfficerKey = keyof typeof OFFICERS;

// ---------------------------------------------------------------------------- the spec

type Actor = 'officer' | 'system';
interface Step { to: CaseStatus; days: number; by: Actor; route?: Route; reason?: string }
type LineStatus = 'claimed' | 'admitted' | 'partly_admitted' | 'disputed' | 'unanswered';
interface Line { cents: number; status: LineStatus; admittedCents?: number }
interface Instalment { dueDays: number; cents: number; paid: boolean }
interface Settlement { instalments: readonly Instalment[] }
type SuggestionKind = 'route' | 'checklist' | 'summary' | 'draft';
type Action = 'accept' | 'edit' | 'override';
interface Decision { kind: SuggestionKind; action: Action }

const officer = (to: CaseStatus, days: number): Step => ({ to, days, by: 'officer' });
const system = (to: CaseStatus, days: number): Step => ({ to, days, by: 'system' });
const route = (to: CaseStatus, days: number, via: Route, reason?: string): Step =>
  ({ to, days, by: 'officer', route: via, reason });

const REASON = 'The officer recorded this reason after reading the file.';

// Each path starts at "received". `days` counts from the step before.
const PATHS = {
  received: [],
  preliminary: [officer('preliminary_enquiry', 1)],
  outOfScope: [route('redirected_out_of_scope', 2, 'redirect_not_advocate', REASON)],
  rejected: [officer('preliminary_enquiry', 1), route('rejected_no_substance', 5, '53_4_a', REASON)],
  adviseCourt: [officer('preliminary_enquiry', 1), route('advised_to_court', 4, '53_4_e', REASON)],
  tribunal: [officer('preliminary_enquiry', 2), route('referred_tribunal', 6, '53_4_b', REASON)],
  awaiting: [officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd')],
  overdue: [officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'), system('overdue', 14)],
  escalated: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('overdue', 14), officer('escalated', 3),
  ],
  responded: [officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'), system('advocate_responded', 7)],
  review: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('advocate_responded', 7), officer('ledger_review', 2),
  ],
  investigation: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('advocate_responded', 6), officer('ledger_review', 2), officer('investigation', 4),
  ],
  orderDrafted: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('advocate_responded', 8), officer('ledger_review', 2), officer('order_drafted', 5),
  ],
  orderIssued: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('advocate_responded', 8), officer('ledger_review', 2), officer('order_drafted', 5),
    officer('order_issued', 3),
  ],
  closedByOrder: [
    officer('preliminary_enquiry', 1), route('awaiting_advocate', 2, '53_4_cd'),
    system('advocate_responded', 8), officer('ledger_review', 2), officer('order_drafted', 5),
    officer('order_issued', 3), officer('closed_recovered', 20),
  ],
  ihadr: [officer('preliminary_enquiry', 1), route('ihadr', 3, '53_5_ihadr')],
  settling: [officer('preliminary_enquiry', 1), route('ihadr', 3, '53_5_ihadr'), officer('settlement_tracking', 6)],
  closedBySettlement: [
    officer('preliminary_enquiry', 1), route('ihadr', 3, '53_5_ihadr'),
    officer('settlement_tracking', 6), officer('closed_recovered', 45),
  ],
  reopened: [
    officer('preliminary_enquiry', 1), route('ihadr', 3, '53_5_ihadr'),
    officer('settlement_tracking', 6), system('reopened', 25),
  ],
} as const satisfies Record<string, readonly Step[]>;
type PathKey = keyof typeof PATHS;

const LINES = {
  none: [],
  claimed: [{ cents: 6_000_000, status: 'claimed' }],
  unanswered: [{ cents: 3_500_000, status: 'unanswered' }],
  mixed: [
    { cents: 5_000_000, status: 'admitted' },
    { cents: 4_000_000, status: 'partly_admitted', admittedCents: 1_500_000 },
    { cents: 2_000_000, status: 'disputed' },
  ],
  admitted: [{ cents: 8_500_000, status: 'admitted' }],
  two: [{ cents: 2_500_000, status: 'admitted' }, { cents: 1_250_000, status: 'disputed' }],
  disputed: [{ cents: 1_200_000, status: 'disputed' }],
  settled: [{ cents: 6_000_000, status: 'partly_admitted', admittedCents: 4_500_000 }],
} as const satisfies Record<string, readonly Line[]>;
type LinesKey = keyof typeof LINES;

const SETTLEMENTS = {
  half: { instalments: [
    { dueDays: 14, cents: 1_500_000, paid: true }, { dueDays: 28, cents: 1_500_000, paid: true },
    { dueDays: 42, cents: 1_500_000, paid: false },
  ] },
  paid: { instalments: [
    { dueDays: 14, cents: 1_500_000, paid: true }, { dueDays: 28, cents: 1_500_000, paid: true },
    { dueDays: 42, cents: 1_500_000, paid: true },
  ] },
  missed: { instalments: [
    { dueDays: 14, cents: 1_000_000, paid: true }, { dueDays: 21, cents: 1_000_000, paid: false },
    { dueDays: 28, cents: 1_000_000, paid: false },
  ] },
} as const satisfies Record<string, Settlement>;
type SettlementKey = keyof typeof SETTLEMENTS;

const DECISIONS = {
  none: [],
  route: [{ kind: 'route', action: 'accept' }],
  routeEdited: [{ kind: 'route', action: 'edit' }, { kind: 'checklist', action: 'accept' }],
  overridden: [
    { kind: 'route', action: 'override' }, { kind: 'summary', action: 'accept' },
    { kind: 'checklist', action: 'override' },
  ],
  draft: [{ kind: 'route', action: 'accept' }, { kind: 'draft', action: 'edit' }, { kind: 'draft', action: 'accept' }],
} as const satisfies Record<string, readonly Decision[]>;
type DecisionsKey = keyof typeof DECISIONS;

interface CaseSpec {
  path: PathKey;
  /** The day the complaint was received, as days before the demo day. */
  ago: number;
  advocate: AdvocateKey | null;
  officer: OfficerKey | null;
  lines?: LinesKey;
  settlement?: SettlementKey;
  decisions?: DecisionsKey;
}

const A = DASHBOARD_ADVOCATES;
const k = (path: PathKey, ago: number, advocate: AdvocateKey | null, who: OfficerKey | null,
  more: { lines?: LinesKey; settlement?: SettlementKey; decisions?: DecisionsKey } = {}): CaseSpec =>
  ({ path, ago, advocate, officer: who, ...more });

/** 42 cases over about eight months, from the second quarter to the demo day in the fourth. */
export const DASHBOARD_CASES: readonly CaseSpec[] = [
  k('outOfScope', 250, null, 'achieng'), k('outOfScope', 120, null, 'kamau'), k('outOfScope', 60, null, 'achieng'),
  k('rejected', 240, 'jaribio', 'achieng', { decisions: 'route' }),
  k('rejected', 150, 'kigezo', 'kamau', { decisions: 'overridden' }),
  k('adviseCourt', 230, 'dhahiri', 'achieng', { decisions: 'routeEdited' }),
  k('adviseCourt', 90, 'jaribio', 'kamau'),
  k('tribunal', 200, 'sampuli', 'kamau', { lines: 'claimed', decisions: 'route' }),
  k('tribunal', 110, 'kifani', 'achieng', { lines: 'claimed' }),
  k('closedByOrder', 220, 'sampuli', 'achieng', { lines: 'admitted', decisions: 'draft' }),
  k('closedByOrder', 140, 'dhahiri', 'kamau', { lines: 'two', decisions: 'route' }),
  k('closedBySettlement', 180, 'sampuli', 'kamau', { lines: 'settled', settlement: 'paid', decisions: 'routeEdited' }),
  k('closedBySettlement', 130, 'kifani', 'achieng', { lines: 'settled', settlement: 'paid' }),
  k('reopened', 100, 'dhahiri', 'kamau', { lines: 'settled', settlement: 'missed', decisions: 'route' }),
  k('settling', 80, 'sampuli', 'achieng', { lines: 'settled', settlement: 'half', decisions: 'route' }),
  k('settling', 70, 'jaribio', 'kamau', { lines: 'settled', settlement: 'half' }),
  k('orderIssued', 75, 'sampuli', 'achieng', { lines: 'admitted', decisions: 'draft' }),
  k('orderIssued', 65, 'kifani', 'kamau', { lines: 'mixed', decisions: 'route' }),
  k('orderDrafted', 60, 'dhahiri', 'achieng', { lines: 'mixed', decisions: 'draft' }),
  k('orderDrafted', 55, 'jaribio', 'kamau', { lines: 'admitted' }),
  k('investigation', 70, 'jaribio', 'achieng', { lines: 'mixed', decisions: 'overridden' }),
  k('investigation', 62, 'kifani', 'kamau', { lines: 'disputed', decisions: 'route' }),
  k('review', 50, 'sampuli', 'achieng', { lines: 'mixed', decisions: 'routeEdited' }),
  k('review', 44, 'dhahiri', 'kamau', { lines: 'two' }),
  k('review', 38, 'jaribio', 'achieng', { lines: 'mixed', decisions: 'route' }),
  k('responded', 30, 'kifani', 'kamau', { lines: 'two', decisions: 'route' }),
  k('responded', 28, 'kifani', 'achieng', { lines: 'disputed' }),
  k('escalated', 52, 'dhahiri', 'kamau', { lines: 'unanswered', decisions: 'route' }),
  k('escalated', 47, 'jaribio', 'achieng', { lines: 'unanswered' }),
  k('overdue', 40, 'sampuli', 'achieng', { lines: 'unanswered', decisions: 'route' }),
  k('overdue', 36, 'dhahiri', 'kamau', { lines: 'unanswered' }),
  k('awaiting', 20, 'kifani', 'achieng', { lines: 'claimed', decisions: 'route' }),
  k('awaiting', 16, 'sampuli', 'kamau', { lines: 'claimed' }),
  k('awaiting', 12, 'dhahiri', null, { lines: 'claimed' }),
  k('ihadr', 25, 'jaribio', 'achieng', { lines: 'claimed', decisions: 'routeEdited' }),
  k('ihadr', 18, 'kifani', 'kamau', { lines: 'claimed' }),
  k('preliminary', 8, 'kigezo', 'achieng', { decisions: 'route' }),
  k('preliminary', 6, null, 'kamau'),
  k('preliminary', 5, null, null),
  k('received', 3, null, null),
  k('received', 2, 'pekee', null),
  k('received', 1, null, null),
];

// ---------------------------------------------------------------------------- the expected numbers

interface CaseEvent { status: CaseStatus; at: string; step: Step | null }

/** A sentence in the fixture corpus (web/lib/mandate/fixture-corpus.ts), quoted verbatim: the seeded citation. */
export const SEEDED_QUOTE = 'The Commission may receive and consider a complaint by any person about an advocate.';

/** The route a case's suggestion proposes: the case's last route step, or the first route when it has none yet. */
export function suggestedRouteOf(events: readonly CaseEvent[]): Route {
  const routes = events.flatMap((event) => (event.step?.route ? [event.step.route] : []));
  return routes[routes.length - 1] ?? '53_4_cd';
}

/**
 * The output a seeded suggestion stores: the shape storeSuggestion writes (web/lib/mandate/record.ts), so the case
 * panel reads it as a route suggestion. Made-up text, one citation from the fixture corpus.
 */
export function seededSuggestionOutput(route: Route): Record<string, unknown> {
  return {
    status: 'suggested',
    route,
    suggestion: {
      route,
      citations: [{ chunkId: 'fixture-act', quote: SEEDED_QUOTE }],
      reasons: ['A suggestion made up for the demo record.'],
      missingFacts: [],
      confidence: 'medium',
    },
    redactedOutput: '[redacted]',
  };
}

/** The events of one case, with their instants. Received is 09:00 Nairobi time, every move 10:00. */
export function eventsOf(spec: CaseSpec, demoDate: string): CaseEvent[] {
  let date = addDays(demoDate, -spec.ago);
  const events: CaseEvent[] = [{ status: 'received', at: nairobi(date, '09:00'), step: null }];
  for (const step of PATHS[spec.path] as readonly Step[]) {
    date = addDays(date, step.days);
    if (date > demoDate) throw new Error(`The ${spec.path} case received ${spec.ago} days ago ends after the demo day.`);
    events.push({ status: step.to, at: nairobi(date, '10:00'), step });
  }
  return events;
}

const TERMINAL: readonly CaseStatus[] = [
  'redirected_out_of_scope', 'rejected_no_substance', 'advised_to_court', 'referred_tribunal', 'closed_recovered',
];
const isOpen = (status: CaseStatus) => !TERMINAL.includes(status);

export interface Expected {
  /** Cases by their final status. Every status is present, with 0 where none. */
  backlog: Record<string, number>;
  /** Closed stays, in seconds, by status (sorted); and stays still running, by status. */
  closedStageSeconds: Record<string, number[]>;
  openStages: Record<string, number>;
  money: { lineCount: number; claimedCents: number; admittedCents: number; scheduledCents: number; recoveredCents: number };
  ledgerByStatus: Record<LineStatus, { lines: number; claimedCents: number; admittedCents: number }>;
  /** Advocate id -> counts, for advocates with two or more cases. */
  repeatAdvocates: Record<string, { cases: number; open: number }>;
  /** Officer id (or 'unassigned') -> counts. */
  workload: Record<string, { open: number; closed: number }>;
  aiDecisions: Record<SuggestionKind, { decisions: number; accepted: number; edited: number; overridden: number }>;
  caseCount: number;
}

const admittedOf = (line: Line) =>
  line.status === 'admitted' ? line.cents : line.status === 'partly_admitted' ? (line.admittedCents ?? 0) : 0;

/** What the dashboard views must show for these cases, worked out without the database. */
export function expectedFor(demoDate: string, cases: readonly CaseSpec[] = DASHBOARD_CASES): Expected {
  const statuses = [
    'received', 'preliminary_enquiry', 'redirected_out_of_scope', 'rejected_no_substance', 'advised_to_court',
    'referred_tribunal', 'awaiting_advocate', 'advocate_responded', 'overdue', 'escalated', 'ledger_review',
    'ihadr', 'investigation', 'order_drafted', 'order_issued', 'settlement_tracking', 'closed_recovered', 'reopened',
  ];
  const out: Expected = {
    backlog: Object.fromEntries(statuses.map((s) => [s, 0])),
    closedStageSeconds: {}, openStages: {},
    money: { lineCount: 0, claimedCents: 0, admittedCents: 0, scheduledCents: 0, recoveredCents: 0 },
    ledgerByStatus: Object.fromEntries((['admitted', 'claimed', 'disputed', 'partly_admitted', 'unanswered'] as const)
      .map((s) => [s, { lines: 0, claimedCents: 0, admittedCents: 0 }])) as Expected['ledgerByStatus'],
    repeatAdvocates: {}, workload: {},
    aiDecisions: Object.fromEntries((['checklist', 'draft', 'route', 'summary'] as const)
      .map((s) => [s, { decisions: 0, accepted: 0, edited: 0, overridden: 0 }])) as Expected['aiDecisions'],
    caseCount: cases.length,
  };
  const perAdvocate: Record<string, { cases: number; open: number }> = {};

  for (const spec of cases) {
    const events = eventsOf(spec, demoDate);
    const final = events[events.length - 1]!.status;
    out.backlog[final] = (out.backlog[final] ?? 0) + 1;

    events.forEach((event, i) => {
      if (!isOpen(event.status)) return;
      const next = events[i + 1];
      if (next) {
        const seconds = (Date.parse(next.at) - Date.parse(event.at)) / 1000;
        (out.closedStageSeconds[event.status] ??= []).push(seconds);
      } else {
        out.openStages[event.status] = (out.openStages[event.status] ?? 0) + 1;
      }
    });

    for (const line of LINES[spec.lines ?? 'none'] as readonly Line[]) {
      out.money.lineCount += 1;
      out.money.claimedCents += line.cents;
      out.money.admittedCents += admittedOf(line);
      const row = out.ledgerByStatus[line.status];
      row.lines += 1; row.claimedCents += line.cents; row.admittedCents += admittedOf(line);
    }
    if (spec.settlement) {
      for (const instalment of SETTLEMENTS[spec.settlement].instalments) {
        out.money.scheduledCents += instalment.cents;
        if (instalment.paid) out.money.recoveredCents += instalment.cents;
      }
    }
    if (spec.advocate) {
      const row = (perAdvocate[DASHBOARD_ADVOCATES[spec.advocate].id] ??= { cases: 0, open: 0 });
      row.cases += 1;
      if (isOpen(final)) row.open += 1;
    }
    const who = spec.officer ? OFFICERS[spec.officer] : 'unassigned';
    const load = (out.workload[who] ??= { open: 0, closed: 0 });
    if (isOpen(final)) load.open += 1; else load.closed += 1;
    for (const decision of DECISIONS[spec.decisions ?? 'none'] as readonly Decision[]) {
      const row = out.aiDecisions[decision.kind];
      row.decisions += 1;
      if (decision.action === 'accept') row.accepted += 1;
      if (decision.action === 'edit') row.edited += 1;
      if (decision.action === 'override') row.overridden += 1;
    }
  }
  for (const list of Object.values(out.closedStageSeconds)) list.sort((a, b) => a - b);
  out.repeatAdvocates = Object.fromEntries(Object.entries(perAdvocate).filter(([, v]) => v.cases >= 2));
  return out;
}

// ---------------------------------------------------------------------------- quarter totals

export interface QuarterRow {
  /** The first day of the calendar quarter, as a Nairobi date. */
  quarterStart: string;
  received: number;
  disposed: number;
  pendingAtEnd: number;
  claimedCents: number;
  admittedCents: number;
  recoveredCents: number;
}

const NAIROBI_HOURS = 3;

/** The first day of the calendar quarter that an instant falls in, by its Nairobi date. */
export function quarterStartOf(instant: string): string {
  const wallClock = new Date(Date.parse(instant) + NAIROBI_HOURS * 3_600_000);
  const month = wallClock.getUTCMonth();
  return `${wallClock.getUTCFullYear()}-${String(month - (month % 3) + 1).padStart(2, '0')}-01`;
}

/** The first day of the quarter after the one that starts on `quarterStart`. */
export function nextQuarterStart(quarterStart: string): string {
  const [year, month] = quarterStart.split('-').map(Number) as [number, number];
  return month >= 10 ? `${year + 1}-01-01` : `${year}-${String(month + 3).padStart(2, '0')}-01`;
}

/** What dashboard_quarter_totals must show for these cases, worked out without the database. */
export function expectedQuarters(demoDate: string, cases: readonly CaseSpec[] = DASHBOARD_CASES): QuarterRow[] {
  interface Facts {
    receivedAt: number; terminalAt: number | null; lastEventAt: number;
    claimed: number; admitted: number; payments: { at: number; cents: number }[];
  }
  const facts: Facts[] = cases.map((spec) => {
    const events = eventsOf(spec, demoDate);
    const lines = LINES[spec.lines ?? 'none'] as readonly Line[];
    const agreed = events.find((e) => e.status === 'settlement_tracking')?.at;
    const payments = spec.settlement && agreed
      ? SETTLEMENTS[spec.settlement].instalments.filter((i) => i.paid)
        .map((i) => ({ at: Date.parse(agreed) + i.dueDays * 86_400_000, cents: i.cents }))
      : [];
    const terminal = events.find((e) => !isOpen(e.status));
    return {
      receivedAt: Date.parse(events[0]!.at),
      terminalAt: terminal ? Date.parse(terminal.at) : null,
      lastEventAt: Date.parse(events[events.length - 1]!.at),
      claimed: lines.reduce((sum, line) => sum + line.cents, 0),
      admitted: lines.reduce((sum, line) => sum + admittedOf(line), 0),
      payments,
    };
  });
  if (facts.length === 0) return [];

  const first = quarterStartOf(new Date(Math.min(...facts.map((f) => f.receivedAt))).toISOString());
  const last = quarterStartOf(new Date(Math.max(...facts.flatMap((f) => [f.receivedAt, f.lastEventAt, ...f.payments.map((p) => p.at)]))).toISOString());
  const rows: QuarterRow[] = [];
  for (let start = first; start <= last; start = nextQuarterStart(start)) {
    const from = Date.parse(`${start}T00:00:00+03:00`);
    const to = Date.parse(`${nextQuarterStart(start)}T00:00:00+03:00`);
    const within = (at: number | null) => at !== null && at >= from && at < to;
    const received = facts.filter((f) => within(f.receivedAt));
    rows.push({
      quarterStart: start,
      received: received.length,
      disposed: facts.filter((f) => within(f.terminalAt)).length,
      pendingAtEnd: facts.filter((f) => f.receivedAt < to && !(f.terminalAt !== null && f.terminalAt < to)).length,
      claimedCents: received.reduce((sum, f) => sum + f.claimed, 0),
      admittedCents: received.reduce((sum, f) => sum + f.admitted, 0),
      recoveredCents: facts.flatMap((f) => f.payments).filter((p) => within(p.at)).reduce((sum, p) => sum + p.cents, 0),
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------- writing it

/** Adds the invented advocates, complainants and cases. The demo people must exist already. */
export async function addDashboardData(db: Db, demoDate: string): Promise<{ cases: number }> {
  const verifier = PEOPLE.achieng.id;
  for (const advocate of Object.values(DASHBOARD_ADVOCATES)) {
    await db.query(
      `insert into public.advocates (id, created_by, full_name, admission_no, firm, on_roll, practising_status,
         verification_source, verified_by_officer_id, verified_at)
       values ($1, $2, $3, $4, $5, true, 'active', 'mock', $2, $6)`,
      [advocate.id, verifier, advocate.fullName, advocate.admissionNo, advocate.firm, nairobi(addDays(demoDate, -300), '11:00')]);
  }
  const languages = ['en', 'sw', 'sheng'] as const;
  for (let n = 1; n <= COMPLAINANT_COUNT; n++) {
    await db.query('insert into public.complainants (id, created_by, name, language) values ($1, $2, $3, $4)',
      [complainantId(n), verifier, `Demo Complainant ${String(n).padStart(2, '0')}`, languages[n % 3]]);
  }

  const move = 'select app.apply_transition($1, $2::public.case_status, $3::public.actor_type, $4, $5, $6::public.case_route, $7, $8)';
  let index = 0;
  for (const spec of DASHBOARD_CASES) {
    index += 1;
    const events = eventsOf(spec, demoDate);
    const advocate = spec.advocate ? DASHBOARD_ADVOCATES[spec.advocate] : null;
    const who = spec.officer ? OFFICERS[spec.officer] : null;
    const [created] = await db.query<{ case_id: string }>(
      `select * from app.insert_case($1, $2::public.language, 'web', $3::public.respondent_type, $4, $5)`,
      [complainantId(((index - 1) % COMPLAINANT_COUNT) + 1), languages[index % 3], advocate ? 'advocate' : null,
        advocate?.fullName ?? null, events[0]!.at]);
    const caseId = created!.case_id;
    await db.query(
      `update public.cases set category = 'withheld_funds', advocate_id = $2, assigned_officer_id = $3, civil_suit_filed = false
       where id = $1`, [caseId, advocate?.id ?? null, who]);

    for (const event of events.slice(1)) {
      const step = event.step!;
      await db.query(move, [caseId, step.to, step.by, step.by === 'officer' ? (who ?? OFFICERS.achieng) : null,
        step.reason ?? null, step.route ?? null, step.route ? RULES_VERSION : null, event.at]);
    }

    const lineIds: string[] = [];
    for (const line of LINES[spec.lines ?? 'none'] as readonly Line[]) {
      const [row] = await db.query<{ id: string }>(
        `insert into public.ledger_lines (case_id, created_by, description, amount_cents, status, admitted_cents, source_ref)
         values ($1, $2, 'Money held', $3, $4::public.line_status, $5, 'manual:seed') returning id`,
        [caseId, verifier, line.cents, line.status, line.status === 'partly_admitted' ? line.admittedCents : null]);
      lineIds.push(row!.id);
    }
    await addAnswer(db, caseId, advocate?.id ?? null, lineIds, LINES[spec.lines ?? 'none'] as readonly Line[], events);
    if (spec.settlement) await addSettlement(db, caseId, SETTLEMENTS[spec.settlement], events);
    for (const decision of DECISIONS[spec.decisions ?? 'none'] as readonly Decision[]) {
      const [suggestion] = await db.query<{ id: string }>(
        `insert into public.ai_suggestions (case_id, kind, model, prompt_hash, redacted_input, output_json)
         values ($1, $2::public.suggestion_kind, 'seed-model', 'seed', '[redacted]', $3::jsonb) returning id`,
        [caseId, decision.kind, JSON.stringify(seededSuggestionOutput(suggestedRouteOf(events)))]);
      await db.query(
        `insert into public.review_decisions (suggestion_id, officer_id, action, reason)
         values ($1, $2, $3::public.review_action, $4)`,
        [suggestion!.id, who ?? OFFICERS.achieng, decision.action,
          decision.action === 'override' ? 'The officer chose differently after reading the file.' : null]);
    }
  }
  return { cases: DASHBOARD_CASES.length };
}

/** The advocate's answer, for a case that has had one: one answer, and one line per line answered. */
async function addAnswer(
  db: Db, caseId: string, advocateId: string | null, lineIds: string[], lines: readonly Line[], events: CaseEvent[],
): Promise<void> {
  const answered = events.find((e) => e.status === 'advocate_responded');
  if (!answered || advocateId === null) return;
  const [response] = await db.query<{ id: string }>(
    `insert into public.advocate_responses (case_id, advocate_id, submitted_at) values ($1, $2, $3) returning id`,
    [caseId, advocateId, answered.at]);
  for (const [i, line] of lines.entries()) {
    if (line.status === 'claimed' || line.status === 'unanswered') continue;
    const position = line.status === 'admitted' ? 'admit' : line.status === 'partly_admitted' ? 'admit_part' : 'dispute';
    await db.query(
      `insert into public.response_lines (case_id, response_id, ledger_line_id, position, admitted_cents, reason_code)
       values ($1, $2, $3, $4::public.response_position, $5, $6)`,
      [caseId, response!.id, lineIds[i], position, line.status === 'partly_admitted' ? line.admittedCents : null,
        line.status === 'admitted' ? null : line.status === 'disputed' ? 'never_received' : 'fees_claimed']);
  }
}

async function addSettlement(db: Db, caseId: string, settlement: Settlement, events: CaseEvent[]): Promise<void> {
  const agreed = events.find((e) => e.status === 'settlement_tracking')!.at;
  const total = settlement.instalments.reduce((sum, i) => sum + i.cents, 0);
  const [row] = await db.query<{ id: string }>(
    `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'Paid in instalments.', $2, $3) returning id`,
    [caseId, total, agreed]);
  for (const instalment of settlement.instalments) {
    const due = new Date(Date.parse(agreed) + instalment.dueDays * 86_400_000).toISOString();
    if (!instalment.paid) {
      await db.query(
        `insert into public.instalments (settlement_id, due_at, amount_cents, paid_at) values ($1, $2, $3, null)`,
        [row!.id, due, instalment.cents]);
      continue;
    }
    // A paid instalment is confirmed by an officer (0012): the seed signs in as the officer who confirmed it.
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: OFFICERS.achieng, role: 'authenticated' })]);
    try {
      await db.query(
        `insert into public.instalments (settlement_id, due_at, amount_cents, paid_at) values ($1, $2, $3, $4)`,
        [row!.id, due, instalment.cents, due]);
    } finally {
      await db.query(`select set_config('request.jwt.claims', '', false)`);
    }
  }
}
