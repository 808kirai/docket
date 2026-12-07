-- 0017: an officer confirms an advocate's verification (G1, R15 inputs). The officer's page calls this
-- function and never writes the three verification columns directly. 0008 keeps the server key from setting
-- them, so this function is the only path for the officer's confirmed result.
--
-- The officer is always auth.uid(): no id is passed in. A call with no signed-in officer (the server key,
-- an advocate, a complainant) is refused. The function writes only on_roll, practising_status,
-- verification_source and the officer's name and time on the advocate row. It changes no case status.
-- The audit trigger (0003) records the update with the officer as the actor.

create function public.confirm_advocate_verification(
  p_advocate_id uuid,
  p_on_roll boolean,
  p_practising_status public.practising_status,
  p_verification_source public.verification_adapter
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not app.is_officer() then
    raise exception 'named_officer_only' using errcode = '42501', detail = 'only a signed-in officer confirms a verification';
  end if;
  perform 1 from public.advocates where id = p_advocate_id for update;
  if not found then
    raise exception 'advocate_not_found';
  end if;
  update public.advocates
     set on_roll = p_on_roll,
         practising_status = p_practising_status,
         verification_source = p_verification_source,
         verified_by_officer_id = v_me,
         verified_at = now()
   where id = p_advocate_id;
end $$;

revoke execute on function public.confirm_advocate_verification(uuid, boolean, public.practising_status, public.verification_adapter) from public, anon;
grant execute on function public.confirm_advocate_verification(uuid, boolean, public.practising_status, public.verification_adapter) to authenticated;
