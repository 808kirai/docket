// Empties a demo database so the seed can rebuild it. Refuses any database the seed didn't make.
import type { Db } from './db';

const DEMO_MARK = 'docket demo database: make seed may wipe and rebuild it';

export type DbState = 'empty' | 'demo' | 'other';

/** 'empty': none of our tables. 'demo': made by the seed. 'other': anything else, never touched. */
export async function dbState(db: Db): Promise<DbState> {
  const [row] = await db.query<{ tables: number; has_app: boolean; mark: string | null }>(`
    select
      (select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')
        and not exists (select 1 from pg_depend d where d.objid = pg_class.oid and d.deptype = 'e')) as tables,
      exists (select 1 from pg_namespace where nspname = 'app') as has_app,
      (select obj_description(oid, 'pg_namespace') from pg_namespace where nspname = 'app') as mark`);
  if (row!.mark === DEMO_MARK) return 'demo';
  return row!.tables === 0 && !row!.has_app ? 'empty' : 'other';
}

export async function markAsDemo(db: Db): Promise<void> {
  await db.run(`comment on schema app is '${DEMO_MARK}'`);
}

/** Drops the tables, functions and types we own. Leaves extensions and Supabase's own objects alone. */
export async function wipeDemo(db: Db): Promise<void> {
  if ((await dbState(db)) === 'other') throw new Error('Not a demo database');
  await db.run(`
    do $$
    declare
      item record;
      me oid := (select oid from pg_roles where rolname = current_user);
    begin
      for item in
        select format('drop table public.%I cascade', relname) as sql from pg_class c
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and relowner = me
          and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
      loop execute item.sql; end loop;
      for item in
        select format('drop routine %s cascade', p.oid::regprocedure) as sql from pg_proc p
        where pronamespace = 'public'::regnamespace and prorettype <> 'event_trigger'::regtype and proowner = me
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      loop execute item.sql; end loop;
      for item in
        select format('drop type public.%I cascade', typname) as sql from pg_type t
        where typnamespace = 'public'::regnamespace and typtype in ('e', 'd') and typowner = me
          and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e')
      loop execute item.sql; end loop;
    end $$;
    drop schema if exists app cascade;
  `);
}
