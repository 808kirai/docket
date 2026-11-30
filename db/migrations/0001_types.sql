-- 0001: schemas, default privileges and enums.
--
-- `public` is served by the Supabase API. `app` is private: no API role may use it.
-- Enums live in `public` because the API casts arguments to them by name.

revoke all on schema app from public, anon, authenticated, service_role;
create extension if not exists pgcrypto with schema extensions;

-- Nothing is readable or callable unless a migration grants it, table by table. This also covers
-- the tables and functions that later migrations add.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges revoke execute on functions from public;

create type public.user_role as enum
  ('complainant', 'officer', 'senior_officer', 'commissioner', 'advocate', 'admin');

-- Who made a status move. There is no 'ai' value: AI can't be an actor (G1).
create type public.actor_type as enum ('officer', 'advocate', 'complainant', 'system');

create type public.language as enum ('en', 'sw', 'sheng');
create type public.intake_channel as enum ('web', 'voice');

-- The next three mirror web/lib/rules (tests/parity.test.ts keeps the first two equal).
create type public.case_status as enum (
  'received', 'preliminary_enquiry', 'redirected_out_of_scope', 'rejected_no_substance',
  'advised_to_court', 'referred_tribunal', 'awaiting_advocate', 'advocate_responded',
  'overdue', 'escalated', 'ledger_review', 'ihadr', 'investigation', 'order_drafted',
  'order_issued', 'settlement_tracking', 'closed_recovered', 'reopened'
);
create type public.case_route as enum (
  '53_4_a', '53_4_b', '53_4_cd', '53_4_e', '53_5_ihadr',
  'out_of_scope_other_body', 'redirect_not_advocate'
);
create type public.respondent_type as enum (
  'advocate', 'firm', 'firm_employee', 'judge', 'magistrate', 'court_staff', 'state_counsel'
);

create type public.practising_status as enum ('active', 'inactive', 'unknown');
create type public.verification_adapter as enum ('mock', 'lsk_manual', 'judiciary_manual');
create type public.document_type as enum (
  'id', 'mpesa_statement', 'bank_statement', 'letter', 'sale_agreement', 'title', 'receipt',
  'authorisation_letter', 'other'
);
create type public.flow_direction as enum (
  'client_to_advocate', 'third_party_to_advocate', 'advocate_to_client', 'advocate_to_third_party'
);
create type public.line_status as enum ('claimed', 'admitted', 'partly_admitted', 'disputed', 'unanswered');
create type public.response_position as enum ('admit', 'admit_part', 'dispute');
create type public.deadline_kind as enum ('advocate_response', 'fee_note_6d', 'instalment', 'reminder');
create type public.deadline_status as enum ('open', 'met', 'overdue', 'cancelled');
create type public.suggestion_kind as enum ('route', 'checklist', 'summary', 'draft');
create type public.review_action as enum ('accept', 'edit', 'override');
create type public.draft_kind as enum (
  'call_for_answer', 'fee_note_order', 'surrender_order', 'compensation_rec', 'referral', 'summary'
);
create type public.draft_status as enum ('draft', 'approved', 'issued');
create type public.holiday_kind as enum ('fixed', 'substitute', 'gazetted');
create type public.notification_channel as enum ('sms', 'ussd', 'web', 'email');
create type public.notification_status as enum ('queued', 'sent', 'failed');
