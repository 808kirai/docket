// The few database calls the runner, the seed and the tests need, so the same code runs on PGlite
// (an in-process Postgres, used by `make test`) and on a real Postgres server.
import type { PGlite } from '@electric-sql/pglite';
import type pg from 'pg';

export type Row = Record<string, unknown>;

export interface Db {
  /** Runs one or more SQL statements, no parameters. */
  run(sql: string): Promise<void>;
  /** Runs one SQL statement with $1, $2 ... parameters and returns its rows. */
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}

export function fromPglite(client: PGlite): Db {
  return {
    async run(sql) { await client.exec(sql); },
    async query<T extends Row>(sql: string, params: unknown[] = []) {
      return (await client.query<T>(sql, params)).rows;
    },
  };
}

export function fromPg(client: pg.Client): Db {
  return {
    async run(sql) { await client.query(sql); },
    async query<T extends Row>(sql: string, params: unknown[] = []) {
      return (await client.query<T>(sql, params)).rows;
    },
  };
}

/** Runs `work` in a transaction: all of it happens, or none of it. */
export async function inTransaction<T>(db: Db, work: () => Promise<T>): Promise<T> {
  await db.run('begin');
  try {
    const result = await work();
    await db.run('commit');
    return result;
  } catch (error) {
    await db.run('rollback');
    throw error;
  }
}
