-- A statement row counts once. A ticked row becomes one money movement; the same row saved twice (a double click,
-- or two officers at once) would count the money twice. The save checks first, but a check then a write can race,
-- so the database refuses the second row. Only statement rows ('doc:<document>#row:<n>') are unique per case.
-- Manual entries ('manual:<who>') are not statement rows and may repeat: the same amount can be entered twice.
create unique index money_movements_one_statement_row
  on public.money_movements (case_id, source_ref)
  where source_ref like 'doc:%';
