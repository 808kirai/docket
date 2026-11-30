// Connects to the hosted Supabase database. Secrets come from environment variables or
// web/.env.local and are never printed: library errors can repeat their input, so only an error's
// code reaches the terminal unless we wrote the message ourselves.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { fromPg, type Db } from './db';

const ENV_FILE = fileURLToPath(new URL('../../web/.env.local', import.meta.url));
const CA_FILE = new URL('../certs/supabase-root-2021-ca.crt', import.meta.url);

/** An error whose message is ours and safe to print. */
export class PlainError extends Error {}

export function loadEnv(): void {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
}

export function requireEnv<Name extends string>(...names: Name[]): Record<Name, string> {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new PlainError(`Set ${missing.join(', ')} in web/.env.local first. See .env.example.`);
  return Object.fromEntries(names.map((name) => [name, process.env[name]!.trim()])) as Record<Name, string>;
}

/** The project a pooler user name belongs to: 'postgres.<project>'. Null for a direct connection. */
export const projectOfUser = (user: string) => user.split('.')[1] ?? null;
/** The project a Supabase URL belongs to: 'https://<project>.supabase.co'. */
export const projectOfUrl = (url: string) => /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(url)?.[1] ?? null;

/** Connects, runs `work`, and always disconnects. */
export async function withHostedDb<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const env = requireEnv('SUPABASE_DB_HOST', 'SUPABASE_DB_USER', 'SUPABASE_DB_PASSWORD');
  const client = new pg.Client({
    host: env.SUPABASE_DB_HOST,
    port: 5432,
    user: env.SUPABASE_DB_USER,
    password: env.SUPABASE_DB_PASSWORD,
    database: 'postgres',
    ssl: { ca: readFileSync(CA_FILE, 'utf8') },
    connectionTimeoutMillis: 20_000,
  });
  client.on('error', () => {}); // a dropped connection also fails the query that is waiting on it
  try {
    await client.connect();
  } catch (error) {
    throw new PlainError(`Could not connect to the database (${codeOf(error)}). Check SUPABASE_DB_HOST, SUPABASE_DB_USER and SUPABASE_DB_PASSWORD.`);
  }
  try {
    return await work(fromPg(client));
  } finally {
    await client.end();
  }
}

export const codeOf = (error: unknown): string => {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  return typeof code === 'string' ? code : typeof name === 'string' ? name : 'unknown error';
};

/** Runs a script's main function and prints a failure without leaking a secret. */
export async function runScript(main: () => Promise<void>): Promise<void> {
  try {
    await main();
  } catch (error) {
    const safe = error instanceof PlainError || error instanceof RangeError;
    console.error(safe ? (error as Error).message : `Failed: ${codeOf(error)}. The database was left as it was.`);
    process.exitCode = 1;
  }
}
