-- 0018: the cases with an overdue deadline, by kind (WP17, the dashboard).
--
-- A plain view, like the other 0010 views: security_invoker, so row-level security on deadlines still applies
-- to the caller, and only Commission staff get rows (app.is_staff). For anyone else it is empty, and anon has no
-- grant at all. The view counts cases, not deadline rows: a case with two overdue deadlines of one kind counts
-- once. It does no date arithmetic. The timers (run_timers, 0009) decide what is overdue and set
-- deadlines.status = 'overdue'; the dashboard only shows what they set.
--
-- New file only: 0001 to 0017 are not edited, and no existing view is changed.

create view public.dashboard_overdue with (security_invoker = true) as
select d.kind, count(distinct d.case_id)::int as case_count
from public.deadlines d
where d.status = 'overdue' and (select app.is_staff())
group by d.kind
order by d.kind;

grant select on public.dashboard_overdue to authenticated;
