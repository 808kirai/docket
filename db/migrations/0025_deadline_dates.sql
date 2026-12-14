-- 0025: the first last day of a new deadline, worked out in the database (R03, R09).
--
-- The live app had no way to make a deadline: only the demo seed inserted them. 0026 (call for an answer, R03)
-- and 0027 (a fee-note order is issued, R09) insert one in the same transaction as the status move, so the sums
-- must run here. They are SQL ports of the pure TS rules, nothing more:
--   app.answer_last_day_with    answerDeadline()   web/lib/rules/index.ts
--   app.fee_note_last_day_with  feeNoteDeadline()  web/lib/rules/index.ts
--   app.counting_holidays       countingDates()    web/lib/timers/schedule.ts
--   app.initial_last_day        firstLastDay()     web/lib/timers/schedule.ts (the recomputeDeadline fixpoint)
-- db/tests/deadline-dates.test.ts checks that each SQL function and its TS twin agree on random inputs.
-- Schema app: nothing here is granted to any API role.

-- Copies FEE_NOTE_DAYS in web/lib/rules/constants.ts (R09). A test checks that the two agree.
create function app.fee_note_days() returns integer
language sql immutable set search_path = '' as $$ select 14 $$;

-- Copies SATURDAY_IS_EXCLUDED in web/lib/rules/constants.ts (Cap. 2 s.57(b), R09). A test checks that the two agree.
create function app.saturday_is_excluded() returns boolean
language sql immutable set search_path = '' as $$ select true $$;

-- countingDates(): the holiday dates that count against a deadline whose last day is p_last_day. Fixed and
-- substitute holidays always count; a gazetted one counts when it was announced on or before p_last_day. A gazetted
-- holiday with no announcement date does not count (an officer checks it).
create function app.counting_holidays(p_last_day date) returns date[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(h.date order by h.date), '{}'::date[])
  from public.public_holidays h
  where h.kind <> 'gazetted' or (h.announced_on is not null and h.announced_on <= p_last_day)
$$;

-- answerDeadline(): p_working_days working days after p_starts_on. The start day does not count; Saturdays,
-- Sundays and the given holidays are skipped.
create function app.answer_last_day_with(p_starts_on date, p_working_days integer, p_holidays date[])
returns date
language plpgsql immutable set search_path = '' as $$
declare
  v_day date := p_starts_on;
  v_counted integer := 0;
begin
  if p_starts_on is null or p_working_days is null or p_working_days < 1 then
    raise exception 'working_days_invalid' using errcode = '22023';
  end if;
  while v_counted < p_working_days loop
    v_day := v_day + 1;
    if extract(isodow from v_day) < 6 and not (v_day = any (coalesce(p_holidays, '{}'::date[]))) then
      v_counted := v_counted + 1;
    end if;
  end loop;
  return v_day;
end $$;

-- feeNoteDeadline(): the order day does not count, so the period ends app.fee_note_days() days later; a period that
-- ends on a Sunday, a holiday, or a Saturday while app.saturday_is_excluded(), runs to the next day that is none.
create function app.fee_note_last_day_with(p_order_date date, p_holidays date[])
returns date
language plpgsql immutable set search_path = '' as $$
declare
  v_day date;
begin
  if p_order_date is null then
    raise exception 'order_date_required' using errcode = '22023';
  end if;
  v_day := p_order_date + app.fee_note_days();
  while extract(isodow from v_day) = 7
        or (app.saturday_is_excluded() and extract(isodow from v_day) = 6)
        or v_day = any (coalesce(p_holidays, '{}'::date[])) loop
    v_day := v_day + 1;
  end loop;
  return v_day;
end $$;

-- firstLastDay(): the last day of a new deadline. Start from the last day with no holidays, then work it out
-- again with the holidays that count against it, until it stops moving (recomputeDeadline). For an answer any
-- counting holiday can move it; for a fee note only a counting holiday on the last day does.
create function app.initial_last_day(p_kind public.deadline_kind, p_starts_on date, p_working_days integer)
returns date
language plpgsql stable set search_path = '' as $$
declare
  v_last date;
  v_worked date;
  v_counting date[];
begin
  if p_kind = 'advocate_response' then
    v_last := app.answer_last_day_with(p_starts_on, p_working_days, '{}'::date[]);
  elsif p_kind = 'fee_note_6d' then
    v_last := app.fee_note_last_day_with(p_starts_on, '{}'::date[]);
  else
    raise exception 'deadline_kind_not_counted' using errcode = '22023';
  end if;
  loop
    v_counting := app.counting_holidays(v_last);
    if p_kind = 'advocate_response' then
      v_worked := app.answer_last_day_with(p_starts_on, p_working_days, v_counting);
    elsif v_last = any (v_counting) then
      v_worked := app.fee_note_last_day_with(p_starts_on, v_counting);
    else
      v_worked := v_last;
    end if;
    exit when v_worked <= v_last;
    v_last := v_worked;
  end loop;
  return v_last;
end $$;
