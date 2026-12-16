// Rules every table and function must keep, including ones added by later work packages.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type TestDb } from './harness';

const API_ROLES = ['anon', 'authenticated', 'service_role'];
let db: TestDb;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db.close());

const names = async (sql: string) => (await db.query<{ name: string }>(sql)).map((row) => row.name);

const TABLES = [
  'advocate_links', 'advocate_responses', 'advocates', 'ai_suggestions', 'audit_log', 'case_events', 'cases', 'complainants',
  'deadlines', 'documents', 'drafts', 'extracted_transactions', 'help_forms', 'instalments', 'ledger_lines',
  'money_movements', 'notifications', 'public_holidays', 'report_exports', 'response_documents', 'response_lines', 'review_decisions', 'settlements',
  'timer_events', 'timer_state', 'users', 'verification_records',
];

describe('schema', () => {
  it('has the 27 tables of docs/plan.md', async () => {
    expect(await names(`select tablename as name from pg_tables where schemaname = 'public' order by 1`)).toEqual(TABLES);
  });

  it('turns row-level security on for every table', async () => {
    expect(await names(
      `select relname as name from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)).toEqual([]);
  });

  it('gives every table id and created_at', async () => {
    expect(await names(
      `select t.tablename as name from pg_tables t where t.schemaname = 'public' and (
         select count(*) from information_schema.columns c
         where c.table_schema = 'public' and c.table_name = t.tablename and c.column_name in ('id', 'created_at')) <> 2`)).toEqual([]);
  });

  it('audits every table except the audit log itself', async () => {
    expect(await names(
      `select relname as name from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and not exists (
         select 1 from pg_trigger g where g.tgname = 'record_audit' and g.tgrelid = c.oid)`)).toEqual(['audit_log']);
  });

  it('stores money as bigint cents, and has no float or money columns', async () => {
    expect(await names(
      `select table_name || '.' || column_name as name from information_schema.columns
       where table_schema = 'public' and column_name like '%cents' and data_type <> 'bigint'`)).toEqual([]);
    expect(await names(
      `select table_name || '.' || column_name as name from information_schema.columns
       where table_schema = 'public' and data_type in ('real', 'double precision', 'money')`)).toEqual([]);
  });

  it('stores every time with its zone', async () => {
    expect(await names(
      `select table_name || '.' || column_name as name from information_schema.columns
       where table_schema = 'public' and data_type = 'timestamp without time zone'`)).toEqual([]);
  });

  it('masks only columns that exist', async () => {
    expect(await names(
      `select t.tablename || '.' || col as name
       from pg_tables t, unnest(app.masked_columns(t.tablename)) as col
       where t.schemaname = 'public' and not exists (
         select 1 from information_schema.columns c
         where c.table_schema = 'public' and c.table_name = t.tablename and c.column_name = col)`)).toEqual([]);
  });
});

describe('grants', () => {
  it('gives anon nothing: no table, no column, no function', async () => {
    expect(await names(
      `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and (
         has_any_column_privilege('anon', oid, 'select, insert, update, references')
         or has_table_privilege('anon', oid, 'delete, truncate, trigger'))`)).toEqual([]);
    expect(await names(
      `select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')`)).toEqual([]);
  });

  it('lets no API role delete or truncate anything', async () => {
    for (const role of API_ROLES) {
      expect(await names(
        `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
         and has_table_privilege('${role}', oid, 'delete, truncate, trigger')`), role).toEqual([]);
    }
  });

  it('lets no API role write the status, reference or PIN of a case', async () => {
    for (const role of API_ROLES) {
      for (const column of ['status', 'file_ref', 'tracking_pin_hash', 'complainant_id', 'id']) {
        const [row] = await db.query<{ can: boolean }>(
          `select has_column_privilege('${role}', 'public.cases', '${column}', 'update')
               or has_column_privilege('${role}', 'public.cases', '${column}', 'insert') as can`);
        expect(row!.can, `${role} ${column}`).toBe(false);
      }
    }
  });

  it('lets no API role write the history tables or approve a draft', async () => {
    for (const role of API_ROLES) {
      const [row] = await db.query<{ can: boolean }>(
        `select has_any_column_privilege('${role}', 'public.audit_log', 'insert, update')
             or has_any_column_privilege('${role}', 'public.case_events', 'insert, update')
             or has_column_privilege('${role}', 'public.drafts', 'approved_by_1', 'insert, update')
             or has_column_privilege('${role}', 'public.drafts', 'approved_by_2', 'insert, update')
             or has_column_privilege('${role}', 'public.drafts', 'status', 'insert, update') as can`);
      expect(row!.can, role).toBe(false);
    }
  });

  it('hides the PIN hash and the encrypted ID number from signed-in users', async () => {
    const [row] = await db.query<{ pin: boolean; id_number: boolean }>(
      `select has_column_privilege('authenticated', 'public.cases', 'tracking_pin_hash', 'select') as pin,
              has_column_privilege('authenticated', 'public.complainants', 'id_number_encrypted', 'select') as id_number`);
    expect(row).toEqual({ pin: false, id_number: false });
  });

  it('keeps schema app private', async () => {
    for (const role of API_ROLES) {
      const [row] = await db.query<{ can: boolean }>(`select has_schema_privilege('${role}', 'app', 'usage, create') as can`);
      expect(row!.can, role).toBe(false);
    }
  });

  it('pins search_path in every function that runs as its owner', async () => {
    expect(await names(
      `select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'app') and p.prosecdef
         and not coalesce(p.proconfig::text like '%search_path=%', false)`)).toEqual([]);
  });

  it('offers exactly these functions to the API', async () => {
    const callable = (role: string) => names(
      `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('${role}', p.oid, 'execute') order by 1`);
    expect(await callable('authenticated')).toEqual(['approve_draft', 'call_for_answer', 'confirm_advocate_verification', 'skip_demo_clock', 'transition_case']);
    expect(await callable('service_role')).toEqual(['check_tracking_pin', 'create_case', 'finish_holiday_recompute', 'hit_rate_limit', 'move_deadline', 'run_timers', 'submit_advocate_response', 'transition_case']);
  });

  it('starts new tables and functions with no access at all', async () => {
    await db.undo(async () => {
      await db.run(`create table public.later (id int); create function public.later_fn() returns int language sql as 'select 1'`);
      for (const role of API_ROLES) {
        const [row] = await db.query<{ can: boolean }>(
          `select has_table_privilege('${role}', 'public.later', 'select, insert, update, delete')
               or has_function_privilege('${role}', 'public.later_fn()', 'execute') as can`);
        expect(row!.can, role).toBe(false);
      }
    });
  });
});
