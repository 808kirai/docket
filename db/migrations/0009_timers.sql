-- 0009: timers (WP11): reminders, overdue answers, fee-note suggestions, the demo clock.
--
-- What it adds, and why each part is built the way it is:
-- * public.timer_events: one row for each thing a timer did or suggested. UNIQUE (deadline_id, kind, key)
--   is what makes an event happen once: a run inserts the event first, and does the effect (a queued
--   notification, a status change) only if that insert took a row, in the same transaction. A second or a
--   concurrent run finds the row and does nothing. It is also what the officer's screen reads for the
--   suggestions "investigate under s.53(4)(d)" (R03) and "the Commission may assess the fee" (R09).
-- * public.timer_state: one row. The demo clock (enabled only by the demo seed, an offset in days that an
--   officer can only move forward), and the marker that the holiday recompute has finished for the
--   holiday set that exists now (R03: a new holiday can only move an open answer deadline later).
-- * public.run_timers(): the whole scan in one transaction. It takes its reminder fractions as an
--   argument, so no product timing is written in SQL (they live in web/lib/config/app-settings.ts).
-- * public.move_deadline(): moves an open answer deadline later, never earlier. The working-day sum itself
--   is answerDeadline() in web/lib/rules, called by web/lib/timers: there is no second copy of it here.
-- * Status moves go through public.transition_case(). The timer can only make a case overdue (the only
--   move the system may make here); overdue -> escalated -> ledger_review stay the officer's.

-- A deadline of its own case only: the unique pair lets timer_events point at it (README, rule 3).
alter table public.deadlines add constraint deadlines_id_case_id_key unique (id, case_id);

create type public.timer_event_kind as enum (
  'reminder', 'overdue', 'suggest_investigate', 'suggest_assess_fee', 'deadline_moved'
);

create table public.timer_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  case_id uuid not null references public.cases (id),
  deadline_id uuid not null,
  kind public.timer_event_kind not null,
  -- What makes this event this one: a reminder's fraction ('0.5'), a moved deadline's new last day, else ''.
  key text not null default '',
  -- A reminder that was passed over: a later one went instead, or the deadline had already expired.
  skipped boolean not null default false,
  fired_at timestamptz not null, -- the clock time the run used, the demo clock included
  unique (deadline_id, kind, key),
  unique (id, case_id),
  foreign key (deadline_id, case_id) references public.deadlines (id, case_id),
  check (not skipped or kind = 'reminder')
);
create index on public.timer_events (case_id);

-- A notification made by a timer says which event it came from. One notification per event and template.
alter table public.notifications add column timer_event_id uuid;
alter table public.notifications
  add foreign key (timer_event_id, case_id) references public.timer_events (id, case_id);
create unique index notifications_timer_event_template_key on public.notifications (timer_event_id, template)
  where timer_event_id is not null;

create table public.timer_state (
  id uuid primary key default '00000000-0000-4000-8000-000000000001'
    check (id = '00000000-0000-4000-8000-000000000001'), -- one row only
  created_at timestamptz not null default now(),
  -- The demo clock. Only the demo seed turns it on; an officer can only move it forward.
  demo_clock_enabled boolean not null default false,
  demo_offset_days integer not null default 0 check (demo_offset_days between 0 and 365),
  updated_by uuid references public.users (id),
  -- The holiday set the last finished recompute used (see run_timers).
  holiday_set_hash text,
  recomputed_at timestamptz
);
insert into public.timer_state default values;

-- ---------- the clock ----------

-- The one place that says what time it is for deadlines: now, plus the demo offset when it is on.
create function app.clock_now() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select now() + make_interval(days => case when demo_clock_enabled then demo_offset_days else 0 end)
  from public.timer_state
$$;

-- An officer moves the demo clock forward. Every skip is in the audit log (the update is audited).
create function public.skip_demo_clock(p_days integer) returns integer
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
    returning demo_offset_days into v_offset;
  return v_offset;
end $$;

-- ---------- holidays ----------

-- A fingerprint of the holidays that exist now. Both sides compute it here, so nothing else has to agree with it.
create function app.holiday_hash() returns text
language sql stable security definer set search_path = '' as $$
  select md5(coalesce(string_agg(date::text, ',' order by date), '')) from public.public_holidays
$$;

-- The recompute calls this once it has worked out every open answer deadline against `p_holidays`.
-- run_timers refuses to run unless the holidays that exist now are the ones recorded here, so a
-- deadline is never marked overdue on holidays that were not yet counted (a holiday added meanwhile, or
-- a recompute that failed half way).
create function public.finish_holiday_recompute(p_holidays date[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text := md5(coalesce((select string_agg(d::text, ',' order by d)
                               from (select distinct d from unnest(p_holidays) as d where d is not null) as s), ''));
begin
  update public.timer_state set holiday_set_hash = v_hash, recomputed_at = now()
    where holiday_set_hash is distinct from v_hash;
end $$;

-- When a deadline can no longer be moved by a new holiday. R03: a holiday added once the case is already
-- overdue changes nothing. The rules do not say whether "overdue" means the deadline's status or the clock
-- (R09 defines overdue as now >= expiry), so this is the one place that decides, and it is open for the
-- project owner to confirm. Today: only the status. An open deadline whose time has just passed, and that no
-- run has marked yet, still moves, so a holiday that lands just before a run cannot let that run mark the
-- case overdue early. To count the clock as well, make this `d.status <> 'open' or p_now >= d.due_at` in a
-- new migration, and change the test marked "boundary" in db/tests/timers.test.ts.
create function app.deadline_is_frozen(d public.deadlines, p_now timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select d.status <> 'open'
$$;

-- R03: when a holiday is added after a notice is served, the deadline is worked out again and can only
-- move later; the advocate is told the new date. Returns true when it moved.
create function public.move_deadline(p_deadline_id uuid, p_new_last_day date, p_now timestamptz default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, app.clock_now());
  d public.deadlines;
  v_event uuid;
  v_advocate_user uuid;
begin
  if p_new_last_day is null then
    raise exception 'deadline_day_required' using errcode = '22023';
  end if;
  select * into d from public.deadlines where id = p_deadline_id for update;
  if not found or d.kind <> 'advocate_response' or app.deadline_is_frozen(d, v_now) then
    return false;
  end if;
  if p_new_last_day < d.last_day then
    raise exception 'deadline_only_moves_later' using errcode = '22023';
  end if;
  if p_new_last_day = d.last_day then
    return false;
  end if;

  -- The same expiry as the check on public.deadlines: 00:00 in Nairobi the day after the last day.
  update public.deadlines set last_day = p_new_last_day, due_at = ((p_new_last_day + 1)::timestamp at time zone 'Africa/Nairobi')
    where id = d.id;

  insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
    values (d.case_id, d.id, 'deadline_moved', p_new_last_day::text, v_now)
    on conflict do nothing returning id into v_event;
  if v_event is not null then
    select a.user_id into v_advocate_user
      from public.cases c join public.advocates a on a.id = c.advocate_id where c.id = d.case_id;
    insert into public.notifications (case_id, recipient_id, channel, template, timer_event_id)
      values (d.case_id, v_advocate_user, 'sms', 'deadline_moved', v_event);
  end if;
  return true;
end $$;

-- ---------- the scan ----------

-- Run by the server (the hourly job, and the demo skip). Everything it does is once only: see the top.
--   advocate_response, case still awaiting_advocate:
--     reminders at p_reminder_fractions of the window (calendar time from 00:00 Nairobi on starts_on to due_at).
--       A reminder goes on the first run at or after its time, while the deadline has not expired. If one run
--       passes two or more, only the latest is queued and the earlier ones are recorded as skipped; after expiry
--       they are all recorded as skipped.
--     at or after due_at: the deadline becomes overdue, the case becomes overdue (through transition_case),
--       the officer is told, and "investigate under s.53(4)(d)" is suggested (R03). Silence never becomes an
--       admission, and moving on to escalated is the officer's.
--   fee_note_6d, at or after due_at: the deadline becomes overdue and "the Commission may assess the fee" is
--     suggested to the officer (R09). Nothing is decided.
-- Counts only come back: no name, number or text.
create function public.run_timers(p_reminder_fractions numeric[], p_now timestamptz default null)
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

  return jsonb_build_object(
    'reminders_sent', v_sent, 'reminders_skipped', v_skipped, 'overdue', v_overdue,
    'fee_suggestions', v_fee, 'errors', v_errors);
end $$;

-- ---------- who can do what ----------

alter table public.timer_events enable row level security;
alter table public.timer_state enable row level security;
create policy read on public.timer_events for select to authenticated using ((select app.is_staff()));
create policy read on public.timer_state for select to authenticated using ((select app.is_staff()));
grant select on public.timer_events, public.timer_state to authenticated, service_role;

-- Written only by the functions above, and never changed afterwards.
create trigger append_only before update or delete on public.timer_events
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.timer_events
  for each statement execute function app.refuse_change();

create trigger record_audit after insert or update or delete on public.timer_events
  for each row execute function app.record_audit();
create trigger record_audit after insert or update or delete on public.timer_state
  for each row execute function app.record_audit();

grant execute on function public.run_timers(numeric[], timestamptz) to service_role;
grant execute on function public.move_deadline(uuid, date, timestamptz) to service_role;
grant execute on function public.finish_holiday_recompute(date[]) to service_role;
grant execute on function public.skip_demo_clock(integer) to authenticated;
