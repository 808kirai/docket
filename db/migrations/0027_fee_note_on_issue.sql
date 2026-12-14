-- 0027: issuing a fee-note order makes its fee-note deadline (R09), in the same transaction as the move to
-- order_issued. Before this, no fee-note deadline was made in the live app, so run_timers never suggested
-- "the Commission may assess the fee".
--
-- R09 (docs/legal-rules.md v1.6): "the date of the order" is the date the case moves to order_issued. That date is
-- the Nairobi date of app.clock_now(), so the demo clock is followed. 14 days from it (app.fee_note_days), rolled
-- past excluded days (app.initial_last_day, 0025). served_at stays empty: it is for information only.
--
-- public.transition_case is replaced with the same signature, so its grants stay. The body is 0014's, with two
-- additions only: a move to order_issued takes the holidays share lock first (the lock order of run_timers, 0009
-- and 0012: public_holidays -> case row), and once the case is order_issued, app.add_fee_note_deadline runs.
-- The demo seed moves cases with app.apply_transition directly, so it makes no deadline here.

-- Makes the R09 deadline for a case that has just been issued. Nothing unless the case has an approved (or issued)
-- fee_note_order draft, and nothing when an open fee-note deadline already exists (issuing again adds no second one).
create function app.add_fee_note_deadline(p_case_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_order_date date;
  v_last_day date;
begin
  if not exists (select 1 from public.drafts d
                 where d.case_id = p_case_id and d.kind = 'fee_note_order' and d.status in ('approved', 'issued')) then
    return;
  end if;
  if exists (select 1 from public.deadlines d
             where d.case_id = p_case_id and d.kind = 'fee_note_6d' and d.status = 'open') then
    return;
  end if;
  v_order_date := (app.clock_now() at time zone 'Africa/Nairobi')::date;
  v_last_day := app.initial_last_day('fee_note_6d', v_order_date, null);
  insert into public.deadlines (case_id, kind, starts_on, last_day, due_at, served_at, rule_ref)
  values (p_case_id, 'fee_note_6d', v_order_date, v_last_day,
          ((v_last_day + 1)::timestamp at time zone 'Africa/Nairobi'), null, 'R09');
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
  v_status public.case_status;
begin
  -- R09 (0027): the fee-note deadline counts the holidays, so nobody may add one until this move commits. Taken
  -- before any row lock, in the order run_timers uses.
  if p_to = 'order_issued' then
    lock table public.public_holidays in share mode;
  end if;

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

  v_status := app.apply_transition(p_case_id, p_to, v_actor_type, auth.uid(), p_reason, p_route, p_rules_version, now());
  -- R09: the order is issued now, so its fee-note deadline starts today (0027).
  if v_status = 'order_issued' then
    perform app.add_fee_note_deadline(p_case_id);
  end if;
  return v_status;
end $$;
