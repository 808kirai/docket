-- 0002: the 22 tables of docs/plan.md, "Data model".
--
-- Money is whole cents in bigint columns named *_cents, never above 9007199254740991, the largest
-- whole number JavaScript holds exactly. Times are timestamptz (UTC); `date` columns are Nairobi dates.

-- ---------- people ----------

create table public.users (
  id uuid primary key references auth.users (id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  role public.user_role not null,
  full_name text not null,
  phone text,
  -- Replies are in English or Kiswahili; Sheng is understood but not written (M1).
  preferred_language public.language not null default 'en' check (preferred_language in ('en', 'sw'))
);

create table public.complainants (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  user_id uuid unique references public.users (id), -- null: no login, tracks by reference and PIN
  name text not null,
  id_number_encrypted bytea, -- ciphertext only; the encryption arrives with intake (WP7)
  phone text,
  county text,
  language public.language not null default 'en',
  acting_for_other boolean not null default false, -- R18
  authorisation_doc_id uuid -- references documents, added below
);

create table public.advocates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  user_id uuid unique references public.users (id),
  full_name text not null,
  admission_no text,
  firm text,
  on_roll boolean, -- R15; null: not verified yet
  practising_status public.practising_status not null default 'unknown',
  verification_source public.verification_adapter,
  verified_by_officer_id uuid references public.users (id), -- G1: a named officer
  verified_at timestamptz,
  check ((verified_by_officer_id is null) = (verified_at is null))
);

-- ---------- cases ----------

create table public.cases (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  file_ref text not null unique check (file_ref ~ '^ACC/[0-9]{4}/[0-9]{6}$'),
  tracking_pin_hash text not null,
  status public.case_status not null default 'received', -- changes only through transition_case()
  category text,
  complainant_id uuid not null references public.complainants (id),
  advocate_id uuid references public.advocates (id),
  assigned_officer_id uuid references public.users (id),
  -- Who the complaint is about (R14, R15). Null while unknown: R01 receives every complaint.
  respondent_type public.respondent_type,
  respondent_name text,
  respondent_linked_to_firm boolean,
  events_date date, -- R19: recorded, never used to block or flag
  -- Null until the complainant answers, so "not asked yet" can't pass for "no suit" (R07).
  civil_suit_filed boolean,
  civil_suit_case_no text,
  civil_suit_status text check (civil_suit_status in ('pending', 'withdrawn', 'decided', 'unknown')),
  language public.language not null default 'en',
  channel public.intake_channel not null default 'web',
  check (civil_suit_filed is true or (civil_suit_case_no is null and civil_suit_status is null))
);
create index on public.cases (complainant_id);
create index on public.cases (advocate_id);
create index on public.cases (status);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  uploader_role public.user_role not null,
  type public.document_type,
  detected_type public.document_type,
  confidence numeric(4, 3) check (confidence between 0 and 1),
  storage_path text not null,
  readable boolean,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  unique (id, case_id) -- lets other tables point at a document of the same case only
);
create index on public.documents (case_id, sha256); -- not unique: duplicates are flagged, not refused

alter table public.complainants
  add foreign key (authorisation_doc_id) references public.documents (id);

create table public.verification_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid references public.cases (id),
  advocate_id uuid references public.advocates (id), -- null: no match
  query jsonb not null,
  adapter public.verification_adapter not null,
  result jsonb not null,
  raw_snapshot jsonb,
  officer_confirmed boolean not null default false,
  confirmed_by uuid references public.users (id), -- G1: a named officer
  confirmed_at timestamptz,
  check (officer_confirmed = (confirmed_by is not null)),
  check ((confirmed_by is null) = (confirmed_at is null))
);

create table public.help_forms (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null unique references public.cases (id),
  form jsonb not null default '{}',
  completed_at timestamptz,
  pdf_doc_id uuid,
  foreign key (pdf_doc_id, case_id) references public.documents (id, case_id)
);

-- The status timeline. Written only by create_case() and transition_case(); never edited.
create table public.case_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  from_status public.case_status, -- null: the complaint was received
  to_status public.case_status not null,
  actor_type public.actor_type not null,
  actor_id uuid references public.users (id),
  reason text,
  route public.case_route,
  rules_version text,
  at timestamptz not null default now(),
  check (actor_type in ('system', 'complainant') or actor_id is not null),
  -- G1, R22: a route decision has a named officer and the rules version it was made under.
  check (route is null or (actor_type = 'officer' and actor_id is not null and rules_version is not null))
);
create index on public.case_events (case_id, at);

-- ---------- money ----------

create table public.extracted_transactions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  document_id uuid not null,
  row_no integer not null check (row_no > 0), -- source_ref points here: 'doc:<id>#row:<row_no>'
  receipt_no text,
  -- The Nairobi date of the transaction. Bank statements give a date and no time, and a made-up
  -- midnight would put an invented time into the evidence, so completed_at may stay empty.
  occurred_on date not null,
  completed_at timestamptz,
  details text,
  paid_in_cents bigint check (paid_in_cents between 0 and 9007199254740991),
  withdrawn_cents bigint check (withdrawn_cents between 0 and 9007199254740991),
  balance_cents bigint check (balance_cents between -9007199254740991 and 9007199254740991),
  counterparty text,
  unique (document_id, row_no),
  unique (id, case_id), -- lets other tables point at a row of the same case only
  foreign key (document_id, case_id) references public.documents (id, case_id),
  check (completed_at is null or (completed_at at time zone 'Africa/Nairobi')::date = occurred_on)
);

-- Layer 1, the money trail. The sign comes from the direction, never the amount.
create table public.money_movements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  transaction_id uuid, -- null: manual entry
  direction public.flow_direction not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 9007199254740991),
  occurred_on date not null,
  source_ref text not null,
  entered_by uuid references public.users (id),
  foreign key (transaction_id, case_id) references public.extracted_transactions (id, case_id)
);
create index on public.money_movements (case_id);

-- Layer 2, the claim lines. Only these feed s.53(6B). The checks follow LedgerLine in
-- web/lib/rules/types.ts; a property test compares them with ledgerTotals().
create table public.ledger_lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  transaction_id uuid,
  description text not null,
  amount_cents bigint not null check (amount_cents between 0 and 9007199254740991),
  status public.line_status not null default 'claimed',
  admitted_cents bigint check (admitted_cents >= 0),
  not_admitted_reason text check (not_admitted_reason in
    ('fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other')),
  source_ref text not null,
  unique (id, case_id),
  foreign key (transaction_id, case_id) references public.extracted_transactions (id, case_id),
  constraint ledger_lines_admitted_fits_status check (
    case status
      when 'admitted' then coalesce(admitted_cents, amount_cents) = amount_cents
      when 'partly_admitted' then coalesce(admitted_cents > 0 and admitted_cents < amount_cents, false)
      else coalesce(admitted_cents, 0) = 0
    end
  )
);
create index on public.ledger_lines (case_id);

create table public.advocate_responses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  advocate_id uuid not null references public.advocates (id),
  submitted_at timestamptz not null default now(),
  late boolean not null default false,
  statement text,
  document_ids uuid[] not null default '{}',
  unique (id, case_id)
);
create index on public.advocate_responses (case_id);

create table public.response_lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  response_id uuid not null,
  ledger_line_id uuid not null,
  position public.response_position not null,
  admitted_cents bigint check (admitted_cents between 0 and 9007199254740991),
  reason_code text check (reason_code in
    ('fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other')),
  reason text,
  evidence_doc_id uuid,
  unique (response_id, ledger_line_id),
  -- The answer, the line it answers and its evidence all belong to one case.
  foreign key (response_id, case_id) references public.advocate_responses (id, case_id),
  foreign key (ledger_line_id, case_id) references public.ledger_lines (id, case_id),
  foreign key (evidence_doc_id, case_id) references public.documents (id, case_id),
  check (
    case position
      when 'admit_part' then coalesce(admitted_cents > 0, false)
      when 'dispute' then coalesce(admitted_cents, 0) = 0
      else true
    end
  )
);

-- ---------- deadlines ----------

create table public.deadlines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  kind public.deadline_kind not null,
  starts_on date, -- the day the notice was served (R03) or the order's date (R09)
  working_days integer check (working_days > 0), -- R03: the period the officer set
  last_day date, -- from answerDeadline() or feeNoteDeadline()
  due_at timestamptz not null, -- the expiry instant, from deadlineExpiresAt()
  served_at timestamptz, -- for information only (R09)
  status public.deadline_status not null default 'open',
  rule_ref text,
  -- R09: a deadline expires at 00:00 in Nairobi on the day after its last day.
  check (last_day is null or due_at = ((last_day + 1)::timestamp at time zone 'Africa/Nairobi')),
  -- R03: kept so the answer deadline can be worked out again when a holiday is added.
  check (kind <> 'advocate_response'
    or (starts_on is not null and working_days is not null and last_day is not null))
);
create index on public.deadlines (case_id);
create index on public.deadlines (due_at) where status = 'open';

create table public.public_holidays (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  date date not null unique,
  name text not null,
  kind public.holiday_kind not null,
  gazette_ref text
);

-- ---------- suggestions, reviews, drafts ----------

create table public.ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  kind public.suggestion_kind not null,
  model text not null,
  prompt_hash text not null,
  redacted_input text not null,
  output_json jsonb not null,
  citations jsonb not null default '[]',
  confidence numeric(4, 3) check (confidence between 0 and 1)
);
create index on public.ai_suggestions (case_id);

create table public.review_decisions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  suggestion_id uuid not null references public.ai_suggestions (id),
  officer_id uuid not null references public.users (id),
  action public.review_action not null,
  reason text,
  final_value jsonb,
  check (action <> 'override' or coalesce(reason, '') ~ '\S') -- M8: an override needs a written reason
);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  kind public.draft_kind not null,
  body text not null,
  version integer not null default 1 check (version > 0),
  approved_by_1 uuid references public.users (id),
  approved_by_2 uuid references public.users (id),
  rules_version text,
  status public.draft_status not null default 'draft',
  unique (case_id, kind, version),
  -- Four eyes: two different officers before a draft stops being a draft.
  check (approved_by_2 is null or approved_by_1 is not null),
  check (approved_by_1 <> approved_by_2),
  check (status = 'draft' or (approved_by_1 is not null and approved_by_2 is not null)),
  -- R22: every order records the rules version it was made under.
  check (kind not in ('fee_note_order', 'surrender_order', 'compensation_rec') or rules_version is not null)
);

-- ---------- settlements ----------

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  terms text not null,
  total_cents bigint not null check (total_cents > 0 and total_cents <= 9007199254740991),
  agreed_at timestamptz not null,
  mediator_id uuid references public.users (id)
);

create table public.instalments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  settlement_id uuid not null references public.settlements (id),
  due_at timestamptz not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 9007199254740991),
  paid_at timestamptz,
  proof_doc_id uuid references public.documents (id)
);

-- ---------- messages and audit ----------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  recipient_id uuid references public.users (id),
  channel public.notification_channel not null,
  template text not null,
  sent_at timestamptz,
  status public.notification_status not null default 'queued'
);

-- Append-only, filled by triggers (0003). No foreign keys, so it never blocks or loses a record.
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid, -- null: the server, the seed or a migration
  actor_db_role text not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  entity text not null,
  entity_id uuid not null,
  case_id uuid,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index on public.audit_log (entity, entity_id);
create index on public.audit_log (case_id, at);
