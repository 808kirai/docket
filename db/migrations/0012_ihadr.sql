-- 0012: settlements, instalments and the reopen on a missed payment (WP16, IHADR).
--
-- * Money is integer cents (instalments.amount_cents). An instalment's due_at is the instant it expires: the
--   00:00 Nairobi of the day after its last day, as every other deadline in this system (R09 convention).
-- * An instalment is missed when it is not paid by due_at + the grace days (APP_SETTINGS.instalmentGraceDays,
--   a product choice, not law). A missed instalment moves a settlement_tracking case to reopened, through
--   transition_case (the system may make that move, 0004). The officer then decides on ledger_review; nothing
--   moves a case to ledger_review by itself.
-- * Payment is confirmed by an officer only. Proof of payment (proof_doc_id) changes nothing on its own. A
--   trigger allows paid_at to be set only by a signed-in officer, records who confirmed it, and never unsets it.
--   Writes by the server key cannot set paid_at: they have no auth.uid().
-- * run_timers is replaced here: it takes the grace days and calls app.reopen_missed_instalments(). The
--   two-argument version from 0009 is dropped; its grant goes with it.

alter table public.instalments add column confirmed_by uuid references public.users (id);

-- Who confirmed a payment is set here, never by the caller. A paid instalment is final. A row made already
-- paid is confirmed the same way as a payment marked later: only an officer may make it.
create function app.confirm_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.paid_at is null then
      new.confirmed_by := null;
      return new;
    end if;
    if auth.uid() is null or not exists (
      select 1 from public.users u where u.id = auth.uid() and u.role::text in ('officer', 'senior_officer')) then
      raise exception 'payment_not_confirmed_by_officer' using errcode = '42501';
    end if;
    new.confirmed_by := auth.uid();
    return new;
  end if;
  if old.paid_at is null and new.paid_at is not null then
    -- No signed-in user (the server key) or no officer role: refused. The role is read from public.users here.
    if auth.uid() is null or not exists (
      select 1 from public.users u where u.id = auth.uid() and u.role::text in ('officer', 'senior_officer')) then
      raise exception 'payment_not_confirmed_by_officer' using errcode = '42501';
    end if;
    new.confirmed_by := auth.uid();
  elsif old.paid_at is not null and new.paid_at is distinct from old.paid_at then
    raise exception 'paid_instalment_is_final' using errcode = '22023';
  else
    new.confirmed_by := old.confirmed_by;
  end if;
  return new;
end $$;

create trigger confirm_payment before insert or update on public.instalments
  for each row execute function app.confirm_payment();

-- The missed-instalment reopen. Only a case still in settlement_tracking is looked at, so it runs once per
-- case: the first run moves it, and every later run finds it reopened. Each case is its own block: a case that
-- fails is counted in errors and rolled back alone, and the others still reopen. Counts only come back.
create function app.reopen_missed_instalments(p_now timestamptz, p_grace_days integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_reopened integer := 0;
  v_errors integer := 0;
  v_user uuid;
begin
  if p_grace_days is null or p_grace_days < 0 then
    raise exception 'grace_days_invalid' using errcode = '22023';
  end if;
  for c in
    select cs.id, cs.complainant_id, cs.assigned_officer_id from public.cases cs
    where cs.status = 'settlement_tracking' and exists (
      select 1 from public.settlements s join public.instalments i on i.settlement_id = s.id
      where s.case_id = cs.id and i.paid_at is null and i.due_at + make_interval(days => p_grace_days) <= p_now)
    order by cs.id
    for update of cs skip locked
  loop
    begin
      perform public.transition_case(c.id, 'reopened');
      select user_id into v_user from public.complainants where id = c.complainant_id;
      if v_user is not null then
        insert into public.notifications (case_id, recipient_id, channel, template)
          values (c.id, v_user, 'sms', 'instalment_missed');
      end if;
      if c.assigned_officer_id is not null then
        insert into public.notifications (case_id, recipient_id, channel, template)
          values (c.id, c.assigned_officer_id, 'web', 'instalment_missed');
      end if;
      v_reopened := v_reopened + 1;
    exception when others then
      v_errors := v_errors + 1;
    end;
  end loop;
  return jsonb_build_object('reopened', v_reopened, 'errors', v_errors);
end $$;

-- The only change to run_timers: it takes the grace days (see the header).
drop function public.run_timers(numeric[], timestamptz);

create function public.run_timers(p_reminder_fractions numeric[], p_now timestamptz default null,
                                       p_instalment_grace_days integer default 0)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, app.clock_now());
  v_fractions numeric[];
  v_pending numeric[];
  v_latest numeric;
  v_skip boolean;
  v_start timestamptz;
  v_window interval;
  v_fraction numeric;
  v_event uuid;
  v_event2 uuid;
  v_officer uuid;
  v_advocate_user uuid;
  v_sent integer := 0;
  v_skipped integer := 0;
  v_overdue integer := 0;
  v_fee integer := 0;
  v_errors integer := 0;
  v_saved integer[];
  v_reopened jsonb;
  d public.deadlines;
  c public.cases;
begin
  if p_reminder_fractions is null
     or exists (select 1 from unnest(p_reminder_fractions) as f where f is null or f <= 0 or f >= 1) then
    raise exception 'reminder_fractions_invalid' using errcode = '22023';
  end if;
  select coalesce(array_agg(f order by f), '{}') into v_fractions
    from (select distinct trim_scale(f) as f from unnest(p_reminder_fractions) as f) as s;

  -- Nobody can add a holiday until this transaction ends, and the holidays that exist must be the ones the
  -- last finished recompute used. Otherwise a deadline could be marked overdue before a new holiday moved it.
  lock table public.public_holidays in share mode;
  if app.holiday_hash() is distinct from (select holiday_set_hash from public.timer_state) then
    raise exception 'recompute_needed' using errcode = '55000';
  end if;

  -- Missed instalments (R21 and WP16): a settlement case that missed one goes to reopened. Once per case:
  -- the status moves once, and the notices are written in the same transaction.
  v_reopened := app.reopen_missed_instalments(v_now, p_instalment_grace_days);
  v_errors := v_errors + (v_reopened->>'errors')::integer;

  for d in
    select * from public.deadlines
    where status = 'open' and kind in ('advocate_response', 'fee_note_6d')
    order by due_at, id
    for update skip locked
  loop
    begin -- one deadline at a time: if it fails, only it is rolled back (and its counts with it)
      v_saved := array[v_sent, v_skipped, v_overdue, v_fee];
      if d.kind = 'advocate_response' then
        -- A reply may be racing this run: only a case still waiting for the advocate can become overdue.
        select * into c from public.cases where id = d.case_id for update skip locked;
        if not found or c.status <> 'awaiting_advocate' then
          continue;
        end if;

        v_start := (d.starts_on::timestamp at time zone 'Africa/Nairobi');
        v_window := d.due_at - v_start;
        v_pending := '{}';
        foreach v_fraction in array v_fractions loop
          if v_start + v_window * v_fraction::double precision <= v_now
             and not exists (select 1 from public.timer_events e
                             where e.deadline_id = d.id and e.kind = 'reminder' and e.key = v_fraction::text) then
            v_pending := v_pending || v_fraction;
          end if;
        end loop;

        if cardinality(v_pending) > 0 then
          v_latest := v_pending[cardinality(v_pending)];
          select a.user_id into v_advocate_user from public.advocates a where a.id = c.advocate_id;
          foreach v_fraction in array v_pending loop
            v_skip := v_now >= d.due_at or v_fraction <> v_latest;
            insert into public.timer_events (case_id, deadline_id, kind, key, skipped, fired_at)
              values (d.case_id, d.id, 'reminder', v_fraction::text, v_skip, v_now)
              on conflict do nothing returning id into v_event;
            if v_event is not null then
              if v_skip then
                v_skipped := v_skipped + 1;
              else
                insert into public.notifications (case_id, recipient_id, channel, template, timer_event_id)
                  values (d.case_id, v_advocate_user, 'sms', 'reminder_' || round(v_fraction * 100)::integer::text, v_event);
                v_sent := v_sent + 1;
              end if;
            end if;
            v_event := null;
          end loop;
        end if;

        if v_now >= d.due_at then
          insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
            values (d.case_id, d.id, 'overdue', '', v_now)
            on conflict do nothing returning id into v_event;
          if v_event is not null then
            update public.deadlines set status = 'overdue' where id = d.id;
            perform public.transition_case(d.case_id, 'overdue');
            insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
              values (d.case_id, d.id, 'suggest_investigate', '', v_now)
              on conflict do nothing returning id into v_event2;
            if c.assigned_officer_id is not null then
              insert into public.notifications (case_id, recipient_id, channel, template, timer_event_id)
                values (d.case_id, c.assigned_officer_id, 'web', 'case_overdue', v_event);
            end if;
            v_overdue := v_overdue + 1;
          end if;
          v_event := null;
          v_event2 := null;
        end if;

      elsif d.kind = 'fee_note_6d' and v_now >= d.due_at then
        insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
          values (d.case_id, d.id, 'suggest_assess_fee', '', v_now)
          on conflict do nothing returning id into v_event;
        if v_event is not null then
          update public.deadlines set status = 'overdue' where id = d.id;
          select assigned_officer_id into v_officer from public.cases where id = d.case_id;
          if v_officer is not null then
            insert into public.notifications (case_id, recipient_id, channel, template, timer_event_id)
              values (d.case_id, v_officer, 'web', 'fee_note_expired', v_event);
          end if;
          v_fee := v_fee + 1;
        end if;
        v_event := null;
      end if;
    exception when others then
      v_sent := v_saved[1];
      v_skipped := v_saved[2];
      v_overdue := v_saved[3];
      v_fee := v_saved[4];
      v_errors := v_errors + 1;
      v_event := null;
      v_event2 := null;
    end;
  end loop;

  return jsonb_strip_nulls(jsonb_build_object(
    'reminders_sent', v_sent, 'reminders_skipped', v_skipped, 'overdue', v_overdue,
    -- 'reopened' is left out when no case reopened, so a run with nothing to do reports what it always did.
    'fee_suggestions', v_fee, 'errors', v_errors, 'reopened', nullif((v_reopened->>'reopened')::integer, 0)));
end $$;

grant execute on function public.run_timers(numeric[], timestamptz, integer) to service_role;
