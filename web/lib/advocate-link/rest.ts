// The database, through Supabase's REST API (PostgREST), with the server key. Plain fetch: no client
// library. A failure carries only a code. The database's own text is used only when it is one of our
// known link codes; anything else becomes db_failed, because a database message can name a person.
import { DB_LINK_CODES, isDbLinkCode, LinkError } from './errors';

/** A unique violation from the database: the row is already saved. Carries no database text. */
export class DuplicateRowError extends Error {
  constructor() {
    super('duplicate');
    this.name = 'DuplicateRowError';
  }
}

/**
 * A refusal the database raised with a short code as its message (a trigger, for example "payment_not_confirmed_by_
 * officer"). Only a message made of lower-case words and underscores is passed on; any other text is not.
 */
export class DatabaseRefusal extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'DatabaseRefusal';
  }
}

const REFUSAL_CODE = /^[a-z_]{3,60}$/;
const DB_ERROR_CODE = /^(PGRST\d{3}|[0-9A-Z]{5})$/;

// The refusals skip_demo_clock raises (db/migrations/0009_timers.sql). A remote call passes these on as codes, so the
// demo clock can say why a move was not made. Nothing else from a remote call's refusal text is passed on.
const DEMO_CLOCK_REFUSALS = ['actor_not_allowed', 'demo_clock_disabled'] as const;

// The refusals call_for_answer raises (db/migrations/0026_call_for_answer.sql), passed on as codes so the route form can
// say why the answer was not called for. They carry no name, number or text from the case.
const CALL_FOR_ANSWER_REFUSALS = ['answer_deadline_open', 'working_days_invalid'] as const;

export interface RestOptions {
  url: string; // NEXT_PUBLIC_SUPABASE_URL
  serviceKey: string; // SUPABASE_SERVICE_ROLE_KEY
  fetch?: typeof fetch;
}

export interface Rest {
  select(table: string, query: string): Promise<Record<string, unknown>[]>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  /** Optional: the clients from createRest and createRestAs always have it. Saves one row and returns it as saved (its id). */
  insertReturning?(table: string, row: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Optional: rows sent in one request. PostgREST inserts all of them or none. */
  insertMany?(table: string, rows: Record<string, unknown>[]): Promise<void>;
  rpc(name: string, body: Record<string, unknown>): Promise<unknown>;
  /** Optional: changes the rows a filter selects, and returns them as saved. Refusals come back as DatabaseRefusal. */
  update?(table: string, query: string, row: Record<string, unknown>): Promise<Record<string, unknown>[]>;
}

export function createRest({ url, serviceKey, fetch: fetchFn = fetch }: RestOptions): Rest {
  if (!serviceKey) throw new LinkError('secret_missing');
  return makeClient(url, { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }, fetchFn);
}

/**
 * The same client, acting as one signed-in user: the database applies that user's row-level security.
 * The project's public (anon) key goes in apikey; the user's access token goes in Authorization.
 */
export interface UserRestOptions {
  url: string;
  anonKey: string; // NEXT_PUBLIC_SUPABASE_ANON_KEY
  accessToken: string; // the signed-in user's access token
  fetch?: typeof fetch;
}

export function createRestAs({ url, anonKey, accessToken, fetch: fetchFn = fetch }: UserRestOptions): Rest {
  if (!anonKey || !accessToken) throw new LinkError('secret_missing');
  return makeClient(url, { apikey: anonKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, fetchFn);
}

function makeClient(url: string, headers: Record<string, string>, fetchFn: typeof fetch): Rest {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/`;

  async function call(path: string, init: { method: 'GET' | 'POST' | 'PATCH'; body?: unknown; prefer?: string }): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchFn(base + path, {
        method: init.method,
        headers: init.prefer ? { ...headers, Prefer: init.prefer } : headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw new LinkError('db_failed', 'network');
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
      // 23505 is a unique violation: the row is already there. Raised without the database's own text.
      if (body?.code === '23505') throw new DuplicateRowError();
      const message = typeof body?.message === 'string' ? body.message : '';
      if (init.method === 'PATCH' && REFUSAL_CODE.test(message)) throw new DatabaseRefusal(message);
      if ((DEMO_CLOCK_REFUSALS as readonly string[]).includes(message)) throw new DatabaseRefusal(message);
      if ((CALL_FOR_ANSWER_REFUSALS as readonly string[]).includes(message)) throw new DatabaseRefusal(message);
      // For the log: the status, and the database's error code when it is code-shaped ("42501", "PGRST202").
      const dbCode = typeof body?.code === 'string' && DB_ERROR_CODE.test(body.code) ? `, db ${body.code}` : '';
      throw new LinkError(isDbLinkCode(message) ? (message as (typeof DB_LINK_CODES)[number]) : 'db_failed', `http ${response.status}${dbCode}`);
    }
    return response.json().catch(() => null);
  }

  return {
    async select(table, query) {
      const rows = await call(`${table}?${query}`, { method: 'GET' });
      return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
    },
    async insert(table, row) {
      await call(table, { method: 'POST', body: row, prefer: 'return=minimal' });
    },
    async insertReturning(table, row) {
      const saved = await call(table, { method: 'POST', body: row, prefer: 'return=representation' });
      const first = Array.isArray(saved) ? (saved[0] as Record<string, unknown> | undefined) : undefined;
      if (!first) throw new LinkError('db_failed');
      return first;
    },
    async insertMany(table, rows) {
      await call(table, { method: 'POST', body: rows, prefer: 'return=minimal' });
    },
    async rpc(name, body) {
      return call(`rpc/${name}`, { method: 'POST', body });
    },
    async update(table, query, row) {
      const saved = await call(`${table}?${query}`, { method: 'PATCH', body: row, prefer: 'return=representation' });
      return Array.isArray(saved) ? (saved as Record<string, unknown>[]) : [];
    },
  };
}
