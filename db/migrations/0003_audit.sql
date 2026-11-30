-- 0003: the audit log. Every insert, update and delete on every table is recorded. Neither audit_log
-- nor case_events can be edited afterwards, by any role.

-- Personal or free-text columns, kept out of the audit log. The log still shows that they changed.
create function app.masked_columns(table_name text) returns text[]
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
    else '{}'
  end)::text[]
$$;

create function app.record_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  new_row jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  any_row jsonb := coalesce(new_row, old_row);
  changed boolean;
  col text;
begin
  foreach col in array app.masked_columns(tg_table_name) loop
    changed := tg_op = 'UPDATE' and old_row -> col is distinct from new_row -> col;
    if old_row ->> col is not null then
      old_row := jsonb_set(old_row, array[col], '"[masked]"');
    end if;
    if changed then
      new_row := jsonb_set(new_row, array[col], '"[masked, changed]"');
    elsif new_row ->> col is not null then
      new_row := jsonb_set(new_row, array[col], '"[masked]"');
    end if;
  end loop;

  insert into public.audit_log (actor_id, actor_db_role, action, entity, entity_id, case_id, before, after)
  values (
    auth.uid(),
    -- The role this request runs as. Unlike current_user, it isn't changed by security definer.
    coalesce(nullif(current_setting('role', true), 'none'), session_user),
    lower(tg_op), tg_table_name, (any_row ->> 'id')::uuid,
    case when tg_table_name = 'cases' then (any_row ->> 'id')::uuid else (any_row ->> 'case_id')::uuid end,
    old_row, new_row
  );
  return null;
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'audit_log' loop
    execute format(
      'create trigger record_audit after insert or update or delete on public.%I
         for each row execute function app.record_audit()', t);
  end loop;
end $$;

create function app.refuse_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'append_only' using errcode = '42501', detail = format('%s can only be added to', tg_table_name);
end $$;

create trigger append_only before update or delete on public.audit_log
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.audit_log
  for each statement execute function app.refuse_change();
create trigger append_only before update or delete on public.case_events
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.case_events
  for each statement execute function app.refuse_change();
