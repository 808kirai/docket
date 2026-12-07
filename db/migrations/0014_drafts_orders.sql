-- 0014: draft orders (WP13).
--  1. drafts.amount_cents: the amount a surrender (6B) or compensation (6) draft orders. Compensation
--     counts toward the cap per complaint, so the amount is stored, not read back from the text. It is
--     required before a surrender or compensation draft can be approved (approve_draft), not on insert.
--  2. approve_draft (0013) checks the cap when a compensation draft becomes approved (R05): the approved
--     compensation drafts on the case, plus this one, may not exceed the cap. Whichever is approved first
--     wins, so the order of approval cannot exceed the cap.
--  3. transition_case refuses order_issued unless an order draft on the case is approved by two different
--     officers (0002 check; this is the move of 0004 line 77, with one guard and no new move).

alter table public.drafts add column amount_cents bigint check (amount_cents is null or amount_cents >= 0);
grant insert (amount_cents) on public.drafts to authenticated;

-- Copies COMPENSATION_CAP_CENTS in web/lib/rules/constants.ts. A test checks that the two agree.
create function app.compensation_cap_cents() returns integer
language sql immutable set search_path = '' as $$ select 10000000 $$;

create or replace function public.approve_draft(p_draft_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_draft public.drafts%rowtype;
  v_already bigint;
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
  if v_draft.kind in ('surrender_order', 'compensation_rec') and v_draft.amount_cents is null then
    raise exception 'amount_required' using detail = 'a surrender or compensation draft carries its amount before approval';
  end if;
  if v_draft.approved_by_1 is null then
    update public.drafts set approved_by_1 = v_me where id = p_draft_id;
    return 'first';
  elsif v_draft.approved_by_2 is null then
    if v_draft.kind = 'compensation_rec' then
      -- Two different compensation drafts can reach their second approval at the same moment. Each locks only
      -- its own row, so without this lock both could read the same total and pass. The case row is locked
      -- first, so the sum is taken after the other approval has committed. transition_case takes no draft
      -- lock, so there is no cycle. One-connection tests cannot show this race; it is a rule, not a test.
      perform 1 from public.cases where id = v_draft.case_id for update;
      select coalesce(sum(d.amount_cents), 0)::bigint into v_already
      from public.drafts d
      where d.case_id = v_draft.case_id and d.kind = 'compensation_rec' and d.status in ('approved', 'issued')
        and d.id <> v_draft.id;
      if v_already + v_draft.amount_cents > app.compensation_cap_cents() then
        raise exception 'R05_CAPPED' using detail = 'the compensation on this complaint would exceed the cap';
      end if;
    end if;
    update public.drafts set approved_by_2 = v_me, status = 'approved' where id = p_draft_id;
    return 'second';
  end if;
  raise exception 'already_fully_approved';
end $$;

create or replace function public.transition_case(
  p_case_id uuid,
  p_to public.case_status,
  p_reason text default null,
  p_route public.case_route default null,
  p_rules_version text default null
) returns public.case_status
language plpgsql security definer set search_path = '' as $$
declare
  v_actor_type public.actor_type;
begin
  if auth.uid() is null then
    if current_setting('role', true) is distinct from 'service_role' then
      raise exception 'actor_not_allowed' using errcode = '42501';
    end if;
    v_actor_type := 'system';
  elsif app.is_officer() then
    v_actor_type := 'officer';
  elsif app.my_role() = 'advocate' then
    if not app.is_case_against_me(p_case_id) then
      raise exception 'case_not_found';
    end if;
    v_actor_type := 'advocate';
  else
    raise exception 'actor_not_allowed' using errcode = '42501';
  end if;

  -- Issuing an order needs an order draft approved by two different officers (plan M8, R22). The guard
  -- applies only to the move from order_drafted; any other move keeps its own refusal (move_not_allowed).
  -- Every order kind on the case: its latest version must be approved by two different officers, and at least
  -- one order must be approved. So an older approved order cannot unlock issue while a newer draft is pending.
  if p_to = 'order_issued' and (select c.status from public.cases c where c.id = p_case_id) = 'order_drafted' and (
    not exists (
      select 1 from public.drafts d
      where d.case_id = p_case_id and d.kind in ('fee_note_order', 'surrender_order', 'compensation_rec')
        and d.status = 'approved' and d.approved_by_1 is not null and d.approved_by_2 is not null
        and d.approved_by_1 <> d.approved_by_2
    )
    or exists (
      select 1 from public.drafts l
      where l.case_id = p_case_id and l.kind in ('fee_note_order', 'surrender_order', 'compensation_rec')
        and l.version = (select max(v.version) from public.drafts v where v.case_id = l.case_id and v.kind = l.kind)
        and not (l.status = 'approved' and l.approved_by_1 is not null and l.approved_by_2 is not null and l.approved_by_1 <> l.approved_by_2)
    )
  ) then
    raise exception 'order_not_approved' using errcode = '42501', detail = 'an order needs approval by two different officers';
  end if;

  return app.apply_transition(p_case_id, p_to, v_actor_type, auth.uid(), p_reason, p_route, p_rules_version, now());
end $$;
