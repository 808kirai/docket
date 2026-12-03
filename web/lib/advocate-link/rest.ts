// The database, through Supabase's REST API (PostgREST), with the server key. Plain fetch: no client
// library. A failure carries only a code. The database's own text is used only when it is one of our
// known link codes; anything else becomes db_failed, because a database message can name a person.
import { DB_LINK_CODES, isDbLinkCode, LinkError } from './errors';

export interface RestOptions {
  url: string; // NEXT_PUBLIC_SUPABASE_URL
  serviceKey: string; // SUPABASE_SERVICE_ROLE_KEY
  fetch?: typeof fetch;
}

export interface Rest {
  select(table: string, query: string): Promise<Record<string, unknown>[]>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  /** PATCH rows matching the query (a PostgREST filter, e.g. id=eq.<uuid>). */
  patch(table: string, query: string, row: Record<string, unknown>): Promise<void>;
  rpc(name: string, body: Record<string, unknown>): Promise<unknown>;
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
      throw new LinkError('db_failed');
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      const message = typeof body?.message === 'string' ? body.message : '';
      throw new LinkError(isDbLinkCode(message) ? (message as (typeof DB_LINK_CODES)[number]) : 'db_failed');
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
    async patch(table, query, row) {
      await call(`${table}?${query}`, { method: 'PATCH', body: row, prefer: 'return=minimal' });
    },
    async rpc(name, body) {
      return call(`rpc/${name}`, { method: 'POST', body });
    },
  };
}
