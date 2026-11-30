-- 0005: every complaint becomes a case with a file reference and a tracking PIN (R01), including
-- ones that look out of scope. Nothing here screens or refuses a complaint.

create table app.file_ref_counters (
  year integer primary key,
  last_no integer not null
);

-- ACC/2026/000123: the year is the Nairobi year, the number restarts at 1 each year.
create function app.next_file_ref(p_at timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  v_year integer := extract(year from p_at at time zone 'Africa/Nairobi');
  v_no integer;
begin
  insert into app.file_ref_counters as c (year, last_no) values (v_year, 1)
  on conflict (year) do update set last_no = c.last_no + 1
  returning c.last_no into v_no;
  return format('ACC/%s/%s', v_year, lpad(v_no::text, 6, '0'));
end $$;

-- Six random digits. Only the hash is stored; the PIN itself is returned once and never again.
create function app.new_tracking_pin() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_bytes bytea := extensions.gen_random_bytes(6);
  v_number bigint := 0;
begin
  for i in 0..5 loop
    v_number := v_number * 256 + get_byte(v_bytes, i);
  end loop;
  return lpad((v_number % 1000000)::text, 6, '0');
end $$;

-- Not callable through the API. The seed calls it directly to create cases with past dates.
create function app.insert_case(
  p_complainant_id uuid, p_language public.language, p_channel public.intake_channel,
  p_respondent_type public.respondent_type, p_respondent_name text, p_at timestamptz,
  out case_id uuid, out file_ref text, out tracking_pin text
)
language plpgsql set search_path = '' as $$
declare
  v_user_id uuid;
begin
  select p.user_id into v_user_id from public.complainants p where p.id = p_complainant_id;
  if not found then
    raise exception 'complainant_not_found';
  end if;

  file_ref := app.next_file_ref(p_at);
  tracking_pin := app.new_tracking_pin();
  insert into public.cases
    (created_at, created_by, file_ref, tracking_pin_hash, complainant_id, language, channel, respondent_type, respondent_name)
  values
    (p_at, v_user_id, file_ref, extensions.crypt(tracking_pin, extensions.gen_salt('bf', 8)),
     p_complainant_id, p_language, p_channel, p_respondent_type, p_respondent_name)
  returning id into case_id;

  insert into public.case_events (case_id, from_status, to_status, actor_type, actor_id, at)
  values (insert_case.case_id, null, 'received', 'complainant', v_user_id, p_at);
end $$;

-- What intake calls, from the server. The respondent may still be unknown (R01).
create function public.create_case(
  p_complainant_id uuid,
  p_language public.language default 'en',
  p_channel public.intake_channel default 'web',
  p_respondent_type public.respondent_type default null,
  p_respondent_name text default null,
  out case_id uuid, out file_ref text, out tracking_pin text
)
language sql security definer set search_path = '' as $$
  select * from app.insert_case(
    p_complainant_id, p_language, p_channel, p_respondent_type, p_respondent_name, now())
$$;

-- The case for a reference and PIN, or null. A wrong reference takes as long as a wrong PIN, so the
-- answer time doesn't reveal which references exist. Limiting attempts is the caller's job (WP15).
create function public.check_tracking_pin(p_file_ref text, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hash text;
begin
  select c.id, c.tracking_pin_hash into v_id, v_hash from public.cases c where c.file_ref = p_file_ref;
  v_hash := coalesce(v_hash, extensions.gen_salt('bf', 8));
  if extensions.crypt(coalesce(p_pin, ''), v_hash) = v_hash then
    return v_id;
  end if;
  return null;
end $$;
