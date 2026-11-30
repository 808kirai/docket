// Applies db/migrations/*.sql in name order, each file once. Never edit a migration that has been
// applied anywhere: add a new file instead.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Db } from './db';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

export interface Migration { name: string; sql: string; sha256: string }

export function readMigrations(): Migration[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      const sql = readFileSync(MIGRATIONS_DIR + name, 'utf8').replace(/\r\n/g, '\n');
      return { name, sql, sha256: createHash('sha256').update(sql).digest('hex') };
    });
}

/**
 * Applies what is missing and returns the names applied. Call it inside a transaction, so a failing
 * file leaves nothing behind.
 */
export async function applyMigrations(db: Db, migrations: Migration[] = readMigrations()): Promise<string[]> {
  await db.run(`
    create schema if not exists app;
    create table if not exists app.schema_migrations (
      name text primary key, sha256 text not null, applied_at timestamptz not null default now()
    );
  `);
  const rows = await db.query<{ name: string; sha256: string }>('select name, sha256 from app.schema_migrations');
  const applied = new Map(rows.map((row) => [row.name, row.sha256]));

  const done: string[] = [];
  for (const { name, sql, sha256 } of migrations) {
    const before = applied.get(name);
    if (before === sha256) continue;
    if (before !== undefined) throw new Error(`Migration ${name} was edited after it was applied. Add a new file instead.`);
    await db.run(sql);
    await db.query('insert into app.schema_migrations (name, sha256) values ($1, $2)', [name, sha256]);
    done.push(name);
  }
  return done;
}
