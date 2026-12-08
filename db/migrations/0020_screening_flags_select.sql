-- The officer's case page reads screening_flags (lib/officer/data.ts loadCase). 0016 added the column and granted
-- the server its update, but no role could read it: PostgREST answered "permission denied" for the whole case
-- select, so every officer case page failed. Column-level select only; rows are still limited by the cases policies.
grant select (screening_flags) on public.cases to authenticated;
