-- 0026: the officer calls for the advocate's answer (route 53_4_cd), and the answer deadline is made in the same
-- transaction (R03). Before this, the route only moved the case to awaiting_advocate and no deadline existed, so
-- run_timers could never mark a case routed in the app overdue.
--
-- R03 (docs/legal-rules.md v1.6): the answer period starts (the notice is "served") when the officer chooses route
-- 53_4_cd. The start day is the Nairobi date of app.clock_now(), so the demo clock is followed. The officer sets
-- the working days; the default (10) and the upper limit (60) are app settings, not law
-- (DEFAULT_ADVOCATE_RESPONSE_DAYS and APP_SETTINGS.maxAnswerWorkingDays).
--
-- LOCK ORDER: public_holidays (share) -> case row, the same order as run_timers (0009, 0012). The status moves
-- only through public.transition_case().

-- Copies APP_SETTINGS.maxAnswerWorkingDays in web/lib/config/app-settings.ts: an app setting, not a legal rule.
-- db/tests/call-for-answer.test.ts checks that the two agree.
create function app.max_answer_working_days() returns integer
language sql immutable set search_path = '' as $$ select 60 $$;

create function public.call_for_answer(p_case_id uuid, p_reason text, p_rules_version text, p_working_days integer)
returns public.case_status
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.case_status;
  v_starts_on date;
  v_last_day date;
begin
  if auth.uid() is null or not app.is_officer() then
    raise exception 'R02_OFFICER_REQUIRED' using errcode = '42501';
  end if;
  if p_working_days is null or p_working_days < 1 or p_working_days > app.max_answer_working_days() then
    raise exception 'working_days_invalid' using errcode = '22023';
  end if;

  -- Nobody can add a holiday until this transaction ends, so the last day counts every holiday that exists.
  lock table public.public_holidays in share mode;
  perform 1 from public.cases where id = p_case_id for update;
  if not found then
    raise exception 'case_not_found';
  end if;
  if exists (select 1 from public.deadlines d
             where d.case_id = p_case_id and d.kind = 'advocate_response' and d.status = 'open') then
    raise exception 'answer_deadline_open';
  end if;

  v_status := public.transition_case(p_case_id, 'awaiting_advocate', p_reason, '53_4_cd', p_rules_version);

  v_starts_on := (app.clock_now() at time zone 'Africa/Nairobi')::date;
  v_last_day := app.initial_last_day('advocate_response', v_starts_on, p_working_days);
  insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at, served_at, rule_ref)
  values (p_case_id, 'advocate_response', v_starts_on, p_working_days, v_last_day,
          ((v_last_day + 1)::timestamp at time zone 'Africa/Nairobi'), now(), 'R03');
  return v_status;
end $$;

revoke execute on function public.call_for_answer(uuid, text, text, integer) from public;
grant execute on function public.call_for_answer(uuid, text, text, integer) to authenticated;
