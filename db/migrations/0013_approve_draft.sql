-- 0013: four eyes on a draft (plan M8). An officer approves a draft through this function and never
-- writes the approver columns directly (0006 grants the signed-in role the draft body only).
-- The first approval sets approved_by_1; a second, different officer sets approved_by_2 and the draft
-- becomes approved in the same statement. The approver is always auth.uid(): no id is passed in.
-- The row is locked, so two officers approving at once cannot both be first. The update runs as the
-- function owner, and the audit trigger (0003) records the change with the officer as actor.

create function public.approve_draft(p_draft_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_draft public.drafts%rowtype;
begin
  if v_me is null or not app.is_officer() then
    raise exception 'named_officer_only' using errcode = '42501', detail = 'only a signed-in officer approves a draft';
  end if;
  select * into v_draft from public.drafts where id = p_draft_id for update;
  if not found then
    raise exception 'draft_not_found';
  end if;
  if v_draft.status <> 'draft' then
    raise exception 'not_a_draft' using detail = format('a draft that is %s cannot be approved', v_draft.status);
  end if;
  if v_draft.approved_by_1 = v_me or v_draft.approved_by_2 = v_me then
    raise exception 'already_approved_by_you' using errcode = '23514';
  end if;
  if v_draft.approved_by_1 is null then
    update public.drafts set approved_by_1 = v_me where id = p_draft_id;
    return 'first';
  elsif v_draft.approved_by_2 is null then
    update public.drafts set approved_by_2 = v_me, status = 'approved' where id = p_draft_id;
    return 'second';
  end if;
  raise exception 'already_fully_approved';
end $$;

revoke execute on function public.approve_draft(uuid) from public;
grant execute on function public.approve_draft(uuid) to authenticated;
