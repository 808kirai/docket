-- 0006: who can read and write what.
--
-- Two locks must both open. A grant says which columns a database role may touch; an RLS policy says
-- which rows. The API uses three roles:
--   anon           not signed in: nothing at all
--   authenticated  signed in: the policies below, by users.role
--   service_role   our own server: skips policies, so the grants are what limit it
-- Nobody may delete or truncate. Complainant and advocate writes arrive with WP7 and WP10.

revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema app from public, anon, authenticated, service_role;
revoke all on all tables in schema app from public, anon, authenticated, service_role;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- functions ----------

grant execute on function public.transition_case to authenticated, service_role;
grant execute on function public.create_case to service_role;
grant execute on function public.check_tracking_pin to service_role;

-- Policies run these as the signed-in user.
grant execute on function app.my_role, app.is_officer, app.is_staff, app.is_my_case, app.is_case_against_me
  to authenticated;

-- ---------- reading ----------

grant select on
  public.users, public.advocates, public.documents, public.verification_records, public.help_forms,
  public.case_events, public.extracted_transactions, public.money_movements, public.ledger_lines,
  public.advocate_responses, public.response_lines, public.deadlines, public.public_holidays,
  public.ai_suggestions, public.review_decisions, public.drafts, public.settlements,
  public.instalments, public.notifications, public.audit_log
to authenticated;

-- Every column except tracking_pin_hash: six digits are easy to guess from a hash.
grant select (
  id, created_at, created_by, file_ref, status, category, complainant_id, advocate_id,
  assigned_officer_id, respondent_type, respondent_name, respondent_linked_to_firm, events_date,
  civil_suit_filed, civil_suit_case_no, civil_suit_status, language, channel
) on public.cases to authenticated;

-- Every column except id_number_encrypted.
grant select (
  id, created_at, created_by, user_id, name, phone, county, language, acting_for_other, authorisation_doc_id
) on public.complainants to authenticated;

create policy read on public.users for select to authenticated
  using (id = (select auth.uid()) or (select app.is_staff()) or (select app.my_role()) = 'admin');
create policy read on public.complainants for select to authenticated
  using (user_id = (select auth.uid()) or (select app.is_staff()));
create policy read on public.advocates for select to authenticated
  using (user_id = (select auth.uid()) or (select app.is_staff()));
create policy read on public.cases for select to authenticated
  using ((select app.is_staff()) or app.is_my_case(id) or app.is_case_against_me(id));
create policy read on public.documents for select to authenticated
  using ((select app.is_staff()) or created_by = (select auth.uid())); -- each party sees what they uploaded
create policy read on public.extracted_transactions for select to authenticated
  using ((select app.is_staff()) or exists (
    select 1 from public.documents d where d.id = document_id and d.created_by = (select auth.uid())));
create policy read on public.verification_records for select to authenticated
  using ((select app.is_staff()));
create policy read on public.help_forms for select to authenticated
  using ((select app.is_staff()) or app.is_my_case(case_id));
create policy read on public.case_events for select to authenticated
  using ((select app.is_staff()));
create policy read on public.money_movements for select to authenticated
  using ((select app.is_staff()) or app.is_my_case(case_id));
create policy read on public.ledger_lines for select to authenticated
  using ((select app.is_staff()) or app.is_my_case(case_id) or app.is_case_against_me(case_id));
create policy read on public.advocate_responses for select to authenticated
  using ((select app.is_staff()) or exists (
    select 1 from public.advocates a where a.id = advocate_id and a.user_id = (select auth.uid())));
create policy read on public.response_lines for select to authenticated
  using ((select app.is_staff()) or exists (
    select 1 from public.advocate_responses r join public.advocates a on a.id = r.advocate_id
    where r.id = response_id and a.user_id = (select auth.uid())));
create policy read on public.deadlines for select to authenticated
  using ((select app.is_staff())
    or (kind in ('advocate_response', 'fee_note_6d') and app.is_case_against_me(case_id)));
create policy read on public.public_holidays for select to authenticated
  using (true);
create policy read on public.ai_suggestions for select to authenticated
  using ((select app.is_staff()));
create policy read on public.review_decisions for select to authenticated
  using ((select app.is_staff()));
create policy read on public.drafts for select to authenticated
  using ((select app.is_staff())); -- WP13 opens issued letters and orders to the parties
create policy read on public.settlements for select to authenticated
  using ((select app.is_staff()) or app.is_my_case(case_id) or app.is_case_against_me(case_id));
create policy read on public.instalments for select to authenticated
  using ((select app.is_staff()) or exists (
    select 1 from public.settlements s where s.id = settlement_id
      and (app.is_my_case(s.case_id) or app.is_case_against_me(s.case_id))));
create policy read on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()) or (select app.is_staff()));
create policy read on public.audit_log for select to authenticated
  using ((select app.my_role()) in ('senior_officer', 'commissioner', 'admin'));

-- ---------- officers writing ----------

-- Left out on purpose: cases.status (transition_case), a line's status and admission (the advocate's
-- answer, WP9 and WP10), and draft approvals and status (WP12).
grant update (category, advocate_id, assigned_officer_id, respondent_type, respondent_name,
  respondent_linked_to_firm, events_date, civil_suit_filed, civil_suit_case_no, civil_suit_status, language)
  on public.cases to authenticated;
grant update (name, phone, county, language, acting_for_other, authorisation_doc_id)
  on public.complainants to authenticated;
grant insert (full_name, admission_no, firm, on_roll, practising_status, verification_source,
    verified_by_officer_id, verified_at),
  update (full_name, admission_no, firm, on_roll, practising_status, verification_source,
    verified_by_officer_id, verified_at)
  on public.advocates to authenticated;
grant insert (case_id, advocate_id, query, adapter, result, raw_snapshot, officer_confirmed, confirmed_by, confirmed_at),
  update (officer_confirmed, confirmed_by, confirmed_at)
  on public.verification_records to authenticated;
grant insert (case_id, uploader_role, type, detected_type, confidence, storage_path, readable, sha256),
  update (type, readable)
  on public.documents to authenticated;
grant insert (case_id, transaction_id, direction, amount_cents, occurred_on, source_ref, entered_by)
  on public.money_movements to authenticated;
grant insert (case_id, transaction_id, description, amount_cents, source_ref),
  update (transaction_id, description, amount_cents, source_ref)
  on public.ledger_lines to authenticated;
grant insert (case_id, kind, starts_on, working_days, last_day, due_at, served_at, rule_ref),
  update (starts_on, working_days, last_day, due_at, served_at, status)
  on public.deadlines to authenticated;
grant insert (suggestion_id, officer_id, action, reason, final_value)
  on public.review_decisions to authenticated;
grant insert (case_id, kind, body, version, rules_version), update (body)
  on public.drafts to authenticated;
grant insert (case_id, terms, total_cents, agreed_at, mediator_id), update (terms, total_cents, agreed_at, mediator_id)
  on public.settlements to authenticated;
grant insert (settlement_id, due_at, amount_cents, paid_at, proof_doc_id), update (due_at, amount_cents, paid_at, proof_doc_id)
  on public.instalments to authenticated;

create policy officer_update on public.cases for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_update on public.complainants for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.advocates for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.advocates for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.verification_records for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.verification_records for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.documents for insert to authenticated
  with check ((select app.my_role()) in ('officer', 'senior_officer') and uploader_role = (select app.my_role()));
create policy officer_update on public.documents for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.money_movements for insert to authenticated
  with check ((select app.is_officer()) and entered_by = (select auth.uid()));
create policy officer_insert on public.ledger_lines for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.ledger_lines for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.deadlines for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.deadlines for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.review_decisions for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_insert on public.drafts for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.drafts for update to authenticated
  using ((select app.is_officer()) and status = 'draft') with check ((select app.is_officer()) and status = 'draft');
create policy officer_insert on public.settlements for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.settlements for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));
create policy officer_insert on public.instalments for insert to authenticated
  with check ((select app.is_officer()));
create policy officer_update on public.instalments for update to authenticated
  using ((select app.is_officer())) with check ((select app.is_officer()));

-- ---------- admin writing ----------

grant insert (date, name, kind, gazette_ref), update (date, name, kind, gazette_ref)
  on public.public_holidays to authenticated;
create policy admin_insert on public.public_holidays for insert to authenticated
  with check ((select app.my_role()) = 'admin');
create policy admin_update on public.public_holidays for update to authenticated
  using ((select app.my_role()) = 'admin') with check ((select app.my_role()) = 'admin');

-- ---------- the server ----------

-- Reads everything. Writes everything except cases.status, the two history tables, and any record
-- that carries an officer's decision.
grant select on all tables in schema public to service_role;
grant insert, update on
  public.users, public.complainants, public.help_forms, public.documents, public.extracted_transactions,
  public.money_movements, public.ledger_lines, public.advocate_responses, public.response_lines,
  public.deadlines, public.public_holidays, public.settlements, public.instalments, public.notifications
to service_role;
grant insert on public.ai_suggestions to service_role;
grant update (category, advocate_id, assigned_officer_id, respondent_type, respondent_name,
  respondent_linked_to_firm, events_date, civil_suit_filed, civil_suit_case_no, civil_suit_status, language)
  on public.cases to service_role;
grant insert (user_id, full_name, admission_no, firm, on_roll, practising_status, verification_source),
  update (user_id, full_name, admission_no, firm, on_roll, practising_status, verification_source)
  on public.advocates to service_role;
grant insert (case_id, advocate_id, query, adapter, result, raw_snapshot)
  on public.verification_records to service_role;
grant insert (case_id, kind, body, version, rules_version, created_by), update (body)
  on public.drafts to service_role;
