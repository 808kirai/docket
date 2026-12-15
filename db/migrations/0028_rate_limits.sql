-- 0028: a rate limit shared by every server instance. Before this, the public tracker counted tries in the memory of
-- one server process, and the intake save and chat had no limit at all. On Vercel each instance has its own memory, so
-- the count was weak. The count now lives here, in fixed windows.
--
-- The limits themselves (how many tries, how long a window) are APP SETTINGS in web/lib/config/app-settings.ts, not
-- law. The server passes them in on each call.
--
-- No personal data: a key is a kind and a keyed hash (HMAC-SHA256 with a server secret), for example
-- 'track_ref:<64 hex>'. The server hashes the IP address or file reference before it calls; the check below refuses
-- any other shape, so a phone number, name, reference or PIN cannot be stored in clear by mistake.
--
-- The table sits in schema app, which the API cannot see. Only public.hit_rate_limit touches it, and only the
-- server (service_role) may call that. Rows are counters with no history value, so they are not audited.

create table app.rate_limits (
  key text not null check (key ~ '^[a-z_]{1,32}:[0-9a-f]{64}$'),
  window_start timestamptz not null,
  count integer not null check (count >= 1),
  primary key (key, window_start)
);
create index rate_limits_window_start on app.rate_limits (window_start);
alter table app.rate_limits enable row level security;
revoke all on table app.rate_limits from public, anon, authenticated, service_role;

-- Counts one try for p_key in the current window and says whether it is allowed (true) or over the limit (false).
-- The window is fixed: it starts at a whole multiple of p_window_seconds since 1970 (UTC). The insert-or-add is one
-- statement on the primary key, so two instances counting at the same moment never lose a try.
-- Each call also deletes up to 100 rows whose window ended more than a day ago (the longest window allowed), so the
-- table stays small without a separate job.
create function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_key is null or p_key !~ '^[a-z_]{1,32}:[0-9a-f]{64}$' then
    raise exception 'rate_key_invalid' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'rate_limit_invalid' using errcode = '22023';
  end if;

  delete from app.rate_limits
  where ctid in (select r.ctid from app.rate_limits r
                 where r.window_start < now() - interval '1 day' limit 100);

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into app.rate_limits as r (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = least(r.count + 1, p_limit + 1)
  returning r.count into v_count;
  return v_count <= p_limit;
end $$;

revoke execute on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;
