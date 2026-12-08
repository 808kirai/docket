-- The parser's own check on an uploaded statement ('ok', 'inconsistent' or 'unchecked'), stored once, at insert.
-- docsvc computes it; nothing else does. Nullable: documents that are not statements, and documents saved before
-- this column, have none. The officer may insert it with the document row, and nobody may update it afterwards:
-- there is no update grant on this column.
alter table public.documents add column statement_check text
  check (statement_check in ('ok', 'inconsistent', 'unchecked'));

grant insert (statement_check) on public.documents to authenticated;
