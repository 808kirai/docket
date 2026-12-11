// Rebuilds the whole demo database from scratch. Dates come from the rules engine, and status history
// goes through the same checks as the app, so the seed can't hold a case the app couldn't produce.
import { BRIAN_FORM } from '../../web/lib/mandate/seeded-complaint';
import { DEFAULT_ADVOCATE_RESPONSE_DAYS, RULES_VERSION } from '../../web/lib/rules/constants';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import type { Db } from '../lib/db';
import { applyMigrations } from '../lib/migrations';
import { markAsDemo, wipeDemo } from '../lib/reset';
import { addDashboardData } from './dashboard';
import { ADVOCATES, BRIAN_COMPLAINANT_ID, BRIAN_DEPOSIT_CENTS, COMPLAINANTS, HOLIDAYS, PEOPLE } from './data';
import { addDays, assertDemoDate, brianLastDay, brianServedOn, nairobi } from './demo-date';

export interface SeedResult {
  brian: { fileRef: string; trackingPin: string; lastDayToAnswer: string };
  /** How many extra cases the dashboard data added; 0 unless asked for. */
  dashboardCases: number;
}

export interface SeedOptions {
  /** Also add the made-up cases the Commission dashboard shows (seed/dashboard.ts). Off by default. */
  dashboard?: boolean;
}

/**
 * Call it inside a transaction: if anything fails, the old database stays as it was. The people in
 * PEOPLE must already exist in auth.users.
 */
export async function rebuildDemo(db: Db, demoDate: string, options: SeedOptions = {}): Promise<SeedResult> {
  assertDemoDate(demoDate);
  await wipeDemo(db);
  await applyMigrations(db);
  // The seed only runs with DEMO_MODE=true, and only on a demo database: this is the one place that switches
  // the demo clock on (WP11). The skip control needs it, and the database refuses a skip without it.
  await db.query('update public.timer_state set demo_clock_enabled = true');

  await addPeople(db, demoDate);
  const brian = await addBrian(db, demoDate);
  const dashboardCases = options.dashboard ? (await addDashboardData(db, demoDate)).cases : 0;

  await markAsDemo(db);
  return { brian, dashboardCases };
}

async function addPeople(db: Db, demoDate: string): Promise<void> {
  for (const person of Object.values(PEOPLE)) {
    await db.query('insert into public.users (id, role, full_name, preferred_language) values ($1, $2, $3, $4)',
      [person.id, person.role, person.fullName, person.language]);
  }
  for (const { id, person, speaks } of COMPLAINANTS) {
    await db.query('insert into public.complainants (id, created_by, user_id, name, language) values ($1, $2, $2, $3, $4)',
      [id, person.id, person.fullName, speaks]);
  }
  for (const advocate of Object.values(ADVOCATES)) {
    await db.query(
      `insert into public.advocates (id, created_by, full_name, admission_no, firm, on_roll, practising_status,
         verification_source, verified_by_officer_id, verified_at)
       values ($1, $2, $3, $4, $5, true, 'active', 'mock', $2, $6)`,
      [advocate.id, PEOPLE.achieng.id, advocate.fullName, advocate.admissionNo, advocate.firm, nairobi(addDays(demoDate, -13), '11:00')]);
  }
  for (const { date, name } of HOLIDAYS) {
    await db.query(`insert into public.public_holidays (date, name, kind) values ($1, $2, 'fixed')`, [date, name]);
  }
}

/** Brian paid a KSh 45,000 deposit. His advocate's answer was called for at T-10 and hasn't come. */
async function addBrian(db: Db, demoDate: string): Promise<SeedResult['brian']> {
  const officer = PEOPLE.achieng.id;
  const advocate = ADVOCATES.kielelezo;
  const servedOn = brianServedOn(demoDate);
  const lastDay = brianLastDay(demoDate);

  const [created] = await db.query<{ case_id: string; file_ref: string; tracking_pin: string }>(
    `select * from app.insert_case($1, 'sheng', 'web', 'advocate', $2, $3)`,
    [BRIAN_COMPLAINANT_ID, advocate.fullName, nairobi(addDays(demoDate, -14), '10:00')]);
  const { case_id: caseId, file_ref: fileRef, tracking_pin: trackingPin } = created!;

  await db.query(
    `update public.cases set category = 'withheld_funds', advocate_id = $2, assigned_officer_id = $3,
       respondent_linked_to_firm = true, events_date = $4, civil_suit_filed = false where id = $1`,
    [caseId, advocate.id, officer, addDays(demoDate, -90)]);

  // What Brian wrote on the help form. The officer's suggestion request reads its complaint from here.
  await db.query('insert into public.help_forms (case_id, created_by, form) values ($1, $2, $3::jsonb)',
    [caseId, officer, JSON.stringify(BRIAN_FORM)]);

  // No transaction row: Brian gave the amount himself, so this is a manual entry.
  const source = 'manual:complainant';
  await db.query(
    `insert into public.money_movements (case_id, created_by, entered_by, direction, amount_cents, occurred_on, source_ref)
     values ($1, $2, $2, 'client_to_advocate', $3, $4, $5)`,
    [caseId, officer, BRIAN_DEPOSIT_CENTS, addDays(demoDate, -90), source]);
  await db.query(
    `insert into public.ledger_lines (case_id, created_by, description, amount_cents, source_ref) values ($1, $2, 'Deposit', $3, $4)`,
    [caseId, officer, BRIAN_DEPOSIT_CENTS, source]);

  const move = 'select app.apply_transition($1, $2::public.case_status, $3, $4, null, $5::public.case_route, $6, $7)';
  await db.query(move, [caseId, 'preliminary_enquiry', 'officer', officer, null, null, nairobi(addDays(demoDate, -13), '09:00')]);
  await db.query(move, [caseId, 'awaiting_advocate', 'officer', officer, '53_4_cd', RULES_VERSION, nairobi(servedOn, '09:00')]);

  await db.query(
    `insert into public.deadlines (case_id, created_by, kind, starts_on, working_days, last_day, due_at, served_at, rule_ref)
     values ($1, $2, 'advocate_response', $3, $4, $5, $6, $7, 'R03')`,
    [caseId, officer, servedOn, DEFAULT_ADVOCATE_RESPONSE_DAYS.days, lastDay, deadlineExpiresAt(lastDay), nairobi(servedOn, '09:00')]);

  return { fileRef, trackingPin, lastDayToAnswer: lastDay };
}
