-- 0022: the demo clock's update names its row. Hosted Supabase loads safeupdate on API connections, which refuses an
-- UPDATE or DELETE without a WHERE, inside functions too. timer_state has one row; the update now selects it by its key.
-- Nothing else in the function changes. create or replace keeps the grants; the security settings are restated.
create or replace function public.skip_demo_clock(p_days integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_offset integer;
begin
  if not app.is_officer() then
    raise exception 'actor_not_allowed' using errcode = '42501';
  end if;
  select demo_clock_enabled, demo_offset_days into v_enabled, v_offset from public.timer_state for update;
  if not v_enabled then
    raise exception 'demo_clock_disabled' using errcode = '55000';
  end if;
  if p_days is null or p_days < 1 or v_offset + p_days > 365 then
    raise exception 'demo_clock_days' using errcode = '22023';
  end if;
  update public.timer_state set demo_offset_days = v_offset + p_days, updated_by = auth.uid()
    where id = '00000000-0000-4000-8000-000000000001'
    returning demo_offset_days into v_offset;
  return v_offset;
end $$;
