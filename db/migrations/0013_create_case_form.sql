-- 0013: create_case can also store the complaint's Help Form record, in the same transaction (WP7 save).
--
-- Adding a parameter makes a new function, not a replacement, so the old one is dropped first. The name
-- and the grant stay the same: service_role keeps create_case, and the pinned list of callable functions
-- does not change. Callers that pass no form behave as before (p_help_form defaults to null).
--
-- The form is stored as given (jsonb, an object). The web app removes the ID number before it calls this,
-- and encrypts it into complainants.id_number_encrypted. Nothing here screens or refuses a complaint (R01).

drop function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text);

create function public.create_case(
  p_complainant_id uuid,
  p_language public.language default 'en',
  p_channel public.intake_channel default 'web',
  p_respondent_type public.respondent_type default null,
  p_respondent_name text default null,
  p_help_form jsonb default null,
  out case_id uuid, out file_ref text, out tracking_pin text
)
language plpgsql security definer set search_path = '' as $$
begin
  if p_help_form is not null and jsonb_typeof(p_help_form) <> 'object' then
    raise exception 'help_form_not_object';
  end if;

  select r.case_id, r.file_ref, r.tracking_pin
    into create_case.case_id, create_case.file_ref, create_case.tracking_pin
    from app.insert_case(
      p_complainant_id, p_language, p_channel, p_respondent_type, p_respondent_name, now()) as r;

  if p_help_form is not null then
    insert into public.help_forms (case_id, form, completed_at)
    values (create_case.case_id, p_help_form, now());
  end if;
end $$;

-- Same grants as before (0006): the server only.
revoke all on function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_case(uuid, public.language, public.intake_channel, public.respondent_type, text, jsonb)
  to service_role;
