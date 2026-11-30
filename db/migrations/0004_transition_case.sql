-- 0004: case status. transition_case() is the only way to change it (R21).
--
-- The moves, routes and reason length copy web/lib/rules/constants.ts, which stays the source of
-- truth: tests/parity.test.ts fails if they differ.

-- ---------- who is calling ----------

create function app.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select u.role from public.users u where u.id = auth.uid()
$$;

create function app.is_officer() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in ('officer', 'senior_officer'), false)
$$;

-- Commission staff who read case files. An admin manages accounts and holidays, not cases.
create function app.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in ('officer', 'senior_officer', 'commissioner'), false)
$$;

create function app.is_my_case(p_case_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cases c join public.complainants p on p.id = c.complainant_id
    where c.id = p_case_id and p.user_id = auth.uid()
  )
$$;

-- The advocate sees a case only once their answer has been called for.
create function app.is_case_against_me(p_case_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cases c join public.advocates a on a.id = c.advocate_id
    where c.id = p_case_id and a.user_id = auth.uid()
      and exists (select 1 from public.case_events e
                  where e.case_id = c.id and e.to_status = 'awaiting_advocate')
  )
$$;

-- ---------- the rules ----------

-- Every allowed move and who may make it. 'system' is the server: the timers, and the portal acting
-- for an advocate. Routes and orders are always an officer's (G1).
create function app.status_moves()
returns table (from_status public.case_status, to_status public.case_status, allowed_actors public.actor_type[])
language sql immutable set search_path = '' as $$
  values
    ('received'::public.case_status, 'preliminary_enquiry'::public.case_status, '{officer}'::public.actor_type[]),
    ('received', 'redirected_out_of_scope', '{officer}'),
    ('preliminary_enquiry', 'awaiting_advocate', '{officer}'),
    ('preliminary_enquiry', 'rejected_no_substance', '{officer}'),
    ('preliminary_enquiry', 'advised_to_court', '{officer}'),
    ('preliminary_enquiry', 'referred_tribunal', '{officer}'),
    ('preliminary_enquiry', 'ihadr', '{officer}'),
    ('preliminary_enquiry', 'redirected_out_of_scope', '{officer}'),
    ('awaiting_advocate', 'advocate_responded', '{advocate,system}'),
    ('awaiting_advocate', 'overdue', '{system}'),
    ('overdue', 'advocate_responded', '{advocate,system}'),
    ('overdue', 'escalated', '{officer}'),
    ('advocate_responded', 'ledger_review', '{officer}'),
    ('escalated', 'ledger_review', '{officer}'),
    ('ledger_review', 'ihadr', '{officer}'),
    ('ledger_review', 'order_drafted', '{officer}'),
    ('ledger_review', 'investigation', '{officer}'),
    ('ledger_review', 'referred_tribunal', '{officer}'),
    ('investigation', 'order_drafted', '{officer}'),
    ('investigation', 'referred_tribunal', '{officer}'),
    ('investigation', 'ledger_review', '{officer}'),
    ('investigation', 'rejected_no_substance', '{officer}'),
    ('investigation', 'advised_to_court', '{officer}'),
    ('ihadr', 'settlement_tracking', '{officer}'),
    ('ihadr', 'ledger_review', '{officer}'),
    ('ihadr', 'awaiting_advocate', '{officer}'),
    ('order_drafted', 'order_issued', '{officer}'),
    ('order_drafted', 'ledger_review', '{officer}'),
    ('order_issued', 'closed_recovered', '{officer}'),
    ('order_issued', 'reopened', '{officer}'),
    ('settlement_tracking', 'closed_recovered', '{officer}'),
    ('settlement_tracking', 'reopened', '{officer,system}'),
    ('reopened', 'ledger_review', '{officer}')
$$;

-- R02: where each route may be chosen, the status it leads to, and whether it needs a reason.
create function app.route_moves()
returns table (route public.case_route, from_status public.case_status, to_status public.case_status, needs_reason boolean)
language sql immutable set search_path = '' as $$
  values
    ('53_4_a'::public.case_route, 'preliminary_enquiry'::public.case_status, 'rejected_no_substance'::public.case_status, true),
    ('53_4_a', 'investigation', 'rejected_no_substance', true),
    ('53_4_b', 'preliminary_enquiry', 'referred_tribunal', true),
    ('53_4_b', 'ledger_review', 'referred_tribunal', true),
    ('53_4_b', 'investigation', 'referred_tribunal', true),
    ('53_4_cd', 'preliminary_enquiry', 'awaiting_advocate', false),
    ('53_4_cd', 'ihadr', 'awaiting_advocate', false),
    ('53_4_e', 'preliminary_enquiry', 'advised_to_court', true),
    ('53_4_e', 'investigation', 'advised_to_court', true),
    ('53_5_ihadr', 'preliminary_enquiry', 'ihadr', false),
    ('53_5_ihadr', 'ledger_review', 'ihadr', false),
    ('out_of_scope_other_body', 'received', 'redirected_out_of_scope', true),
    ('out_of_scope_other_body', 'preliminary_enquiry', 'redirected_out_of_scope', true),
    ('redirect_not_advocate', 'received', 'redirected_out_of_scope', true),
    ('redirect_not_advocate', 'preliminary_enquiry', 'redirected_out_of_scope', true)
$$;

create function app.min_reason_length() returns integer
language sql immutable set search_path = '' as $$ select 10 $$;

-- Strips the same characters as JavaScript's trim(), so both sides measure a reason alike.
create function app.trimmed(p_text text) returns text
language sql immutable set search_path = '' as $$
  select btrim(coalesce(p_text, ''),
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
$$;

-- The length JavaScript's .length gives: UTF-16 units, so an emoji counts as two. The rules engine
-- measures a reason that way, and the database has to agree.
create function app.utf16_length(p_text text) returns integer
language sql immutable set search_path = '' as $$
  select char_length(p_text) + char_length(regexp_replace(p_text, '[^𐀀-􏿿]', '', 'g'))
$$;

-- ---------- the lock on cases.status ----------

-- A change passes only inside app.apply_transition(), which runs as the owner of schema app and
-- names the case it is moving. An API role fails the first test, whatever it sets.
create function app.lock_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'received' then
      raise exception 'status_locked' using errcode = '42501', detail = 'a new case starts as received';
    end if;
  elsif new.status is distinct from old.status and not (
    current_user = (select pg_catalog.pg_get_userbyid(nspowner) from pg_catalog.pg_namespace where nspname = 'app')
    and coalesce(current_setting('app.moving_case', true), '') = new.id::text
  ) then
    raise exception 'status_locked' using errcode = '42501',
      detail = 'case status changes only through transition_case()';
  end if;
  return new;
end $$;

create trigger lock_status before insert or update on public.cases
  for each row execute function app.lock_status();

-- ---------- moving a case ----------

-- The checks and the move itself. Not callable through the API: transition_case() works out who the
-- actor is. The seed calls it directly to build a history with past dates.
--
-- Errors carry a code for the app to translate. The R02_* codes are the rules engine's RuleCodes.
create function app.apply_transition(
  p_case_id uuid, p_to public.case_status, p_actor_type public.actor_type, p_actor_id uuid,
  p_reason text, p_route public.case_route, p_rules_version text, p_at timestamptz
) returns public.case_status
language plpgsql set search_path = '' as $$
declare
  v_from public.case_status;
  v_allowed_actors public.actor_type[];
  v_needs_reason boolean;
begin
  -- The row lock makes simultaneous moves wait their turn; the second one sees the new status.
  select c.status into v_from from public.cases c where c.id = p_case_id for update;
  if not found then
    raise exception 'case_not_found';
  end if;

  select m.allowed_actors into v_allowed_actors
  from app.status_moves() m where m.from_status = v_from and m.to_status = p_to;
  if not found then
    raise exception 'move_not_allowed' using detail = format('%s -> %s is not an allowed move', v_from, p_to);
  end if;

  if exists (select 1 from app.route_moves() r where r.from_status = v_from and r.to_status = p_to) then
    if p_actor_type <> 'officer' or p_actor_id is null then
      raise exception 'R02_OFFICER_REQUIRED' using errcode = '42501';
    end if;
    if p_route is null then
      raise exception 'route_required' using detail = format('%s -> %s is a route decision', v_from, p_to);
    end if;
    select r.needs_reason into v_needs_reason
    from app.route_moves() r where r.route = p_route and r.from_status = v_from and r.to_status = p_to;
    if not found then
      raise exception 'route_mismatch' using detail = format('route %s does not lead from %s to %s', p_route, v_from, p_to);
    end if;
    if v_needs_reason and app.utf16_length(app.trimmed(p_reason)) < app.min_reason_length() then
      raise exception 'R02_REASON_REQUIRED';
    end if;
    if app.trimmed(p_rules_version) = '' then
      raise exception 'rules_version_required' using detail = 'R22: a route decision records its rules version';
    end if;
  elsif p_route is not null then
    raise exception 'route_not_allowed' using detail = format('%s -> %s is not a route decision', v_from, p_to);
  end if;

  if not (p_actor_type = any (v_allowed_actors)) then
    raise exception 'actor_not_allowed' using errcode = '42501',
      detail = format('%s may not move a case from %s to %s', p_actor_type, v_from, p_to);
  end if;

  perform set_config('app.moving_case', p_case_id::text, true);
  update public.cases set status = p_to where id = p_case_id;
  perform set_config('app.moving_case', '', true);

  insert into public.case_events
    (case_id, from_status, to_status, actor_type, actor_id, reason, route, rules_version, at)
  values
    (p_case_id, v_from, p_to, p_actor_type, p_actor_id, nullif(app.trimmed(p_reason), ''), p_route, p_rules_version, p_at);
  return p_to;
end $$;

-- What the app calls. The actor comes from the session and can't be passed in.
create function public.transition_case(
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
    -- The role this request runs as. Unlike current_user, it isn't changed by security definer.
    if current_setting('role', true) is distinct from 'service_role' then
      raise exception 'actor_not_allowed' using errcode = '42501';
    end if;
    v_actor_type := 'system';
  elsif app.is_officer() then
    v_actor_type := 'officer';
  elsif app.my_role() = 'advocate' then
    if not app.is_case_against_me(p_case_id) then
      raise exception 'case_not_found'; -- same answer whether or not the case exists
    end if;
    v_actor_type := 'advocate';
  else
    raise exception 'actor_not_allowed' using errcode = '42501';
  end if;

  return app.apply_transition(p_case_id, p_to, v_actor_type, auth.uid(), p_reason, p_route, p_rules_version, now());
end $$;

-- ---------- named officers ----------

-- G1: an officer's name goes on a record only from that officer's own session. The server, and one
-- officer acting for another, are refused. Arguments: the columns to guard.
create function app.named_officer_only() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  col text;
  new_id uuid;
  old_id uuid;
begin
  if coalesce(current_setting('role', true), '') not in ('anon', 'authenticated', 'service_role') then
    return new; -- migrations and the seed
  end if;
  foreach col in array tg_argv loop
    new_id := (to_jsonb(new) ->> col)::uuid;
    old_id := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> col)::uuid end;
    if new_id is not null and new_id is distinct from old_id
       and (new_id is distinct from auth.uid() or not app.is_officer()) then
      raise exception 'named_officer_only' using errcode = '42501',
        detail = format('%s must be the officer who is signed in', col);
    end if;
  end loop;
  return new;
end $$;

create trigger named_officer_only before insert or update on public.advocates
  for each row execute function app.named_officer_only('verified_by_officer_id');
create trigger named_officer_only before insert or update on public.verification_records
  for each row execute function app.named_officer_only('confirmed_by');
create trigger named_officer_only before insert or update on public.review_decisions
  for each row execute function app.named_officer_only('officer_id');
create trigger named_officer_only before insert or update on public.drafts
  for each row execute function app.named_officer_only('approved_by_1', 'approved_by_2');
