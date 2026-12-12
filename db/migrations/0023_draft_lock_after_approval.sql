-- 0023: a draft's text is locked once the first approval is recorded. Four eyes means the second officer approves the
-- text the first officer approved. The author may still edit the body until then. Without this, the body could change
-- after the first approval (approved_by_1 stays set), and the second approval would sign text no one else read.
-- Refused, not reset: an edit after the first approval is an error, and the officer starts a new version instead.
-- The rule is on the row, so it holds for every role, the same as the four-eyes checks in 0002.
create function app.lock_body_after_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.approved_by_1 is not null and new.body is distinct from old.body then
    raise exception 'draft_locked_after_approval' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger lock_body_after_approval before update on public.drafts
  for each row execute function app.lock_body_after_approval();
