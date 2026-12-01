-- 0010: the numbers behind the Commission dashboard (WP17).
--
-- Plain views, not functions: the API may call only transition_case (tests/schema.test.ts pins that).
-- Every view runs as the signed-in caller (security_invoker), so row-level security still applies,
-- and it returns rows only to Commission staff (officer, senior officer, commissioner). For anyone
-- else, including the server key, it is empty.
--
-- Nothing here holds a name, a phone number or a case's text. Cases, advocates and officers appear
-- as ids, and the page looks up a name only for a staff member who needs it. Money is integer cents.
-- No view calls now(): a stage that has not ended has left_at = null, and the page measures it
-- against the date it is shown for.
--
-- The definitions below are product choices, not legal rules. The page prints each one next to its
-- chart:
--   backlog         cases whose status is not a terminal one (app.terminal_statuses)
--   stage           one stay in a non-terminal status, from the event that entered it to the next event
--   claimed         the sum of every ledger line's amount, each line once whatever its status
--   admitted        a line's full amount if admitted, its admitted_cents if partly admitted, else 0
--   recovered       the sum of instalments with a recorded payment (paid_at), and nothing else
--   repeat advocate an advocate named on two or more complaints
--   override rate   overrides among the officer's decisions on AI suggestions (the page shows n)

-- The statuses a case does not leave (the same list as TERMINAL_STATUSES in web/lib/rules/constants.ts;
-- tests/dashboard.test.ts fails when they differ).
create function app.terminal_statuses() returns public.case_status[]
language sql immutable set search_path = '' as $$
  select array['redirected_out_of_scope', 'rejected_no_substance', 'advised_to_court',
               'referred_tribunal', 'closed_recovered']::public.case_status[]
$$;
grant execute on function app.terminal_statuses() to authenticated;

-- ---------- backlog ----------

-- One row per status, including the ones with no cases.
create view public.dashboard_backlog with (security_invoker = true) as
select s.status,
       count(c.id)::int as case_count,
       not (s.status = any (app.terminal_statuses())) as is_open
from unnest(enum_range(null::public.case_status)) as s(status)
left join public.cases c on c.status = s.status
where (select app.is_staff())
group by s.status
order by s.status;

-- ---------- time in each stage ----------

-- One row per stay in a non-terminal status. seconds is null while the stage is still running.
create view public.dashboard_stage_spans with (security_invoker = true) as
select span.case_id, span.status, span.entered_at, span.left_at,
       case when span.left_at is not null
            then extract(epoch from span.left_at - span.entered_at)::bigint end as seconds
from (
  select e.case_id, e.to_status as status, e.at as entered_at,
         lead(e.at) over (partition by e.case_id order by e.at, e.created_at, e.id) as left_at
  from public.case_events e
) span
where (select app.is_staff()) and not (span.status = any (app.terminal_statuses()));

-- ---------- money ----------

-- One row. Each ledger line is counted once, so a disputed or partly admitted line is not counted
-- again for its answer. Instalments are counted from the instalments table, not from the claim.
create view public.dashboard_money with (security_invoker = true) as
select coalesce(l.line_count, 0)::int as line_count,
       coalesce(l.claimed_cents, 0)::bigint as claimed_cents,
       coalesce(l.admitted_cents, 0)::bigint as admitted_cents,
       coalesce(i.scheduled_cents, 0)::bigint as scheduled_cents,
       coalesce(i.recovered_cents, 0)::bigint as recovered_cents
from (select 1) as one
cross join (
  select count(*) as line_count,
         sum(x.amount_cents) as claimed_cents,
         sum(case x.status when 'admitted' then x.amount_cents
                           when 'partly_admitted' then x.admitted_cents
                           else 0 end) as admitted_cents
  from public.ledger_lines x
) l
cross join (
  select sum(y.amount_cents) as scheduled_cents,
         sum(y.amount_cents) filter (where y.paid_at is not null) as recovered_cents
  from public.instalments y
) i
where (select app.is_staff());

-- The same claim split by what became of each line. Its rows add up to dashboard_money.
create view public.dashboard_ledger_status with (security_invoker = true) as
select s.status,
       count(x.id)::int as line_count,
       coalesce(sum(x.amount_cents), 0)::bigint as claimed_cents,
       coalesce(sum(case x.status when 'admitted' then x.amount_cents
                                  when 'partly_admitted' then x.admitted_cents
                                  else 0 end), 0)::bigint as admitted_cents
from unnest(enum_range(null::public.line_status)) as s(status)
left join public.ledger_lines x on x.status = s.status
where (select app.is_staff())
group by s.status
order by s.status;

-- ---------- advocates and officers ----------

create view public.dashboard_repeat_advocates with (security_invoker = true) as
select c.advocate_id,
       count(*)::int as case_count,
       (count(*) filter (where not (c.status = any (app.terminal_statuses()))))::int as open_case_count
from public.cases c
where c.advocate_id is not null and (select app.is_staff())
group by c.advocate_id
having count(*) >= 2
order by count(*) desc, c.advocate_id;

-- One row per officer with cases, and one with officer_id null for cases nobody has been given.
create view public.dashboard_officer_workload with (security_invoker = true) as
select c.assigned_officer_id as officer_id,
       (count(*) filter (where not (c.status = any (app.terminal_statuses()))))::int as open_case_count,
       (count(*) filter (where c.status = any (app.terminal_statuses())))::int as closed_case_count
from public.cases c
where (select app.is_staff())
group by c.assigned_officer_id
order by c.assigned_officer_id nulls last;

-- ---------- AI suggestions an officer decided on ----------

-- One row per kind of suggestion, including kinds with no decisions yet. The page shows the rate
-- with these counts, and no rate at all while decisions is 0.
create view public.dashboard_ai_decisions with (security_invoker = true) as
select k.kind,
       count(d.id)::int as decisions,
       (count(d.id) filter (where d.action = 'accept'))::int as accepted,
       (count(d.id) filter (where d.action = 'edit'))::int as edited,
       (count(d.id) filter (where d.action = 'override'))::int as overridden
from unnest(enum_range(null::public.suggestion_kind)) as k(kind)
left join public.ai_suggestions s on s.kind = k.kind
left join public.review_decisions d on d.suggestion_id = s.id
where (select app.is_staff())
group by k.kind
order by k.kind;

grant select on
  public.dashboard_backlog, public.dashboard_stage_spans, public.dashboard_money,
  public.dashboard_ledger_status, public.dashboard_repeat_advocates,
  public.dashboard_officer_workload, public.dashboard_ai_decisions
to authenticated;
