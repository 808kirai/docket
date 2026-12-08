-- 0016: the respondent screening flags are stored with the case (R14, R15; screenRespondent in lib/rules).
--
-- Set once: the save path writes them right after the case is created, and no later change is allowed,
-- by an officer, the AI, or the server. The trigger refuses any second change. The flags only record
-- what screenRespondent said; they never change the status and never route the case (R01). The status
-- still moves only through transition_case().
--
-- New file only. Nothing in 0001-0015 is edited.

alter table public.cases add column screening_flags text[] not null default '{}';

create function app.screening_set_once() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.screening_flags <> '{}' and new.screening_flags is distinct from old.screening_flags then
    raise exception 'screening_already_set' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger screening_set_once before update of screening_flags on public.cases
  for each row execute function app.screening_set_once();

-- The server may write the column (the save path); nobody else. Other grants on cases are unchanged.
grant update (screening_flags) on public.cases to service_role;
