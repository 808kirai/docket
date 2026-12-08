-- A statement row counts once per direction. A ticked row becomes one money movement. A retry or double click posts
-- the same rows with the same directions, so the database refuses the second request; the batch is one request, so
-- none of it is saved, and the review reports already_saved.
--
-- What this does NOT guard: the same statement row saved in two different directions. The save's pre-check looks at
-- source_ref only, so a later save in another direction is refused there, but two officers saving the same row in
-- two different directions at the very same moment can both pass the check, and the index (which includes direction)
-- lets both through. That is a residual risk, not a guarantee.
--
-- Manual entries ('manual:<who>') are not statement rows and are not covered: the same amount may be entered twice.
create unique index money_movements_one_statement_row_per_direction
  on public.money_movements (case_id, source_ref, direction)
  where source_ref like 'doc:%';
