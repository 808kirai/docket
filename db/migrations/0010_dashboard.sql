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
--   quarter totals  by calendar quarter, in Nairobi dates (not a legal report):
--                     received   complaints received in the quarter
--                     disposed   complaints that reached a terminal status in the quarter
--                     pending    complaints received by the end of the quarter and not yet terminal then
--                     claimed    the ledger lines of the complaints received in the quarter, each once
--                     admitted   the admitted part of those same lines, as it stands now
--                     recovered  instalments with a recorded payment (paid_at) in the quarter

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

-- ---------- quarter totals ----------

-- One row per calendar quarter from the first complaint to the last recorded activity, empty
-- quarters included. The quarters are Nairobi dates: a complaint received at 23:30 on 31 March
-- Nairobi time, which is 20:30 UTC, belongs to the first quarter.
create view public.dashboard_quarter_totals with (security_invoker = true) as
with bounds as (
  select date_trunc('quarter', min(c.created_at at time zone 'Africa/Nairobi'))::date as first_quarter,
         date_trunc('quarter', greatest(
           max(c.created_at),
           (select max(e.at) from public.case_events e),
           (select max(i.paid_at) from public.instalments i)) at time zone 'Africa/Nairobi')::date as last_quarter
  from public.cases c
),
quarters as (
  select q::date as quarter_start,
         (q::timestamp at time zone 'Africa/Nairobi') as starts_at,
         ((q + interval '3 months')::timestamp at time zone 'Africa/Nairobi') as ends_at
  from bounds, generate_series(bounds.first_quarter, bounds.last_quarter, interval '3 months') as q
)
select q.quarter_start,
       (q.quarter_start + interval '3 months' - interval '1 day')::date as quarter_end,
       (select count(*) from public.cases c
         where c.created_at >= q.starts_at and c.created_at < q.ends_at)::int as received,
       (select count(distinct e.case_id) from public.case_events e
         where e.to_status = any (app.terminal_statuses())
           and e.at >= q.starts_at and e.at < q.ends_at)::int as disposed,
       (select count(*) from public.cases c
         where c.created_at < q.ends_at
           and not exists (select 1 from public.case_events e
                           where e.case_id = c.id and e.to_status = any (app.terminal_statuses())
                             and e.at < q.ends_at))::int as pending_at_end,
       coalesce((select sum(l.amount_cents) from public.ledger_lines l
                 join public.cases c on c.id = l.case_id
                 where c.created_at >= q.starts_at and c.created_at < q.ends_at), 0)::bigint as claimed_cents,
       coalesce((select sum(case l.status when 'admitted' then l.amount_cents
                                          when 'partly_admitted' then l.admitted_cents
                                          else 0 end)
                 from public.ledger_lines l join public.cases c on c.id = l.case_id
                 where c.created_at >= q.starts_at and c.created_at < q.ends_at), 0)::bigint as admitted_cents,
       coalesce((select sum(i.amount_cents) from public.instalments i
                 where i.paid_at >= q.starts_at and i.paid_at < q.ends_at), 0)::bigint as recovered_cents
from quarters q
where (select app.is_staff())
order by q.quarter_start;

-- ---------- the export log ----------

-- One row each time a staff member exports a chart's numbers. It holds what was exported and by
-- whom (created_by), never the rows themselves, so it has no personal data. Like the audit log it
-- can only be added to, and every insert is itself recorded by the audit trigger.
create table public.report_exports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.users (id),
  report text not null check (report in
    ('backlog', 'stage_days', 'money', 'ledger_status', 'repeat_advocates', 'officer_workload',
     'ai_decisions', 'quarter_totals')),
  as_of date not null, -- the day the numbers were measured for
  row_count integer not null check (row_count >= 0)
);
create index on public.report_exports (report, created_at);
alter table public.report_exports enable row level security;

create trigger record_audit after insert or update or delete on public.report_exports
  for each row execute function app.record_audit();
create trigger append_only before update or delete on public.report_exports
  for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.report_exports
  for each statement execute function app.refuse_change();

-- Staff add a row for their own export, and staff read the log. Everyone else sees nothing.
create policy export on public.report_exports for insert to authenticated
  with check ((select app.is_staff()) and created_by = (select auth.uid()));
create policy read on public.report_exports for select to authenticated
  using ((select app.is_staff()));
grant insert (report, as_of, row_count) on public.report_exports to authenticated;
grant select on public.report_exports to authenticated;

grant select on
  public.dashboard_backlog, public.dashboard_stage_spans, public.dashboard_money,
  public.dashboard_ledger_status, public.dashboard_repeat_advocates,
  public.dashboard_officer_workload, public.dashboard_ai_decisions, public.dashboard_quarter_totals
to authenticated;
