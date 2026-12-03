-- 0011: the advocate's magic-link portal (WP10, issue #10).
--
-- An advocate has no account. They open a link, answer every line of the claim once, and the answer
-- reaches the case through submit_advocate_response(). What this adds, and why each part is built so:
--
-- * public.advocate_links: one row per link. The link's token is 32 random bytes that only the web
--   server ever sees; the table keeps HMAC-SHA256(MAGIC_LINK_SECRET, token) as hex and nothing else
--   (token_hash is also kept out of the audit log). A link is for ONE case and ONE advocate. When the
--   expiry is, is decided by the web server from APP_SETTINGS.magicLinkTtlHours and passed in; no
--   product timing is written in SQL. A link expires by real time (now), not the demo clock, so the
--   demo's skip-ahead does not kill a link. Issuing a link revokes the older ones for that case.
--   Only used_at, response_id, submission_id and revoked_at ever change, once, from null.
-- * public.response_documents: the extra documents an answer cites. The answer, the document and this
--   row belong to one case (composite foreign keys), so an answer cannot cite another case's document.
--   This replaces the unprotected advocate_responses.document_ids array. That column is dropped here, but
--   only if every row's array is empty: the migration refuses rather than lose data.
-- * public.submit_advocate_response(): the whole answer in ONE transaction, so a half-written answer
--   never uses up the link. Only the server key may call it.
--
-- Opening a link is only ever a read: nothing here changes on a GET, so a mail scanner that opens the
-- link does not use it up.
--
-- Silence is never an admission (R03, R07). Every line still open (claimed or unanswered) has to be
-- answered in the one submit, so nothing arrives half answered. A line nobody answers stays what it is;
-- WP11's job marks it unanswered, and only an answer can admit anything.
--
-- The status moves through public.transition_case(), as the system actor: an advocate has no account to
-- put on the event. The event's reason says which link it came through ('advocate_link:<link id>'), never
-- the token.
--
-- LOCK ORDER. run_timers() (0009) takes: public_holidays (share, only that function) -> deadline row ->
-- case row, and both of its row locks are "skip locked". submit_advocate_response() takes
-- link row -> deadline row -> case row -> the open ledger lines, in that order, always. No code takes a
-- link row while holding a deadline or a case row, and nothing here takes the holidays. So the two can
-- never wait on each other in a circle: if the timer holds the deadline first, the submit waits for it to
-- commit and then sees the case overdue (a late answer); if the submit holds it first, the timer skips
-- that deadline for this run. db/tests/advocate-portal.test.ts runs both orders on a real server. Any new
-- code that locks a deadline and a case must keep this order.
--
-- When the answer is late (the Commission's own deadline: now >= due_at, or the timer already marked the
-- case or deadline overdue), the answer is accepted and advocate_responses.late is true. The deadline row
-- then shows 'overdue' (set here if the timer has not got to it yet) and is never 'met'; a timely answer
-- sets it 'met'.

-- ---------- the links ----------

-- The unprotected array goes, but only while it is empty everywhere (nothing can be lost silently).
do $$
begin
  if exists (select 1 from public.advocate_responses where cardinality(document_ids) > 0) then
    raise exception 'document_ids_not_empty' using detail = 'advocate_responses.document_ids holds data; move it first';
  end if;
end $$;
alter table public.advocate_responses drop column document_ids;

create table public.advocate_links (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id), -- null when the server issues it
  case_id uuid not null references public.cases (id),
  advocate_id uuid not null references public.advocates (id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  response_id uuid,
  submission_id uuid, -- the page's own id for this submit: sending it again returns the same answer
  revoked_at timestamptz,
  foreign key (response_id, case_id) references public.advocate_responses (id, case_id),
  check (expires_at > created_at),
  check ((used_at is null) = (response_id is null) and (used_at is null) = (submission_id is null))
);
create index on public.advocate_links (case_id);

create table public.response_documents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  case_id uuid not null references public.cases (id),
  response_id uuid not null,
  document_id uuid not null,
  unique (response_id, document_id),
  foreign key (response_id, case_id) references public.advocate_responses (id, case_id),
  foreign key (document_id, case_id) references public.documents (id, case_id)
);
create index on public.response_documents (case_id);

alter table public.advocate_links enable row level security;
alter table public.response_documents enable row level security;

-- Who is allowed to write what: the audit log sees every insert and update.
create trigger record_audit after insert or update or delete on public.advocate_links
  for each row execute function app.record_audit();
create trigger record_audit after insert or update or delete on public.response_documents
  for each row execute function app.record_audit();

-- A link row is never deleted, and apart from the four columns below it never changes. Each of those
-- goes from null to a value once.
create function app.guard_advocate_link() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - '{used_at,response_id,submission_id,revoked_at}'::text[])
     is distinct from (to_jsonb(old) - '{used_at,response_id,submission_id,revoked_at}'::text[])
     or (old.used_at is not null and (new.used_at, new.response_id, new.submission_id)
                                     is distinct from (old.used_at, old.response_id, old.submission_id))
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'append_only' using errcode = '42501', detail = 'a link can only be used or revoked, once';
  end if;
  return new;
end $$;
create trigger guard before update on public.advocate_links
  for each row execute function app.guard_advocate_link();
create trigger append_only before delete on public.advocate_links
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.advocate_links
  for each statement execute function app.refuse_change();
create trigger append_only before update or delete on public.response_documents
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.response_documents
  for each statement execute function app.refuse_change();

-- A link is for the case's own advocate: not another advocate, not another case.
create function app.check_new_advocate_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cases c where c.id = new.case_id and c.advocate_id = new.advocate_id) then
    raise exception 'link_advocate_mismatch' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger check_new before insert on public.advocate_links
  for each row execute function app.check_new_advocate_link();

-- A new link replaces the older ones for the case.
create function app.revoke_older_advocate_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.advocate_links set revoked_at = now()
  where case_id = new.case_id and id <> new.id and used_at is null and revoked_at is null;
  return null;
end $$;
create trigger revoke_older after insert on public.advocate_links
  for each row execute function app.revoke_older_advocate_links();

-- The audit log keeps the hash out, as it does for every secret.
create or replace function app.masked_columns(table_name text) returns text[]
language sql immutable set search_path = '' as $$
  select (case table_name
    when 'users' then '{full_name,phone}'
    when 'complainants' then '{name,id_number_encrypted,phone,county}'
    when 'advocates' then '{full_name,admission_no,firm}'
    when 'verification_records' then '{query,result,raw_snapshot}'
    when 'cases' then '{tracking_pin_hash,respondent_name,civil_suit_case_no}'
    when 'case_events' then '{reason}' -- an officer's written reason can name people
    when 'help_forms' then '{form}'
    when 'documents' then '{storage_path}'
    when 'extracted_transactions' then '{receipt_no,details,counterparty}'
    when 'ledger_lines' then '{description}'
    when 'advocate_responses' then '{statement}'
    when 'response_lines' then '{reason}'
    when 'ai_suggestions' then '{redacted_input,output_json,citations}'
    when 'review_decisions' then '{final_value}'
    when 'drafts' then '{body}'
    when 'settlements' then '{terms}'
    when 'advocate_links' then '{token_hash}'
    else '{}'
  end)::text[]
$$;

-- ---------- who can read and write ----------

-- Staff read both tables. Nobody else does: the advocate reaches their own case through the server.
create policy read on public.advocate_links for select to authenticated using ((select app.is_staff()));
create policy read on public.response_documents for select to authenticated using ((select app.is_staff()));
grant select on public.advocate_links, public.response_documents to authenticated;

-- The server issues a link (the trigger above checks it and revokes the older ones) and reads them back.
-- It never changes one directly: submit_advocate_response() marks a link used.
grant select on public.advocate_links, public.response_documents to service_role;
grant insert (case_id, advocate_id, token_hash, expires_at) on public.advocate_links to service_role;

-- ---------- the answer ----------

create function app.is_uuid(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
$$;

-- Errors carry a bare code for the web server to translate:
--   link_unknown, link_revoked, link_used, link_expired   the link cannot be used
--   case_not_open        the case cannot take this answer (see the table below)
--   nothing_to_answer    no line is open
--   lines_mismatch       the lines sent are not exactly the lines still open
--   bad_answer           an answer that does not fit its line
--   evidence_unknown     a document that is not this advocate's upload to this case
-- p_lines: [{ledger_line_id, position, admitted_cents, reason_code, reason, evidence_doc_id}, ...]
-- Returns {response_id, late, replayed}. Sending the same p_submission_id again after the link was used
-- by that submit returns the same answer with replayed = true and writes nothing.
create function public.submit_advocate_response(
  p_token_hash text, p_submission_id uuid, p_statement text, p_lines jsonb, p_document_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.advocate_links;
  c public.cases;
  d public.deadlines;
  v_now timestamptz := app.clock_now();
  v_late boolean;
  v_response uuid;
  v_statement text := nullif(btrim(coalesce(p_statement, '')), '');
  v_documents uuid[] := coalesce(p_document_ids, '{}');
  v_open uuid[];
  v_given uuid[];
  v_evidence uuid[];
  v_line jsonb;
  l public.ledger_lines;
  v_position text;
  v_cents bigint;
  v_code text;
  v_reason text;
  v_evidence_doc uuid;
  v_stored_only boolean;
begin
  if p_submission_id is null or p_token_hash is null or p_lines is null then
    raise exception 'bad_answer';
  end if;

  -- 1. the link (first lock)
  select * into k from public.advocate_links where token_hash = p_token_hash for update;
  if not found then
    raise exception 'link_unknown';
  end if;
  if k.used_at is not null then
    if k.submission_id = p_submission_id then
      return jsonb_build_object('response_id', k.response_id, 'replayed', true,
        'late', (select r.late from public.advocate_responses r where r.id = k.response_id));
    end if;
    raise exception 'link_used';
  end if;
  if k.revoked_at is not null then
    raise exception 'link_revoked';
  end if;
  if now() >= k.expires_at then
    raise exception 'link_expired';
  end if;

  -- 2. the deadline, then 3. the case (the order run_timers uses)
  select * into d from public.deadlines
    where case_id = k.case_id and kind = 'advocate_response' and status in ('open', 'overdue')
    order by created_at desc, id desc limit 1
    for update;
  select * into c from public.cases where id = k.case_id for update;
  if c.advocate_id is distinct from k.advocate_id then
    raise exception 'link_revoked'; -- the case has another advocate now
  end if;
  -- R03 (rules v1.4): an answer that arrives after the case has moved past overdue is stored, marked
  -- late and shown to the officer. The status does not change and no ledger line changes.
  -- Decision for each of the 18 statuses (an assumption until the user confirms it):
  --   open         awaiting_advocate, overdue                         answer accepted
  --   stored late  escalated, ledger_review, investigation, ihadr,     answer accepted and stored late,
  --                order_drafted, order_issued, settlement_tracking,   only if the case has an overdue
  --                referred_tribunal, advised_to_court,                event (it moved past overdue);
  --                closed_recovered, reopened, rejected_no_substance   otherwise case_not_open
  --   refused      received, preliminary_enquiry, advocate_responded    case_not_open
  --                (already answered), redirected_out_of_scope
  --                (cannot follow an overdue: only from received or preliminary)
  if c.status in ('awaiting_advocate', 'overdue') then
    v_stored_only := false;
  elsif c.status in ('escalated', 'ledger_review', 'investigation', 'ihadr', 'order_drafted',
                     'order_issued', 'settlement_tracking', 'referred_tribunal', 'advised_to_court',
                     'closed_recovered', 'reopened', 'rejected_no_substance')
        and exists (select 1 from public.case_events e where e.case_id = c.id and e.to_status = 'overdue') then
    v_stored_only := true;
  else
    raise exception 'case_not_open';
  end if;

  -- 4. the lines that are still open, and the ones sent
  perform 1 from public.ledger_lines x
    where x.case_id = c.id and x.status in ('claimed', 'unanswered') order by x.id for update;
  select coalesce(array_agg(x.id order by x.id), '{}') into v_open from public.ledger_lines x
    where x.case_id = c.id and x.status in ('claimed', 'unanswered');
  if cardinality(v_open) = 0 then
    raise exception 'nothing_to_answer';
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'bad_answer';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e
             where jsonb_typeof(e) <> 'object' or not app.is_uuid(e ->> 'ledger_line_id')
                or (e ->> 'evidence_doc_id' is not null and not app.is_uuid(e ->> 'evidence_doc_id'))) then
    raise exception 'bad_answer';
  end if;
  select coalesce(array_agg((e ->> 'ledger_line_id')::uuid order by (e ->> 'ledger_line_id')::uuid), '{}')
    into v_given from jsonb_array_elements(p_lines) e;
  if v_given is distinct from v_open then
    raise exception 'lines_mismatch'; -- a line missing, repeated, unknown, or another case's
  end if;

  -- 5. the documents: this advocate's own uploads to this case
  select coalesce(array_agg(distinct x), '{}') into v_evidence from (
    select unnest(v_documents) as x
    union select (e ->> 'evidence_doc_id')::uuid
      from jsonb_array_elements(p_lines) e where e ->> 'evidence_doc_id' is not null
  ) s where x is not null;
  if (select count(*) from public.documents x
      where x.id = any (v_evidence) and x.case_id = c.id and x.uploader_role = 'advocate')
     <> cardinality(v_evidence) then
    raise exception 'evidence_unknown';
  end if;
  if v_statement is not null and char_length(v_statement) > 20000 then
    raise exception 'bad_answer';
  end if;

  -- 6. late: the Commission's deadline has passed, or the timer already said so
  v_late := v_stored_only
            or c.status = 'overdue'
            or (d.id is not null and (d.status = 'overdue' or v_now >= d.due_at));

  insert into public.advocate_responses (case_id, advocate_id, submitted_at, late, statement)
    values (c.id, k.advocate_id, v_now, v_late, v_statement)
    returning id into v_response;

  -- 7. each line: the answer, and the ledger line it settles
  for v_line in select e from jsonb_array_elements(p_lines) e loop
    select * into l from public.ledger_lines x where x.id = (v_line ->> 'ledger_line_id')::uuid;
    v_position := v_line ->> 'position';
    v_code := v_line ->> 'reason_code';
    v_reason := nullif(btrim(coalesce(v_line ->> 'reason', '')), '');
    v_evidence_doc := (v_line ->> 'evidence_doc_id')::uuid;
    if v_line ->> 'admitted_cents' is not null and (
         jsonb_typeof(v_line -> 'admitted_cents') <> 'number' or v_line ->> 'admitted_cents' !~ '^[0-9]{1,16}$') then
      raise exception 'bad_answer';
    end if;
    v_cents := (v_line ->> 'admitted_cents')::bigint;
    if v_position is null or v_position not in ('admit', 'admit_part', 'dispute')
       or (v_code is not null and v_code not in
           ('fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other'))
       or (v_reason is not null and char_length(v_reason) > 5000) then
      raise exception 'bad_answer';
    end if;
    -- The same three answers as web/lib/ledger applyAnswer(); tests/advocate-portal.test.ts compares them.
    if v_position = 'admit' then
      if (v_cents is not null and v_cents <> l.amount_cents) or v_code is not null or v_reason is not null then
        raise exception 'bad_answer';
      end if;
      v_cents := l.amount_cents;
    elsif v_position = 'admit_part' then
      if v_cents is null or v_cents <= 0 or v_cents >= l.amount_cents then
        raise exception 'bad_answer';
      end if;
    else
      if coalesce(v_cents, 0) <> 0 then
        raise exception 'bad_answer';
      end if;
      v_cents := 0;
    end if;

    insert into public.response_lines
      (case_id, response_id, ledger_line_id, position, admitted_cents, reason_code, reason, evidence_doc_id)
    values
      (c.id, v_response, l.id, v_position::public.response_position,
       case when v_position = 'admit' then null else v_cents end, v_code, v_reason, v_evidence_doc);

    -- A stored-only answer (after the case moved on) changes no ledger line; an officer reviews it first.
    if not v_stored_only then
      update public.ledger_lines set
        status = case v_position when 'admit' then 'admitted' when 'admit_part' then 'partly_admitted'
                                 else 'disputed' end::public.line_status,
        admitted_cents = v_cents,
        not_admitted_reason = case when v_position = 'admit' then null else v_code end
      where id = l.id;
    end if;
  end loop;

  insert into public.response_documents (case_id, response_id, document_id)
    select c.id, v_response, x from unnest(v_documents) as x where x is not null group by x;

  -- 8. the deadline shows what happened (a stored-only answer leaves it as the timer left it)
  if d.id is not null and d.status = 'open' and not v_stored_only then
    update public.deadlines set status = case when v_late then 'overdue' else 'met' end::public.deadline_status
      where id = d.id;
  end if;

  update public.advocate_links set used_at = now(), response_id = v_response, submission_id = p_submission_id
    where id = k.id;

  -- 9. the status, through the one door; the reason names the link, never the token.
  -- A stored-only answer makes no status change (R03, rules v1.4).
  if not v_stored_only then
    perform public.transition_case(c.id, 'advocate_responded', 'advocate_link:' || k.id::text);
  end if;

  return jsonb_build_object('response_id', v_response, 'late', v_late, 'replayed', false);
end $$;

grant execute on function public.submit_advocate_response(text, uuid, text, jsonb, uuid[]) to service_role;
