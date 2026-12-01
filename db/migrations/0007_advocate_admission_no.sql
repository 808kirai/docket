-- 0007: an advocate is one row. An admission number is written one way and belongs to one advocate.
--
-- Why: verification (WP14) confirms a person against a register and stores them in public.advocates.
-- Without this, confirming the same advocate for two complaints could make two rows and split their
-- history: R04's IHADR suggestion counts the complaints already made against an advocate.
--
-- "One way": no spaces and ASCII letters in capitals, so "demo / 0001" and "DEMO/0001" cannot become two
-- advocates. The database refuses any other form instead of quietly rewriting it, so a lookup by
-- number is a plain equality and an upsert ("on conflict (admission_no)") finds the existing row.
-- web/lib/verification/normalize.ts (admissionKey) writes numbers this way; db/tests/verification.test.ts
-- checks that both sides agree. The whitespace set is the one app.trimmed() uses (JavaScript's).
-- Only a-z are changed to capitals (translate, not upper), so the result does not depend on the locale.
--
-- The index is not partial: Postgres never counts two nulls as equal, so "where admission_no is not null"
-- would change nothing, and PostgREST's upsert cannot name a partial index's condition.
-- Nobody needs a number to be on file: a null stays allowed, any number of times.
--
-- Rows already stored (the seed's DEMO/0001 and DEMO/0002) are in this form. A number kept from a
-- manual check must be written this way before it is stored.

alter table public.advocates
  add constraint advocates_admission_no_canonical check (
    admission_no is null or (
      admission_no <> ''
      and admission_no = translate(
        regexp_replace(admission_no, U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]', '', 'g'),
        'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')));

create unique index advocates_admission_no_key on public.advocates (admission_no);
