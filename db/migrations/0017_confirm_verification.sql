-- 0017: an officer confirms an advocate's verification (G1, R15 inputs). One call does both writes in one
-- transaction: the advocate's verification columns (when an advocate is matched) and the verification_records
-- row. If the record cannot be written, the advocate update is rolled back with it.
--
-- The officer is always auth.uid(): no id is passed in. A call with no signed-in officer (the server key,
-- an advocate, a complainant) is refused. The function changes no case status. The audit trigger (0003)
-- records each write with the officer as the actor.
--
-- Why a function and not the officer's REST session: the server sets the officer and the time in the same
-- statement as the result, and the REST client has no PATCH. The officer's own session still holds column
-- grants on these advocate columns (0006); this migration does not revoke them, so this function is the path
-- the app uses, not the only path the database allows.

create function public.confirm_advocate_verification(
  p_case_id uuid,
  p_advocate_id uuid,
  p_on_roll boolean,
  p_practising_status public.practising_status,
  p_verification_source public.verification_adapter,
  p_query jsonb,
  p_adapter public.verification_adapter,
  p_result jsonb,
  p_raw_snapshot jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not app.is_officer() then
    raise exception 'named_officer_only' using errcode = '42501', detail = 'only a signed-in officer confirms a verification';
  end if;
  if p_advocate_id is not null then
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
  end if;
  insert into public.verification_records (case_id, advocate_id, query, adapter, result, raw_snapshot, officer_confirmed, confirmed_by, confirmed_at)
  values (p_case_id, p_advocate_id, p_query, p_adapter, p_result, p_raw_snapshot, true, v_me, now());
end $$;

revoke execute on function public.confirm_advocate_verification(uuid, uuid, boolean, public.practising_status, public.verification_adapter, jsonb, public.verification_adapter, jsonb, jsonb) from public, anon;
grant execute on function public.confirm_advocate_verification(uuid, uuid, boolean, public.practising_status, public.verification_adapter, jsonb, public.verification_adapter, jsonb, jsonb) to authenticated;
