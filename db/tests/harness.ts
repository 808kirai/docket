// Starts a fresh database for a test file: PGlite, or a real server when TEST_DATABASE_URL is set
// (CI does both). Think of it as a pytest fixture.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { fromPg, fromPglite, inTransaction, type Db, type Row } from '../lib/db';
import { applyMigrations } from '../lib/migrations';

const SHIM = readFileSync(new URL('./supabase-shim.sql', import.meta.url), 'utf8');

/** Set in CI to run the same tests on a real Postgres server. */
export const SERVER_URL = process.env.TEST_DATABASE_URL;

/** A caller, as the Supabase API would run it. No `sub` means there is no signed-in user. */
export interface Caller { role: 'anon' | 'authenticated' | 'service_role'; sub?: string }
export const ANON: Caller = { role: 'anon' };
export const SERVER: Caller = { role: 'service_role' };
export const signedIn = (sub: string): Caller => ({ role: 'authenticated', sub });

export interface TestDb extends Db {
  /** Runs one statement as `caller`. Like an API request, it is its own transaction. */
  as<T extends Row = Row>(caller: Caller, sql: string, params?: unknown[]): Promise<T[]>;
  /** The same, but always undone, so a test can try a write without leaving it behind. */
  tryAs<T extends Row = Row>(caller: Caller, sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs `work` as the owner in a transaction that is always undone. */
  undo<T>(work: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** A second connection to the same database, real server only. */
  connect(): Promise<TestDb>;
}

/** Sets the caller for the current transaction, the way the Supabase API does. */
export async function become(db: Db, caller: Caller): Promise<void> {
  const claims = JSON.stringify({ role: caller.role, ...(caller.sub ? { sub: caller.sub } : {}) });
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
  await db.run(`set local role ${caller.role}`);
}

function testDb(db: Db, close: () => Promise<void>, connect: () => Promise<TestDb>): TestDb {
  const undo = async <T>(work: () => Promise<T>): Promise<T> => {
    await db.run('begin');
    try {
      return await work();
    } finally {
      await db.run('rollback');
    }
  };
  return {
    ...db,
    as: (caller, sql, params) => inTransaction(db, async () => {
      await become(db, caller);
      return db.query(sql, params);
    }),
    tryAs: (caller, sql, params) => undo(async () => {
      await become(db, caller);
      return db.query(sql, params);
    }),
    undo,
    close,
    connect,
  };
}

/** A database with Supabase's starting point but none of our migrations. */
export async function startEmptyDb(): Promise<TestDb> {
  if (!SERVER_URL) {
    const client = await PGlite.create({ extensions: { pgcrypto } });
    await client.exec(SHIM);
    const noServer = () => Promise.reject(new Error('PGlite has a single connection'));
    return testDb(fromPglite(client), () => client.close(), noServer);
  }

  pg.types.setTypeParser(pg.types.builtins.INT8, Number);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(SERVER_URL);
  url.pathname = `/${name}`;
  const onAdmin = async (work: (admin: pg.Client) => Promise<unknown>) => {
    const admin = new pg.Client({ connectionString: SERVER_URL });
    await admin.connect();
    await work(admin);
    await admin.end();
  };
  const connect = async (): Promise<TestDb> => {
    const client = new pg.Client({ connectionString: url.href });
    await client.connect();
    return testDb(fromPg(client), () => client.end(), connect);
  };
  // Roles belong to the whole server and test files run side by side, so they set up one at a time.
  await onAdmin(async (admin) => {
    await admin.query('select pg_advisory_lock(1)');
    await admin.query(`create database ${name}`);
    const setup = await connect();
    await setup.run(SHIM);
    await setup.close();
  });
  const db = await connect();
  return {
    ...db,
    close: async () => {
      await db.close();
      await onAdmin((admin) => admin.query(`drop database ${name} with (force)`));
    },
  };
}

/** A database with every migration applied. */
export async function startDb(): Promise<TestDb> {
  const db = await startEmptyDb();
  await inTransaction(db, () => applyMigrations(db));
  return db;
}

/** The error a promise fails with, as "CODE message". Fails the test if it succeeds. */
export async function errorOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    return `${code ?? ''} ${message}`.trim();
  }
  throw new Error('Expected an error, but it succeeded');
}
