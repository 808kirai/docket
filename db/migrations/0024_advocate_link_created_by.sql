-- 0024: the officer who makes an advocate's reply link is recorded on it.
--
-- The web app issues a link with the service key (the officer's session only reads the case), so auth.uid() is null
-- for the insert, and created_by (default auth.uid()) stayed null. The audit row's actor_id is auth.uid() too, so
-- nothing said who made the link. The server now passes the signed-in officer's id as created_by, and the audit row
-- (whose "after" holds the whole row) names them. This grant lets the service role set that one column. No other
-- column and no other role changes.
--
-- New file only: 0001 to 0023 are not edited. Apply it before, or with, the deploy that sends created_by.

grant insert (created_by) on public.advocate_links to service_role;
