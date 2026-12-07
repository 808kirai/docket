-- 0015: create_case can also create the complainant and store the complaint's Help Form record (WP7 save),
-- all in one transaction. Numbered after 0013 (approve_draft) and 0014 (drafts), so it merges after both.
--
-- Why a drop: CREATE OR REPLACE cannot change a function's arguments. It would make a second overload with
-- the same name, and then create_case($1) would be ambiguous. So the 0005 signature (5 arguments) is dropped
-- here and the new one created. That is the only signature a database that has run 0005 then 0015 holds.
--
-- Grants: the drop removes them. They are set again exactly as 0006 had them: service_role may execute,
-- nobody else. The pinned callable list (db/tests/schema.test.ts) names create_case for service_role and is
-- unchanged; db/tests/create-case-form.test.ts checks there is exactly one create_case and its grants.
--
-- The complainant: either p_complainant_id (an existing complainant, as before) or p_complainant (a JSON
-- object of the new complainant's fields). With p_complainant, the complainant row and the case are written
-- in this one function, so a failure leaves neither. The ID number arrives already encrypted, as plain hex.
-- Nothing here screens or refuses a complaint (R01).

drop function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text);

create function public.create_case(
  p_complainant_id uuid default null,
  p_language public.language default 'en',
  p_channel public.intake_channel default 'web',
  p_respondent_type public.respondent_type default null,
  p_respondent_name text default null,
  p_help_form jsonb default null,
  p_complainant jsonb default null,
  out case_id uuid, out file_ref text, out tracking_pin text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_complainant uuid := p_complainant_id;
begin
  if p_help_form is not null and jsonb_typeof(p_help_form) <> 'object' then
    raise exception 'help_form_not_object';
  end if;

  if p_complainant is not null then
    if jsonb_typeof(p_complainant) <> 'object' then
      raise exception 'complainant_not_object';
    end if;
    insert into public.complainants
      (name, phone, county, language, acting_for_other, id_number_encrypted)
    values (
      p_complainant->>'name',
      p_complainant->>'phone',
      p_complainant->>'county',
      p_language,
      coalesce((p_complainant->>'acting_for_other')::boolean, false),
      decode(nullif(p_complainant->>'id_number_encrypted', ''), 'hex')
    )
    returning id into v_complainant;
  elsif v_complainant is null then
    raise exception 'complainant_missing';
  end if;

  select r.case_id, r.file_ref, r.tracking_pin
    into create_case.case_id, create_case.file_ref, create_case.tracking_pin
    from app.insert_case(
      v_complainant, p_language, p_channel, p_respondent_type, p_respondent_name, now()) as r;

  if p_help_form is not null then
    insert into public.help_forms (case_id, form, completed_at)
    values (create_case.case_id, p_help_form, now());
  end if;
end $$;

revoke all on function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text, jsonb, jsonb)
  to service_role;
